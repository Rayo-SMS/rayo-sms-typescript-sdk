import { describe, expect, it } from "vitest";
import {
  type ListMessagesQuery,
  type Message,
  RayoSmsApiError,
  RayoSmsInvalidArgumentError,
} from "../src/index.ts";
import {
  BASE_URL,
  MOBILE_NUMBER,
  OTHER_MOBILE_NUMBER,
  clientWith,
  fakeFetch,
  json,
} from "./helpers.ts";

const REQUEST_ID = "1da8812d-2116-428c-b27a-562d39ba6ff3";
const OTHER_REQUEST_ID = "6f0c1a3e-5b7d-4c2e-9f10-2a3b4c5d6e7f";

function message(id: string, mobileNumber = MOBILE_NUMBER): Message {
  return {
    id,
    smsServerRequestId: REQUEST_ID,
    smsRequestScheduleId: null,
    clientRequestId: null,
    senderId: "MyShop",
    mobileNumber,
    status: "delivered",
    errorDescription: null,
    credits: 1,
    createdAtUtc: "2026-12-01T10:00:00Z",
    createdAtInUserTimeZone: "2026-12-01T12:00:00+02:00",
    lastStatusUpdatedAtUtc: "2026-12-01T10:00:05Z",
    lastStatusUpdatedAtInUserTimeZone: "2026-12-01T12:00:05+02:00",
  };
}

function page(messages: Message[], nextCursor: string | null): unknown {
  return {
    requestId: "7d6939ec-7213-4bf9-9b41-2902b54cfa71",
    timeZone: "Athens",
    messages,
    pagination: { limit: 25, sort: "asc", hasMore: nextCursor !== null, nextCursor },
  };
}

/** A fetch that answers each page by its cursor: no cursor is the first page. */
function pages(byCursor: Record<string, unknown>): ReturnType<typeof fakeFetch> {
  return fakeFetch((request) => {
    const cursor = new URL(request.url).searchParams.get("cursor") ?? "";
    const body = byCursor[cursor];
    return body === undefined ? json(404, {}) : json(200, body);
  });
}

function query(request: Request | undefined): Record<string, string> {
  return Object.fromEntries(new URL(request?.url ?? "").searchParams);
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

describe("listMessages", () => {
  it("returns one page, sending no parameters by default", async () => {
    const body = page([message("m1")], "c2");
    const { fetch, requests } = fakeFetch(() => json(200, body));
    const result = await clientWith(fetch).listMessages();

    expect(result).toEqual(body);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe(`${BASE_URL}/v1/messages`);
  });

  it("sends every filter in the form the API expects", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    await clientWith(fetch).listMessages({
      sort: "desc",
      limit: 100,
      dateFrom: new Date("2026-12-01T00:00:00Z"),
      dateTo: "2026-12-02T00:00:00+02:00",
      status: ["delivered", "not_delivered"],
      mobileNumber: "+3069",
      clientRequestId: "Order 1001",
      smsServerRequestId: [REQUEST_ID, OTHER_REQUEST_ID],
      smsRequestScheduleId: OTHER_REQUEST_ID,
      returnMessageContent: true,
      cursor: "abc",
    });

    expect(query(requests[0])).toEqual({
      sort: "desc",
      limit: "100",
      dateFrom: "2026-12-01T00:00:00.000Z",
      dateTo: "2026-12-02T00:00:00+02:00",
      status: "delivered,not_delivered",
      mobileNumber: "+3069",
      clientRequestId: "Order 1001",
      smsServerRequestId: `${REQUEST_ID},${OTHER_REQUEST_ID}`,
      smsRequestScheduleId: OTHER_REQUEST_ID,
      returnMessageContent: "true",
      cursor: "abc",
    });
    // A literal + would reach the API as a space.
    expect(requests[0]?.url).toContain("dateTo=2026-12-02T00%3A00%3A00%2B02%3A00");
    expect(requests[0]?.url).toContain("mobileNumber=%2B3069");
  });

  it("takes a single status and a single request id", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    await clientWith(fetch).listMessages({
      status: "sent",
      smsServerRequestId: REQUEST_ID,
      returnMessageContent: false,
    });

    expect(query(requests[0])).toEqual({
      status: "sent",
      smsServerRequestId: REQUEST_ID,
      returnMessageContent: "false",
    });
  });

  it("leaves out fields that are undefined", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    await clientWith(fetch).listMessages({ sort: undefined, status: undefined, cursor: undefined });

    expect(query(requests[0])).toEqual({});
  });

  it.each([
    ["an unknown sort", { sort: "newest" }],
    ["a limit of 0", { limit: 0 }],
    ["a limit over 100", { limit: 101 }],
    ["a fractional limit", { limit: 2.5 }],
    ["a date without offset", { dateFrom: "2026-12-01T00:00:00" }],
    ["a date that is not a string or Date", { dateTo: 1_764_547_200_000 }],
    [
      "dateTo before dateFrom",
      { dateFrom: "2026-12-02T00:00:00Z", dateTo: "2026-12-01T00:00:00Z" },
    ],
    [
      "dateTo equal to dateFrom",
      { dateFrom: "2026-12-01T02:00:00+02:00", dateTo: "2026-12-01T00:00:00Z" },
    ],
    ["an unknown status", { status: "read" }],
    ["no statuses", { status: [] }],
    ["a mobile number with spaces", { mobileNumber: "30 690" }],
    ["a blank clientRequestId", { clientRequestId: " " }],
    ["no request ids", { smsServerRequestId: [] }],
    [
      "more than 100 request ids",
      { smsServerRequestId: Array.from({ length: 101 }, () => REQUEST_ID) },
    ],
    ["a request id with a comma", { smsServerRequestId: `${REQUEST_ID},${OTHER_REQUEST_ID}` }],
    ["a blank schedule id", { smsRequestScheduleId: "" }],
    ["a returnMessageContent that is not a boolean", { returnMessageContent: "true" }],
    ["an empty cursor", { cursor: "" }],
    ["a query that is not an object", "status=sent"],
    ["a misspelled field", { statuses: ["failure"] }],
  ])("rejects %s without calling the API", async (_case, bad) => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    const error = await clientWith(fetch)
      .listMessages(bad as ListMessagesQuery)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
    expect(requests).toHaveLength(0);
  });

  it("passes on the API's 422", async () => {
    const { fetch } = fakeFetch(() => json(422, { error: "Invalid cursor" }));
    const error = await clientWith(fetch)
      .listMessages({ cursor: "stale" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 422, error: "Invalid cursor" });
  });

  it.each([
    ["no messages list", { pagination: { nextCursor: null } }],
    ["no pagination", { messages: [] }],
    ["a nextCursor that is not a string or null", { messages: [], pagination: { nextCursor: 1 } }],
    ["messages that are not objects", { messages: ["m1"], pagination: { nextCursor: null } }],
  ])("treats a 200 with %s as a failure", async (_case, body) => {
    const { fetch } = fakeFetch(() => json(200, body));
    const error = await clientWith(fetch)
      .listMessages()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200 });
  });
});

describe("messages", () => {
  it("yields the messages of every page, following the cursors with the same query", async () => {
    const { fetch, requests } = pages({
      "": page([message("m1"), message("m2")], "c2"),
      c2: page([message("m3", OTHER_MOBILE_NUMBER)], "c3"),
      c3: page([], null),
    });
    const ids = (await collect(clientWith(fetch).messages({ status: "delivered", limit: 2 }))).map(
      ({ id }) => id,
    );

    expect(ids).toEqual(["m1", "m2", "m3"]);
    expect(requests.map(query)).toEqual([
      { status: "delivered", limit: "2" },
      { status: "delivered", limit: "2", cursor: "c2" },
      { status: "delivered", limit: "2", cursor: "c3" },
    ]);
  });

  it("starts from the query's cursor", async () => {
    const { fetch, requests } = pages({ c2: page([message("m3")], null) });
    const ids = (await collect(clientWith(fetch).messages({ cursor: "c2" }))).map(({ id }) => id);

    expect(ids).toEqual(["m3"]);
    expect(requests.map(query)).toEqual([{ cursor: "c2" }]);
  });

  it("fetches nothing until the loop starts, and no further page after a break", async () => {
    const { fetch, requests } = pages({
      "": page([message("m1"), message("m2")], "c2"),
      c2: page([message("m3")], null),
    });
    const iterator = clientWith(fetch).messages();
    expect(requests).toHaveLength(0);

    for await (const { id } of iterator) {
      if (id === "m1") break;
    }
    expect(requests).toHaveLength(1);
  });

  it("checks the query when called, before anything is fetched", () => {
    const { fetch, requests } = pages({});

    expect(() => clientWith(fetch).messages({ limit: 0 })).toThrow(RayoSmsInvalidArgumentError);
    expect(requests).toHaveLength(0);
  });

  it("rejects the loop with a page's error, after yielding the pages before it", async () => {
    const { fetch } = pages({ "": page([message("m1")], "c2") });
    const seen: string[] = [];
    const error = await (async () => {
      for await (const { id } of clientWith(fetch).messages()) seen.push(id);
    })().catch((caught: unknown) => caught);

    expect(seen).toEqual(["m1"]);
    expect(error).toMatchObject({ status: 404 });
  });

  it("stops with an error when the API returns the same cursor again", async () => {
    const { fetch, requests } = pages({
      "": page([message("m1")], "c2"),
      c2: page([message("m2")], "c2"),
    });
    const error = await collect(clientWith(fetch).messages()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(requests).toHaveLength(2);
  });

  it("stops with an error when cursors start to cycle", async () => {
    const { fetch, requests } = pages({
      "": page([message("m1")], "c2"),
      c2: page([message("m2")], "c3"),
      c3: page([message("m3")], "c2"),
    });
    const error = await collect(clientWith(fetch).messages()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(requests).toHaveLength(3);
  });

  it("cancels the iteration when the signal aborts", async () => {
    const controller = new AbortController();
    const reason = new Error("user cancelled");
    const { fetch, requests } = pages({
      "": page([message("m1")], "c2"),
      c2: page([message("m2")], null),
    });
    const error = await (async () => {
      for await (const { id } of clientWith(fetch).messages({}, { signal: controller.signal })) {
        if (id === "m1") controller.abort(reason);
      }
    })().catch((caught: unknown) => caught);

    expect(error).toBe(reason);
    expect(requests).toHaveLength(1);
  });

  it("stops in the middle of the last page when the signal aborts", async () => {
    const controller = new AbortController();
    const reason = new Error("user cancelled");
    const { fetch } = pages({ "": page([message("m1"), message("m2"), message("m3")], null) });
    const seen: string[] = [];
    const error = await (async () => {
      for await (const { id } of clientWith(fetch).messages({}, { signal: controller.signal })) {
        seen.push(id);
        if (id === "m1") controller.abort(reason);
      }
    })().catch((caught: unknown) => caught);

    expect(error).toBe(reason);
    expect(seen).toEqual(["m1"]);
  });

  it("rejects when the signal aborts after the last item", async () => {
    const controller = new AbortController();
    const reason = new Error("user cancelled");
    const { fetch } = pages({ "": page([message("m1")], null) });
    const error = await (async () => {
      for await (const { id } of clientWith(fetch).messages({}, { signal: controller.signal })) {
        if (id === "m1") controller.abort(reason);
      }
    })().catch((caught: unknown) => caught);

    expect(error).toBe(reason);
  });
});
