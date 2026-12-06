import { describe, expect, it } from "vitest";
import {
  RayoSmsApiError,
  RayoSmsClient,
  RayoSmsConnectionError,
  RayoSmsInvalidArgumentError,
} from "../src/index.ts";
import { BASE_URL, clientWith, fakeFetch, json } from "./helpers.ts";

const SCHEDULE_ID = "e0b107da-669a-40f5-b4d0-24fc70409307";

const DELETED = {
  result: {
    username: "user1",
    resultCode: "1",
    resultDescription: "SUCCESS",
    smsRequestScheduleId: SCHEDULE_ID,
  },
};

function changed(smsRequestScheduleState: string): unknown {
  return { result: { ...DELETED.result, smsRequestScheduleState } };
}

type Call = (client: RayoSmsClient, id: string) => Promise<unknown>;

const CALLS: [string, Call, string, string][] = [
  ["deleteSchedule", (client, id) => client.deleteSchedule(id), "DELETE", ""],
  ["disableSchedule", (client, id) => client.disableSchedule(id), "PUT", "/disable"],
  ["enableSchedule", (client, id) => client.enableSchedule(id), "PUT", "/enable"],
];

/**
 * Calls `call` for the schedule `id` against a fake API answering `answer`, and returns what it
 * rejected with.
 */
async function rejection(
  call: Call,
  answer: () => Response,
  id: unknown = SCHEDULE_ID,
): Promise<{ error: unknown; requests: Request[] }> {
  const { fetch, requests } = fakeFetch(answer);
  const error = await call(clientWith(fetch), id as string).then(
    () => undefined,
    (caught: unknown) => caught,
  );
  return { error, requests };
}

describe("deleteSchedule", () => {
  it("deletes the schedule and returns the API's result", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, DELETED));
    const result = await clientWith(fetch).deleteSchedule(SCHEDULE_ID);

    expect(result).toEqual(DELETED.result);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("DELETE");
    expect(requests[0]?.url).toBe(`${BASE_URL}/v1/sms_request_schedules/${SCHEDULE_ID}`);
    expect(requests[0]?.body).toBeNull();
  });

  it("passes on the API's reason when it refuses, keeping the schedule", async () => {
    const reason =
      "Problem destroying SMS Request Schedule: error cannot delete a schedule with delivery history";
    const { error } = await rejection(
      (client, id) => client.deleteSchedule(id),
      () => json(422, { error: reason }),
    );

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 422, error: reason });
    expect((error as Error).message).toContain(reason);
  });
});

describe("disableSchedule", () => {
  it("disables the schedule and returns its new state", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, changed("disabled")));
    const result = await clientWith(fetch).disableSchedule(SCHEDULE_ID);

    expect(result).toEqual({ ...DELETED.result, smsRequestScheduleState: "disabled" });
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url).toBe(`${BASE_URL}/v1/sms_request_schedules/${SCHEDULE_ID}/disable`);
    expect(requests[0]?.body).toBeNull();
  });
});

describe("enableSchedule", () => {
  it.each([["active"], ["expired"]])(
    "enables the schedule and returns its state, %s",
    async (state) => {
      const { fetch, requests } = fakeFetch(() => json(200, changed(state)));
      const result = await clientWith(fetch).enableSchedule(SCHEDULE_ID);

      expect(result.smsRequestScheduleState).toBe(state);
      expect(requests[0]?.method).toBe("PUT");
      expect(requests[0]?.url).toBe(`${BASE_URL}/v1/sms_request_schedules/${SCHEDULE_ID}/enable`);
    },
  );
});

describe.each(CALLS)("%s", (_name, call, method, suffix) => {
  it("URL-encodes the id, sending it otherwise as it is", async () => {
    const { requests } = await rejection(call, () => json(404, {}), " a/b?c#d ");

    expect(requests[0]?.method).toBe(method);
    expect(requests[0]?.url).toBe(
      `${BASE_URL}/v1/sms_request_schedules/%20a%2Fb%3Fc%23d%20${suffix}`,
    );
  });

  it.each([[""], ["   "], ["."], [".."], [null], [42]])(
    "rejects the id %j without calling the API",
    async (id) => {
      const { error, requests } = await rejection(call, () => json(200, {}), id);

      expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
      expect(requests).toHaveLength(0);
    },
  );

  it("rejects with a 404 for a schedule your account does not have", async () => {
    const { error } = await rejection(call, () => json(404, { status: 404, error: "Not Found" }));

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 404, error: "Not Found" });
  });

  it("treats a 200 that does not report a success as a failure", async () => {
    const { error } = await rejection(call, () =>
      json(200, { result: { resultCode: "0", resultDescription: "FAILED" } }),
    );

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200, resultCode: "0", resultDescription: "FAILED" });
  });

  it.each([
    ["a 5xx", () => json(503, { status: 503, error: "Service Unavailable" })],
    ["a 429", () => new Response(null, { status: 429, headers: { "Retry-After": "0" } })],
  ])("is never retried after %s", async (_case, answer) => {
    const { error, requests } = await rejection(call, answer);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(requests).toHaveLength(1);
  });

  it("is never retried after a connection error", async () => {
    const { error, requests } = await rejection(call, () => {
      throw new TypeError("fetch failed");
    });

    expect(error).toBeInstanceOf(RayoSmsConnectionError);
    expect(requests).toHaveLength(1);
  });
});

describe("a state change", () => {
  it("is a failure when the answer has no state", async () => {
    const { error } = await rejection(
      (client, id) => client.disableSchedule(id),
      () => json(200, DELETED),
    );

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200 });
  });

  it("is not sent when the signal is already aborted", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, changed("active")));
    const controller = new AbortController();
    const reason = new Error("stopped");
    controller.abort(reason);
    const error = await clientWith(fetch)
      .enableSchedule(SCHEDULE_ID, { signal: controller.signal })
      .catch((caught: unknown) => caught);

    expect(error).toBe(reason);
    expect(requests).toHaveLength(0);
  });
});
