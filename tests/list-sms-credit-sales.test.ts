import { describe, expect, it } from "vitest";
import {
  type ListSmsCreditSalesQuery,
  RayoSmsApiError,
  RayoSmsInvalidArgumentError,
  type SmsCreditSale,
} from "../src/index.ts";
import { BASE_URL, clientWith, fakeFetch, json } from "./helpers.ts";

function sale(id: string, numberOfCredits = 1000): SmsCreditSale {
  return {
    id,
    amount: 40,
    vatPercentage: 24,
    vatAmount: 9.6,
    amountPaid: 49.6,
    currency: "EUR",
    numberOfCredits,
    paymentMethod: "credit_or_debit_card",
    acknowledged: true,
    soldAtUtc: "2026-12-01T10:00:00Z",
    soldAtInUserTimeZone: "2026-12-01T12:00:00+02:00",
    createdAtUtc: "2026-12-01T10:00:00Z",
    createdAtInUserTimeZone: "2026-12-01T12:00:00+02:00",
  };
}

function page(smsCreditSales: SmsCreditSale[], nextCursor: string | null): unknown {
  return {
    requestId: "7d6939ec-7213-4bf9-9b41-2902b54cfa71",
    timeZone: "Athens",
    smsCreditSales,
    pagination: { limit: 25, sort: "desc", hasMore: nextCursor !== null, nextCursor },
  };
}

function query(request: Request | undefined): Record<string, string> {
  return Object.fromEntries(new URL(request?.url ?? "").searchParams);
}

describe("listSmsCreditSales", () => {
  it("returns one page of credit orders", async () => {
    const body = page([sale("s1")], null);
    const { fetch, requests } = fakeFetch(() => json(200, body));
    const result = await clientWith(fetch).listSmsCreditSales();

    expect(result).toEqual(body);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe(`${BASE_URL}/v1/sms_credit_sales`);
  });

  it("sends the sort, the dates and the cursor", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    await clientWith(fetch).listSmsCreditSales({
      sort: "desc",
      dateFrom: "2026-01-01T00:00:00+02:00",
      dateTo: new Date("2027-01-01T00:00:00Z"),
      cursor: "abc",
    });

    expect(query(requests[0])).toEqual({
      sort: "desc",
      dateFrom: "2026-01-01T00:00:00+02:00",
      dateTo: "2027-01-01T00:00:00.000Z",
      cursor: "abc",
    });
  });

  it.each([
    ["an unknown sort", { sort: "DESC" }],
    ["an invalid date", { dateFrom: "2026-02-30T00:00:00Z" }],
    [
      "dateTo before dateFrom",
      { dateFrom: "2026-12-02T00:00:00Z", dateTo: "2026-12-01T00:00:00Z" },
    ],
    ["a blank cursor", { cursor: "  " }],
    ["a limit, which credit orders do not take", { limit: 10 }],
  ])("rejects %s without calling the API", async (_case, bad) => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));
    const error = await clientWith(fetch)
      .listSmsCreditSales(bad as ListSmsCreditSalesQuery)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
    expect(requests).toHaveLength(0);
  });

  it("treats a 200 without a list of orders as a failure", async () => {
    const { fetch } = fakeFetch(() =>
      json(200, { messages: [], pagination: { nextCursor: null } }),
    );
    const error = await clientWith(fetch)
      .listSmsCreditSales()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200 });
  });
});

describe("smsCreditSales", () => {
  it("yields the orders of every page, following the cursors with the same query", async () => {
    const { fetch, requests } = fakeFetch((request) => {
      const cursor = new URL(request.url).searchParams.get("cursor");
      return json(
        200,
        cursor === null ? page([sale("s1"), sale("s2")], "c2") : page([sale("s3", 500)], null),
      );
    });
    let credits = 0;
    for await (const { numberOfCredits } of clientWith(fetch).smsCreditSales({ sort: "desc" })) {
      credits += numberOfCredits;
    }

    expect(credits).toBe(2500);
    expect(requests.map(query)).toEqual([{ sort: "desc" }, { sort: "desc", cursor: "c2" }]);
  });

  it("checks the query when called, before anything is fetched", () => {
    const { fetch, requests } = fakeFetch(() => json(200, page([], null)));

    expect(() => clientWith(fetch).smsCreditSales({ sort: "newest" as "asc" })).toThrow(
      RayoSmsInvalidArgumentError,
    );
    expect(requests).toHaveLength(0);
  });
});
