import { describe, expect, it } from "vitest";
import { RayoSmsApiError } from "../src/index.ts";
import { BASE_URL, clientWith, fakeFetch, json } from "./helpers.ts";

const BALANCE = {
  request_id: "7d6939ec-7213-4bf9-9b41-2902b54cfa71",
  balance: { credits: 4240.5 },
};

describe("getBalance", () => {
  it("returns the account's balance in credits", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, BALANCE));
    const balance = await clientWith(fetch).getBalance();

    expect(balance).toEqual(BALANCE);
    expect(balance.balance.credits).toBe(4240.5);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe(`${BASE_URL}/v1/balance_in_credits`);
    expect(requests[0]?.headers.get("Content-Type")).toBeNull();
  });

  it.each([
    ["no balance", { request_id: "x" }],
    ["credits that are not a number", { request_id: "x", balance: { credits: "4240" } }],
    ["a body that is not JSON", "OK"],
  ])("treats a 200 with %s as a failure", async (_case, body) => {
    const { fetch } = fakeFetch(() =>
      typeof body === "string" ? new Response(body, { status: 200 }) : json(200, body),
    );
    const error = await clientWith(fetch)
      .getBalance()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200 });
  });
});
