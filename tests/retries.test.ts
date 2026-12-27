import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_RETRIES,
  MAX_RETRIES,
  RayoSmsApiError,
  RayoSmsClient,
  RayoSmsConnectionError,
  RayoSmsInvalidArgumentError,
  RayoSmsTimeoutError,
} from "../src/index.ts";
import { API_KEY, BASE_URL, MOBILE_NUMBER, clientWith, fakeFetch, json } from "./helpers.ts";

const BALANCE = { request_id: "7d6939ec-7213-4bf9-9b41-2902b54cfa71", balance: { credits: 10 } };

/** A fetch that answers each request with the next item: a Response, or an error to throw. */
function sequence(...answers: (Response | Error)[]): ReturnType<typeof fakeFetch> {
  return fakeFetch(() => {
    const answer = answers.shift();
    if (answer === undefined) throw new Error("No more answers");
    if (answer instanceof Error) throw answer;
    return answer;
  });
}

/** Settles a promise into its value or its rejection, so a rejection is never left unhandled. */
function settle(promise: Promise<unknown>): Promise<unknown> {
  return promise.catch((caught: unknown) => caught);
}

beforeEach(() => {
  vi.useFakeTimers();
  // The jitter then always picks the longest wait: 500 ms, then 1 s, then 2 s...
  vi.spyOn(Math, "random").mockReturnValue(1);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("retries of read requests", () => {
  it("retries a 5xx, waiting longer before each retry", async () => {
    const { fetch, requests } = sequence(
      json(503, { error: "Service Unavailable" }),
      json(500, {}),
      json(200, BALANCE),
    );
    const result = settle(clientWith(fetch).getBalance());

    await vi.advanceTimersByTimeAsync(0);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(requests).toHaveLength(3);
    expect(await result).toEqual(BALANCE);
  });

  it("waits between half and all of the backoff, at random", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { fetch, requests } = sequence(json(502, {}), json(200, BALANCE));
    const result = settle(clientWith(fetch).getBalance());

    await vi.advanceTimersByTimeAsync(249);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(requests).toHaveLength(2);
    expect(await result).toEqual(BALANCE);
  });

  it(`gives up after ${String(DEFAULT_MAX_RETRIES)} retries with the last error`, async () => {
    const { fetch, requests } = sequence(
      json(500, {}),
      json(502, {}),
      json(503, { error: "Down" }),
    );
    const result = settle(clientWith(fetch).getBalance());
    await vi.runAllTimersAsync();

    const error = await result;
    expect(requests).toHaveLength(3);
    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 503, error: "Down" });
  });

  it("retries as often as maxRetries says, or not at all with 0", async () => {
    const none = sequence(json(500, {}), json(200, BALANCE));
    await vi.runAllTimersAsync();
    expect(await settle(clientWith(none.fetch, { maxRetries: 0 }).getBalance())).toBeInstanceOf(
      RayoSmsApiError,
    );
    expect(none.requests).toHaveLength(1);

    const four = sequence(
      json(500, {}),
      json(500, {}),
      json(500, {}),
      json(500, {}),
      json(200, BALANCE),
    );
    const result = settle(clientWith(four.fetch, { maxRetries: 4 }).getBalance());
    await vi.runAllTimersAsync();
    expect(await result).toEqual(BALANCE);
    expect(four.requests).toHaveLength(5);
  });

  it("retries a connection error", async () => {
    const { fetch, requests } = sequence(new TypeError("fetch failed"), json(200, BALANCE));
    const result = settle(clientWith(fetch).getBalance());
    await vi.runAllTimersAsync();

    expect(await result).toEqual(BALANCE);
    expect(requests).toHaveLength(2);
  });

  it("retries a preview, which changes nothing although it is a POST", async () => {
    const preview = { parts: 1, credits: 1 };
    const { fetch, requests } = sequence(
      json(503, {}),
      new TypeError("fetch failed"),
      json(200, preview),
    );
    const result = settle(clientWith(fetch).previewSms({ smsBody: "Hi" }));
    await vi.runAllTimersAsync();

    expect(await result).toEqual(preview);
    expect(requests.map((request) => request.method)).toEqual(["POST", "POST", "POST"]);
    expect(await requests[2]?.json()).toEqual({ smsBody: "Hi" });
  });

  it("retries a page of sender ids", async () => {
    const page = { senderIds: [], pagination: { nextCursor: null } };
    const { fetch, requests } = sequence(json(503, {}), json(200, page));
    const result = settle(clientWith(fetch).listSenderIds());
    await vi.runAllTimersAsync();

    expect(await result).toEqual(page);
    expect(requests).toHaveLength(2);
  });

  it("retries a timeout, and gives up with a timeout error", async () => {
    let calls = 0;
    const fetch: typeof globalThis.fetch = (_input, init) => {
      calls++;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    };
    const result = settle(clientWith(fetch, { timeoutMs: 100 }).getBalance());
    await vi.runAllTimersAsync();

    expect(await result).toBeInstanceOf(RayoSmsTimeoutError);
    expect(calls).toBe(3);
  });

  it("waits as long as a 429's Retry-After says, in seconds", async () => {
    const { fetch, requests } = sequence(
      new Response(null, { status: 429, headers: { "Retry-After": "3" } }),
      json(200, BALANCE),
    );
    const result = settle(clientWith(fetch).getBalance());

    await vi.advanceTimersByTimeAsync(2_999);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(requests).toHaveLength(2);
    expect(await result).toEqual(BALANCE);
  });

  it("waits as long as Retry-After says, as a date", async () => {
    const { fetch, requests } = sequence(
      new Response(null, {
        status: 503,
        headers: { "Retry-After": new Date(Date.now() + 5_000).toUTCString() },
      }),
      json(200, BALANCE),
    );
    const result = settle(clientWith(fetch).getBalance());

    await vi.advanceTimersByTimeAsync(4_000);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(requests).toHaveLength(2);
    expect(await result).toEqual(BALANCE);
  });

  it("does not wait for a Retry-After of more than a minute", async () => {
    const { fetch, requests } = sequence(
      new Response(null, { status: 429, headers: { "Retry-After": "120" } }),
      json(200, BALANCE),
    );
    const error = await settle(clientWith(fetch).getBalance());

    expect(error).toMatchObject({ status: 429 });
    expect(requests).toHaveLength(1);
  });

  it.each([[400], [401], [404], [422]])("does not retry a %i", async (status) => {
    const { fetch, requests } = sequence(json(status, {}), json(200, BALANCE));
    const error = await settle(clientWith(fetch).getBalance());

    expect(error).toMatchObject({ status });
    expect(requests).toHaveLength(1);
  });

  it("stops waiting and rejects with the signal's reason when aborted between attempts", async () => {
    const controller = new AbortController();
    const reason = new Error("user cancelled");
    const { fetch, requests } = sequence(json(503, {}), json(200, BALANCE));
    const result = settle(clientWith(fetch).getBalance({ signal: controller.signal }));

    await vi.advanceTimersByTimeAsync(100);
    controller.abort(reason);
    await vi.runAllTimersAsync();

    expect(await result).toBe(reason);
    expect(requests).toHaveLength(1);
  });

  it("retries a page of a list in the middle of a loop, yielding every item once", async () => {
    const page = (ids: string[], nextCursor: string | null): Response =>
      json(200, {
        messages: ids.map((id) => ({ id })),
        pagination: { limit: 25, sort: "asc", hasMore: nextCursor !== null, nextCursor },
      });
    const { fetch, requests } = sequence(
      page(["m1", "m2"], "c2"),
      json(503, {}),
      page(["m3"], null),
    );
    const ids: string[] = [];
    const loop = (async () => {
      for await (const { id } of clientWith(fetch).messages()) ids.push(id);
    })();
    await vi.runAllTimersAsync();
    await loop;

    expect(ids).toEqual(["m1", "m2", "m3"]);
    expect(requests.map((request) => new URL(request.url).searchParams.get("cursor"))).toEqual([
      null,
      "c2",
      "c2",
    ]);
  });
});

describe("sends", () => {
  const SMS = { fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody: "Hi" };

  it("are never retried after a 5xx", async () => {
    const { fetch, requests } = sequence(json(503, {}), json(200, {}));
    const error = await settle(clientWith(fetch).sendSms(SMS));

    expect(error).toMatchObject({ status: 503 });
    expect(requests).toHaveLength(1);
  });

  it("are never retried after a connection error", async () => {
    const { fetch, requests } = sequence(new TypeError("fetch failed"), json(200, {}));
    const error = await settle(clientWith(fetch).sendSms(SMS));

    expect(error).toBeInstanceOf(RayoSmsConnectionError);
    expect(requests).toHaveLength(1);
  });
});

describe("maxRetries", () => {
  it.each([[-1], [1.5], [MAX_RETRIES + 1], [Number.NaN], ["2"]])("rejects %s", (maxRetries) => {
    expect(
      () =>
        new RayoSmsClient({ apiKey: API_KEY, baseUrl: BASE_URL, maxRetries: maxRetries as number }),
    ).toThrow(RayoSmsInvalidArgumentError);
  });

  it("accepts 0 to 10", () => {
    expect(MAX_RETRIES).toBe(10);
    for (const maxRetries of [0, 10]) {
      expect(
        () => new RayoSmsClient({ apiKey: API_KEY, baseUrl: BASE_URL, maxRetries }),
      ).not.toThrow();
    }
  });
});
