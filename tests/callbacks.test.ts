import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CallbackSignatureParts,
  DEFAULT_CALLBACK_MAX_AGE_SECONDS,
  parseDeliveryStatusCallback,
  RayoSmsInvalidArgumentError,
  RayoSmsSignatureError,
  verifyCallbackSignature,
  verifyDeliveryStatusCallback,
  type VerifyDeliveryStatusCallbackOptions,
} from "../src/index.ts";

// Signed the way the API signs a callback, with Ruby's OpenSSL::HMAC.hexdigest("sha256", secret,
// [method, contentType, path, payload, date].join(",")), the query string built from the sorted
// parameters with CGI.escape, and the body with to_json.
const SECRET = "test-signing-secret";
const DATE = "Sun, 06 Dec 2026 19:00:00 GMT";
const PATH = "/hooks/sms-status";
const HEADER = "X-Example-Signature";
const UPDATE = {
  smsServerRequestId: "cc479845-0f15-4ae7-b645-6ef6489868c1",
  clientRequestId: "order 1001+gift/ü",
  internalSmsOutDeliveryId: "0193a7e2-6b1c-7c3d-9e8f-123456789abc",
  senderId: "MyShop",
  mobileNumber: "306900000001",
  status: "delivered",
  errorDescription: "no error",
  timeZone: "Europe/Athens",
  requestTimestamp: "2026-12-06T18:59:00Z",
  requestedTimestamp: "Sun, 06 Dec 2026 18:59:00 +0000",
  requestedTimestampInUserTimeZone: "2026-12-06T20:59:00+02:00",
  lastStatusUpdatedTimestamp: "Sun, 06 Dec 2026 19:00:00 +0000",
  lastStatusUpdatedTimestampUtc: "2026-12-06T19:00:00Z",
  lastStatusUpdatedTimestampInUserTimeZone: "2026-12-06T21:00:00+02:00",
};
const BODY = JSON.stringify(UPDATE);
const QUERY =
  "clientRequestId=order+1001%2Bgift%2F%C3%BC&errorDescription=no+error&internalSmsOutDeliveryId=0193a7e2-6b1c-7c3d-9e8f-123456789abc&lastStatusUpdatedTimestamp=Sun%2C+06+Dec+2026+19%3A00%3A00+%2B0000&lastStatusUpdatedTimestampInUserTimeZone=2026-12-06T21%3A00%3A00%2B02%3A00&lastStatusUpdatedTimestampUtc=2026-12-06T19%3A00%3A00Z&mobileNumber=306900000001&requestTimestamp=2026-12-06T18%3A59%3A00Z&requestedTimestamp=Sun%2C+06+Dec+2026+18%3A59%3A00+%2B0000&requestedTimestampInUserTimeZone=2026-12-06T20%3A59%3A00%2B02%3A00&senderId=MyShop&smsServerRequestId=cc479845-0f15-4ae7-b645-6ef6489868c1&status=delivered&timeZone=Europe%2FAthens";
const POST_SIGNATURE = "8ce1bdd6584880d2a099dab93379db20a53162df784bff424a636fed46518edf";
const GET_SIGNATURE = "b69fd5db4d53382c9ae8ef1d786e7c8aeed9747db49106be65d2ec77815c62b1";
// The same POST to a callback URL without a path, https://shop.example.invalid: Ruby's
// URI.parse(url).path, which the API signs, is "", while the request arrives at "/".
const ROOT_POST_SIGNATURE = "553de8b2807970e9af0677ef6b131d78b79fc8091ed4d0d3799e08f4cbd37f69";

const OPTIONS: VerifyDeliveryStatusCallbackOptions = {
  signingSecret: SECRET,
  signatureHeader: HEADER,
};

function postRequest(
  overrides: { body?: string; path?: string; headers?: Record<string, string> } = {},
): Request {
  return new Request(`https://shop.example.invalid${overrides.path ?? PATH}`, {
    method: "POST",
    body: overrides.body ?? BODY,
    headers: {
      "Content-Type": "application/json",
      Date: DATE,
      [HEADER]: POST_SIGNATURE,
      ...overrides.headers,
    },
  });
}

function getRequest(query = QUERY, headers: Record<string, string> = {}): Request {
  return new Request(`https://shop.example.invalid${PATH}?${query}`, {
    headers: { Date: DATE, [HEADER]: GET_SIGNATURE, ...headers },
  });
}

const POST_PARTS: CallbackSignatureParts = {
  signingSecret: SECRET,
  signature: POST_SIGNATURE,
  method: "POST",
  contentType: "application/json",
  path: PATH,
  payload: BODY,
  date: DATE,
};

/** Signs the parts as the API does, for payloads the Ruby vectors do not cover. */
async function sign(parts: string[]): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(parts.join(",")));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(DATE) });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("verifyDeliveryStatusCallback", () => {
  it("accepts a signed POST and returns its update", async () => {
    expect(await verifyDeliveryStatusCallback(postRequest(), OPTIONS)).toEqual(UPDATE);
  });

  it("accepts a signed GET and returns its decoded update", async () => {
    expect(await verifyDeliveryStatusCallback(getRequest(), OPTIONS)).toEqual(UPDATE);
  });

  it("finds the signature header in any case, and takes an upper-case signature", async () => {
    const request = postRequest({ headers: { [HEADER]: POST_SIGNATURE.toUpperCase() } });

    expect(
      await verifyDeliveryStatusCallback(request, {
        ...OPTIONS,
        signatureHeader: HEADER.toLowerCase(),
      }),
    ).toEqual(UPDATE);
  });

  it("accepts a callback to a URL without a path, which the API signs with an empty path", async () => {
    const request = postRequest({ path: "/", headers: { [HEADER]: ROOT_POST_SIGNATURE } });

    expect(await verifyDeliveryStatusCallback(request, OPTIONS)).toEqual(UPDATE);
    expect(
      await verifyCallbackSignature({ ...POST_PARTS, path: "/", signature: ROOT_POST_SIGNATURE }),
    ).toBe(true);
  });

  it("does not take an empty path for any path but the root", async () => {
    const request = postRequest({ path: "/other", headers: { [HEADER]: ROOT_POST_SIGNATURE } });

    expect(await failure(verifyDeliveryStatusCallback(request, OPTIONS))).toBeInstanceOf(
      RayoSmsSignatureError,
    );
  });

  it("accepts either of two signing secrets, while one replaces the other", async () => {
    const options = { ...OPTIONS, signingSecret: ["the-new-secret", SECRET] };

    expect(await verifyDeliveryStatusCallback(postRequest(), options)).toEqual(UPDATE);
  });

  it.each([
    ["another signing secret", postRequest(), { signingSecret: "another-secret" }],
    ["a changed body", postRequest({ body: BODY.replace("delivered", "failed") }), {}],
    ["another path", postRequest({ path: "/hooks/other" }), {}],
    ["another Date", postRequest({ headers: { Date: "Sun, 06 Dec 2026 19:00:01 GMT" } }), {}],
    ["another content type", postRequest({ headers: { "Content-Type": "text/plain" } }), {}],
    ["a GET's signature on a POST", postRequest({ headers: { [HEADER]: GET_SIGNATURE } }), {}],
    ["a changed query", getRequest(QUERY.replace("delivered", "failed")), {}],
    ["no signature", postRequest({ headers: { [HEADER]: "" } }), {}],
    ["no Date", postRequest({ headers: { Date: "" } }), {}],
    ["a signature that is not a hex digest", postRequest({ headers: { [HEADER]: "abc" } }), {}],
  ])("rejects %s", async (_case, request, options) => {
    const error = await failure(verifyDeliveryStatusCallback(request, { ...OPTIONS, ...options }));

    expect(error).toBeInstanceOf(RayoSmsSignatureError);
  });

  it("rejects a request without the signature header", async () => {
    const request = new Request(`https://shop.example.invalid${PATH}`, {
      method: "POST",
      body: BODY,
      headers: { "Content-Type": "application/json", Date: DATE },
    });

    expect(await failure(verifyDeliveryStatusCallback(request, OPTIONS))).toBeInstanceOf(
      RayoSmsSignatureError,
    );
  });

  it.each([
    ["no signature header option", { signatureHeader: undefined }],
    ["a blank signature header option", { signatureHeader: " " }],
    ["a signature header pasted with its colon", { signatureHeader: `${HEADER}: ` }],
    ["a signature header with a space", { signatureHeader: "X Example Signature" }],
    ["no signing secret", { signingSecret: "" }],
    ["an empty list of signing secrets", { signingSecret: [] }],
    ["a blank signing secret in the list", { signingSecret: [SECRET, " "] }],
    ["a maxAgeSeconds of 0", { maxAgeSeconds: 0 }],
    ["a negative maxAgeSeconds", { maxAgeSeconds: -1 }],
    ["a maxAgeSeconds that is not a number", { maxAgeSeconds: Number.NaN }],
  ])("rejects %s, leaving the body unread", async (_case, options) => {
    const request = postRequest();
    const error = await failure(
      verifyDeliveryStatusCallback(request, {
        ...OPTIONS,
        ...options,
      } as VerifyDeliveryStatusCallbackOptions),
    );

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
    expect(request.bodyUsed).toBe(false);
  });

  it("rejects a correctly signed body that is not a delivery status update", async () => {
    const body = JSON.stringify({ ...UPDATE, status: "paused" });
    const signature = await sign(["post", "application/json", PATH, body, DATE]);
    const request = postRequest({ body, headers: { [HEADER]: signature } });

    expect(await failure(verifyDeliveryStatusCallback(request, OPTIONS))).toBeInstanceOf(
      RayoSmsInvalidArgumentError,
    );
  });
});

describe("the Date check", () => {
  const age = DEFAULT_CALLBACK_MAX_AGE_SECONDS * 1000;

  it.each([
    ["just within the default age, after", age],
    ["just within the default age, before", -age],
  ])("accepts a callback %s", async (_case, offset) => {
    vi.setSystemTime(Date.parse(DATE) + offset);

    expect(await verifyCallbackSignature(POST_PARTS)).toBe(true);
  });

  it.each([
    ["older than the default age", age + 1000],
    ["dated further ahead than the default age", -age - 1000],
  ])("rejects a callback %s", async (_case, offset) => {
    vi.setSystemTime(Date.parse(DATE) + offset);
    const request = postRequest();

    expect(await verifyCallbackSignature(POST_PARTS)).toBe(false);
    const error = await failure(verifyDeliveryStatusCallback(request, OPTIONS));
    expect(error).toBeInstanceOf(RayoSmsSignatureError);
    expect((error as Error).message).toContain("too far from now");
  });

  it("follows maxAgeSeconds, and skips the check when it is null", async () => {
    vi.setSystemTime(Date.parse(DATE) + 600_000);

    expect(await verifyCallbackSignature(POST_PARTS)).toBe(false);
    expect(await verifyCallbackSignature({ ...POST_PARTS, maxAgeSeconds: 601 })).toBe(true);
    expect(await verifyCallbackSignature({ ...POST_PARTS, maxAgeSeconds: null })).toBe(true);
  });

  it("rejects a signed Date that is not a date, and accepts it when the check is off", async () => {
    const date = "yesterday";
    const signature = await sign(["post", "application/json", PATH, BODY, date]);
    const parts = { ...POST_PARTS, date, signature };

    expect(await verifyCallbackSignature(parts)).toBe(false);
    expect(await verifyCallbackSignature({ ...parts, maxAgeSeconds: null })).toBe(true);
  });
});

describe("verifyCallbackSignature", () => {
  it("accepts the parts of a signed POST, in any case of the method", async () => {
    expect(await verifyCallbackSignature(POST_PARTS)).toBe(true);
    expect(await verifyCallbackSignature({ ...POST_PARTS, method: "post" })).toBe(true);
  });

  it("leaves a GET's content type out of the signature", async () => {
    const parts = { ...POST_PARTS, method: "GET", payload: QUERY, signature: GET_SIGNATURE };

    expect(await verifyCallbackSignature(parts)).toBe(true);
    expect(await verifyCallbackSignature({ ...parts, contentType: undefined })).toBe(true);
  });

  it.each([
    ["no signature", { signature: undefined }],
    ["a null signature", { signature: null }],
    ["no Date", { date: undefined }],
    ["a changed payload", { payload: `${BODY} ` }],
  ])("returns false for %s", async (_case, parts) => {
    expect(await verifyCallbackSignature({ ...POST_PARTS, ...parts })).toBe(false);
  });

  it.each([
    ["a payload that is not a string", { payload: undefined }],
    ["a path that is not a string", { path: null }],
    ["no signing secret", { signingSecret: undefined }],
  ])("throws for %s", async (_case, parts) => {
    const error = await failure(
      verifyCallbackSignature({ ...POST_PARTS, ...parts } as unknown as CallbackSignatureParts),
    );

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
  });
});

describe("parseDeliveryStatusCallback", () => {
  it("reads a POST's JSON body and a GET's query string alike", () => {
    expect(parseDeliveryStatusCallback(BODY, "POST")).toEqual(UPDATE);
    expect(parseDeliveryStatusCallback(QUERY, "GET")).toEqual(UPDATE);
  });

  it("accepts an update without the optional fields", () => {
    const required: Partial<typeof UPDATE> = { ...UPDATE };
    delete required.clientRequestId;
    delete required.errorDescription;

    expect(parseDeliveryStatusCallback(JSON.stringify(required), "post")).toEqual(required);
  });

  it.each([
    ["a body that is not JSON", "{", "POST"],
    ["a JSON array", "[]", "POST"],
    ["a value that is not a string", JSON.stringify({ ...UPDATE, senderId: 1 }), "POST"],
    [
      "no internalSmsOutDeliveryId",
      JSON.stringify({ ...UPDATE, internalSmsOutDeliveryId: "" }),
      "POST",
    ],
    ["an unknown status", JSON.stringify({ ...UPDATE, status: "paused" }), "POST"],
    ["a query without a status", "internalSmsOutDeliveryId=abc", "GET"],
  ])("rejects %s", (_case, payload, method) => {
    expect(() => parseDeliveryStatusCallback(payload, method)).toThrow(RayoSmsInvalidArgumentError);
  });
});
