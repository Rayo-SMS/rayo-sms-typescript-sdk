import { describe, expect, it } from "vitest";
import {
  type ListSenderIdsQuery,
  MAX_SENDER_IDS_PAGE_LIMIT,
  RayoSmsApiError,
  RayoSmsInvalidArgumentError,
  type SenderId,
} from "../src/index.ts";
import { BASE_URL, MOBILE_NUMBER, clientWith, fakeFetch, json } from "./helpers.ts";

function senderId(label: string, overrides: Partial<SenderId> = {}): SenderId {
  return {
    id: `id-of-${label}`,
    label,
    type: "text",
    usable: true,
    active: true,
    confirmationState: "confirmed",
    createdAtUtc: "2026-12-01T08:15:30Z",
    createdAtInUserTimeZone: "2026-12-01T10:15:30+02:00",
    ...overrides,
  };
}

function page(senderIds: SenderId[], nextCursor: string | null): unknown {
  return {
    requestId: "7d6939ec-7213-4bf9-9b41-2902b54cfa71",
    timeZone: "Europe/Athens",
    senderIds,
    pagination: { limit: 25, sort: "asc", hasMore: nextCursor !== null, nextCursor },
  };
}

function query(request: Request | undefined): Record<string, string> {
  return Object.fromEntries(new URL(request?.url ?? "").searchParams);
}

describe("listSenderIds", () => {
  it("returns one page, sending no parameters by default", async () => {
    const body = page(
      [
        senderId("MyShop"),
        senderId(MOBILE_NUMBER, {
          type: "mobile_number",
          usable: false,
          confirmationState: "pending_confirmation",
        }),
      ],
      "c2",
    );
    const { fetch, requests } = fakeFetch(() => json(200, body));
    const result = await clientWith(fetch).listSenderIds();

    expect(result).toEqual(body);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe(`${BASE_URL}/v1/sender_ids`);
  });

  it("sends every field of the query in the form the API expects", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    await clientWith(fetch).listSenderIds({
      usable: true,
      sort: "desc",
      limit: MAX_SENDER_IDS_PAGE_LIMIT,
      cursor: "abc",
    });

    expect(query(requests[0])).toEqual({
      usable: "true",
      sort: "desc",
      limit: "100",
      cursor: "abc",
    });
  });

  it("sends usable: false, which is not the same as leaving it out", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    await clientWith(fetch).listSenderIds({ usable: false });

    expect(query(requests[0])).toEqual({ usable: "false" });
  });

  it("leaves out fields that are undefined", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    await clientWith(fetch).listSenderIds({
      usable: undefined,
      sort: undefined,
      limit: undefined,
      cursor: undefined,
    });

    expect(query(requests[0])).toEqual({});
  });

  it.each([
    ["a usable that is not a boolean", { usable: "true" }],
    ["an unknown sort", { sort: "label" }],
    ["a limit of 0", { limit: 0 }],
    ["a limit over 100", { limit: 101 }],
    ["a fractional limit", { limit: 2.5 }],
    ["a limit that is not a number", { limit: "25" }],
    ["a blank cursor", { cursor: " " }],
    ["a date, which sender ids do not take", { dateFrom: "2026-12-01T00:00:00Z" }],
    ["a misspelled field", { useable: true }],
    ["a query that is not an object", "usable=true"],
  ])("rejects %s without calling the API", async (_case, bad) => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    const error = await clientWith(fetch)
      .listSenderIds(bad as ListSenderIdsQuery)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
    expect(requests).toHaveLength(0);
  });

  it("passes on the API's 422", async () => {
    const reason = "cursor was issued for sort=asc; send the same sort with it";
    const { fetch } = fakeFetch(() => json(422, { error: reason }));
    const error = await clientWith(fetch)
      .listSenderIds({ sort: "desc", cursor: "c2" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 422, error: reason });
  });

  it("treats a 200 without a list of sender ids as a failure", async () => {
    const { fetch } = fakeFetch(() =>
      json(200, { messages: [], pagination: { nextCursor: null } }),
    );
    const error = await clientWith(fetch)
      .listSenderIds()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200 });
  });
});

describe("senderIds", () => {
  it("yields the sender ids of every page, following the cursors with the same query", async () => {
    const { fetch, requests } = fakeFetch((request) => {
      const cursor = new URL(request.url).searchParams.get("cursor");
      return json(
        200,
        cursor === null
          ? page([senderId("MyShop"), senderId("MyBrand")], "c2")
          : page([senderId("Offers")], null),
      );
    });
    const labels: string[] = [];
    for await (const { label } of clientWith(fetch).senderIds({ usable: true, limit: 2 })) {
      labels.push(label);
    }

    expect(labels).toEqual(["MyShop", "MyBrand", "Offers"]);
    expect(requests.map(query)).toEqual([
      { usable: "true", limit: "2" },
      { usable: "true", limit: "2", cursor: "c2" },
    ]);
  });

  it("starts from the query's cursor", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([senderId("Offers")], null)));
    const labels: string[] = [];
    for await (const { label } of clientWith(fetch).senderIds({ cursor: "c2" })) labels.push(label);

    expect(labels).toEqual(["Offers"]);
    expect(requests.map(query)).toEqual([{ cursor: "c2" }]);
  });

  it("checks the query when called, before anything is fetched", () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));

    expect(() => clientWith(fetch).senderIds({ limit: 0 })).toThrow(RayoSmsInvalidArgumentError);
    expect(requests).toHaveLength(0);
  });

  it("cancels the iteration when the signal aborts", async () => {
    const controller = new AbortController();
    const reason = new Error("user cancelled");
    const { fetch, requests } = fakeFetch(() => json(200, page([senderId("MyShop")], "c2")));
    const error = await (async () => {
      for await (const { label } of clientWith(fetch).senderIds(
        {},
        { signal: controller.signal },
      )) {
        if (label === "MyShop") controller.abort(reason);
      }
    })().catch((caught: unknown) => caught);

    expect(error).toBe(reason);
    expect(requests).toHaveLength(1);
  });
});
