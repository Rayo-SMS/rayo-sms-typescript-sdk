import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  RayoSmsApiError,
  RayoSmsClient,
  RayoSmsConnectionError,
  RayoSmsError,
  RayoSmsInvalidArgumentError,
  RayoSmsTimeoutError,
  VERSION,
} from "../src/index.ts";
import { API_KEY, BASE_URL, MOBILE_NUMBER, clientWith, fakeFetch, json } from "./helpers.ts";

const SUCCESS = {
  result: {
    username: "user1",
    resultCode: "1",
    resultDescription: "SUCCESS",
    clientRequestId: null,
    smsServerRequestId: "cc479845-0f15-4ae7-b645-6ef6489868c1",
    smsRequestScheduleId: null,
  },
};

const SMS = { fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody: "Hello" };

describe("RayoSmsClient", () => {
  describe("baseUrl", () => {
    it.each([
      [BASE_URL, `${BASE_URL}/v1/`],
      [`${BASE_URL}/`, `${BASE_URL}/v1/`],
      [`${BASE_URL}/v1`, `${BASE_URL}/v1/`],
      [`${BASE_URL}/v1/`, `${BASE_URL}/v1/`],
      [`  ${BASE_URL}/V1//  `, `${BASE_URL}/V1/`],
      [`${BASE_URL}/sms`, `${BASE_URL}/sms/v1/`],
      ["http://localhost:3000", "http://localhost:3000/v1/"],
      ["http://app.localhost:3000/", "http://app.localhost:3000/v1/"],
      ["http://sms.test", "http://sms.test/v1/"],
      ["http://127.0.0.1:3000", "http://127.0.0.1:3000/v1/"],
      ["http://[::1]:3000", "http://[::1]:3000/v1/"],
    ])("normalizes %s to %s", (baseUrl, expected) => {
      expect(new RayoSmsClient({ apiKey: API_KEY, baseUrl }).baseUrl).toBe(expected);
    });

    it.each([
      [""],
      ["api.example.invalid"],
      ["ftp://api.example.invalid"],
      [`${BASE_URL}/?brand=x`],
      [`${BASE_URL}/#v1`],
      ["https://user:secret@api.example.invalid"],
      ["http://api.example.invalid"],
      ["http://localhost.example.invalid"],
      ["http://192.168.1.10:3000"],
    ])("rejects %j", (baseUrl) => {
      expect(() => new RayoSmsClient({ apiKey: API_KEY, baseUrl })).toThrow(
        RayoSmsInvalidArgumentError,
      );
    });
  });

  describe("apiKey", () => {
    it.each([[""], ["   "], ["Bearer "]])("rejects %j", (apiKey) => {
      expect(() => new RayoSmsClient({ apiKey, baseUrl: BASE_URL })).toThrow(
        "The 'apiKey' option is required.",
      );
    });

    it("rejects a key with characters a header cannot carry, without showing the key", () => {
      const apiKey = `${API_KEY}\nX-Injected: 1`;
      let caught: unknown;
      try {
        new RayoSmsClient({ apiKey, baseUrl: BASE_URL });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RayoSmsInvalidArgumentError);
      expect(String(caught)).not.toContain(API_KEY);
    });

    it("sends the key once, as a bearer token, even when given with a Bearer prefix", async () => {
      const { fetch, requests } = fakeFetch(() => json(200, SUCCESS));
      await clientWith(fetch, { apiKey: `  Bearer ${API_KEY} ` }).sendSms(SMS);
      expect(requests[0]?.headers.get("Authorization")).toBe(`Bearer ${API_KEY}`);
    });

    it("keeps the key out of the client's enumerable properties", () => {
      const client = new RayoSmsClient({ apiKey: API_KEY, baseUrl: BASE_URL });
      expect(JSON.stringify(client)).not.toContain(API_KEY);
      expect(Object.values(client)).not.toContain(API_KEY);
    });
  });

  describe("timeoutMs", () => {
    it.each([[0], [-1], [Number.NaN], [Number.POSITIVE_INFINITY], [MAX_TIMEOUT_MS + 1], ["5000"]])(
      "rejects %s",
      (timeoutMs) => {
        expect(
          () =>
            new RayoSmsClient({
              apiKey: API_KEY,
              baseUrl: BASE_URL,
              timeoutMs: timeoutMs as number,
            }),
        ).toThrow(RayoSmsInvalidArgumentError);
      },
    );

    it("defaults to ten seconds", () => {
      expect(DEFAULT_TIMEOUT_MS).toBe(10_000);
    });

    it("accepts the longest delay a timer can wait", () => {
      expect(
        () => new RayoSmsClient({ apiKey: API_KEY, baseUrl: BASE_URL, timeoutMs: MAX_TIMEOUT_MS }),
      ).not.toThrow();
      expect(MAX_TIMEOUT_MS).toBe(2 ** 31 - 1);
    });
  });

  it("rejects a missing options object", () => {
    expect(() => new RayoSmsClient(undefined as never)).toThrow(RayoSmsInvalidArgumentError);
  });

  describe("requests", () => {
    it("sends JSON with the API key and the SDK's user agent", async () => {
      const { fetch, requests } = fakeFetch(() => json(200, SUCCESS));
      await clientWith(fetch).sendSms(SMS);

      const request = requests[0];
      expect(request?.method).toBe("POST");
      expect(request?.url).toBe(`${BASE_URL}/v1/send_sms`);
      expect(request?.headers.get("Accept")).toBe("application/json");
      expect(request?.headers.get("Content-Type")).toBe("application/json");
      expect(request?.headers.get("User-Agent")).toBe(`rayo-sms-typescript-sdk/${VERSION}`);
    });
  });

  describe("errors", () => {
    it("explains a 401 without a body as an API key problem", async () => {
      const { fetch } = fakeFetch(() => new Response("", { status: 401 }));
      const error = await clientWith(fetch)
        .sendSms(SMS)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RayoSmsApiError);
      expect(error).toBeInstanceOf(RayoSmsError);
      expect(error).toMatchObject({ status: 401, body: undefined });
      expect(String(error)).toContain("the API key is missing, invalid or inactive");
    });

    it("explains a 404 without a JSON body as not found", async () => {
      const { fetch } = fakeFetch(() => new Response("<html>Not Found</html>", { status: 404 }));
      const error = await clientWith(fetch)
        .deleteSchedule("e0b107da-669a-40f5-b4d0-24fc70409307")
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ status: 404, error: undefined });
      expect(String(error)).toContain("The API answered HTTP 404: not found");
    });

    it("reads the error and result of a 422", async () => {
      const body = {
        result: {
          username: null,
          resultCode: "0",
          resultDescription: "ERROR: The property '#/fromLabel' was not found",
          clientRequestId: null,
          smsServerRequestId: null,
        },
        error: "Data sent are invalid",
      };
      const { fetch } = fakeFetch(() => json(422, body));
      const error = await clientWith(fetch)
        .sendSms(SMS)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RayoSmsApiError);
      expect(error).toMatchObject({
        status: 422,
        error: "Data sent are invalid",
        resultCode: "0",
        resultDescription: "ERROR: The property '#/fromLabel' was not found",
        body,
      });
      expect((error as Error).message).toBe(
        "The API answered HTTP 422: Data sent are invalid - ERROR: The property '#/fromLabel' was not found",
      );
    });

    it("reports a redirect instead of following it", async () => {
      const { fetch, requests } = fakeFetch(
        () =>
          new Response(null, {
            status: 301,
            headers: { Location: "https://elsewhere.example.invalid/" },
          }),
      );
      const error = await clientWith(fetch)
        .sendSms(SMS)
        .catch((caught: unknown) => caught);

      expect(requests).toHaveLength(1);
      expect(requests[0]?.redirect).toBe("manual");
      expect(error).toBeInstanceOf(RayoSmsApiError);
      expect(error).toMatchObject({ status: 301 });
      expect((error as Error).message).toBe(
        "The API answered with a redirect (HTTP 301) to https://elsewhere.example.invalid/: check the client's baseUrl.",
      );
    });

    it("reports an opaque redirect, which has no status or location", async () => {
      // Browsers answer redirect: "manual" with status 0; Response.error() has the same shape.
      const fetch: typeof globalThis.fetch = () => Promise.resolve(Response.error());
      const error = await clientWith(fetch)
        .sendSms(SMS)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RayoSmsApiError);
      expect((error as Error).message).toBe(
        "The API answered with a redirect (HTTP 0): check the client's baseUrl.",
      );
    });

    it("keeps a body that is not JSON as text", async () => {
      const { fetch } = fakeFetch(() => new Response("Bad Gateway", { status: 502 }));
      const error = await clientWith(fetch)
        .sendSms(SMS)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RayoSmsApiError);
      expect(error).toMatchObject({ status: 502, body: "Bad Gateway", error: undefined });
    });

    it("turns a network failure into a connection error, with the original as its cause", async () => {
      const failure = new TypeError("fetch failed");
      const { fetch } = fakeFetch(() => {
        throw failure;
      });
      const error = await clientWith(fetch)
        .sendSms(SMS)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RayoSmsConnectionError);
      expect(error).not.toBeInstanceOf(RayoSmsTimeoutError);
      expect((error as Error).cause).toBe(failure);
    });

    it("gives up after timeoutMs with a timeout error", async () => {
      const fetch: typeof globalThis.fetch = (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      const error = await clientWith(fetch, { timeoutMs: 20 })
        .sendSms(SMS)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RayoSmsTimeoutError);
      expect(error).toBeInstanceOf(RayoSmsConnectionError);
      expect((error as Error).message).toBe("The API did not answer within 20 ms.");
    });
  });

  describe("cancelling", () => {
    it("rejects with the signal's reason when aborted during the request", async () => {
      const controller = new AbortController();
      const reason = new Error("user cancelled");
      const fetch: typeof globalThis.fetch = (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
          controller.abort(reason);
        });

      await expect(clientWith(fetch).sendSms(SMS, { signal: controller.signal })).rejects.toBe(
        reason,
      );
    });

    it("accepts null options from JavaScript callers", async () => {
      const { fetch } = fakeFetch(() => json(200, SUCCESS));
      await expect(clientWith(fetch).sendSms(SMS, null as never)).resolves.toMatchObject({
        resultCode: "1",
      });
    });

    it("sends nothing when the signal is already aborted", async () => {
      const { fetch, requests } = fakeFetch(() => json(200, SUCCESS));
      const reason = new Error("already cancelled");

      await expect(
        clientWith(fetch).sendSms(SMS, { signal: AbortSignal.abort(reason) }),
      ).rejects.toBe(reason);
      expect(requests).toHaveLength(0);
    });
  });
});
