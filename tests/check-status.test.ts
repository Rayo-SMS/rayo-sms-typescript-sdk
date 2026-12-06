import { describe, expect, it } from "vitest";
import {
  type CheckStatusQuery,
  DELIVERY_STATUSES,
  FINAL_DELIVERY_STATUSES,
  isFinalDeliveryStatus,
  RayoSmsApiError,
  RayoSmsInvalidArgumentError,
} from "../src/index.ts";
import { BASE_URL, MOBILE_NUMBER, clientWith, fakeFetch, json } from "./helpers.ts";

const STATUSES = [
  {
    smsServerRequestId: "1da8812d-2116-428c-b27a-562d39ba6ff3",
    clientRequestId: "order-1001",
    internalSmsOutDeliveryId: "e2c913e3-6b5d-48a0-9105-45c88510da3d",
    mobileNumber: MOBILE_NUMBER,
    status: "delivered",
  },
  {
    smsServerRequestId: "1da8812d-2116-428c-b27a-562d39ba6ff3",
    clientRequestId: null,
    internalSmsOutDeliveryId: "0b7d1f53-8b51-4d0c-a1d5-1c3c2c0f3a11",
    mobileNumber: "306900000002",
    status: "sent",
  },
];

describe("checkStatus", () => {
  it("looks a request up by its smsServerRequestId", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, STATUSES));
    const statuses = await clientWith(fetch).checkStatus({
      smsServerRequestId: "1da8812d-2116-428c-b27a-562d39ba6ff3",
    });

    expect(statuses).toEqual(STATUSES);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe(
      `${BASE_URL}/v1/check_status?smsServerRequestId=1da8812d-2116-428c-b27a-562d39ba6ff3`,
    );
    expect(requests[0]?.headers.get("Content-Type")).toBeNull();
  });

  it("looks a request up by its clientRequestId, as it is and URL-encoded", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, STATUSES));
    await clientWith(fetch).checkStatus({ clientRequestId: " order #1/2 & more " });

    const url = new URL(requests[0]?.url ?? "");
    expect(url.searchParams.get("clientRequestId")).toBe(" order #1/2 & more ");
    expect([...url.searchParams.keys()]).toEqual(["clientRequestId"]);
  });

  it.each([
    ["both ids", { smsServerRequestId: "a", clientRequestId: "b" }],
    ["neither id", {}],
    ["a blank id", { clientRequestId: "  " }],
    ["an id that is not a string", { smsServerRequestId: 42 }],
    ["no query", null],
  ])("rejects %s without calling the API", async (_case, query) => {
    const { fetch, requests } = fakeFetch(() => json(200, STATUSES));
    const error = await clientWith(fetch)
      .checkStatus(query as CheckStatusQuery)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
    expect(requests).toHaveLength(0);
  });

  it("rejects with a 404 when no SMS of the request is found, without retrying", async () => {
    const { fetch, requests } = fakeFetch(() => json(404, { error: "No record(s) found" }));
    const error = await clientWith(fetch)
      .checkStatus({ clientRequestId: "order-unknown" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 404, error: "No record(s) found" });
    expect(requests).toHaveLength(1);
  });

  it("treats a 200 that is not a list as a failure", async () => {
    const { fetch } = fakeFetch(() => json(200, { statuses: STATUSES }));
    const error = await clientWith(fetch)
      .checkStatus({ clientRequestId: "order-1001" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200 });
  });
});

describe("delivery statuses", () => {
  it("lists every status the API reports", () => {
    expect([...DELIVERY_STATUSES].sort()).toEqual(
      [
        "delivered",
        "error",
        "failure",
        "new",
        "not_delivered",
        "processing_error",
        "sent",
        "temp_locked",
        "unknown_delivery",
      ].sort(),
    );
  });

  it("knows which statuses will not change any more", () => {
    expect([...FINAL_DELIVERY_STATUSES].sort()).toEqual(
      ["delivered", "failure", "not_delivered", "processing_error", "unknown_delivery"].sort(),
    );
    expect(isFinalDeliveryStatus("delivered")).toBe(true);
    expect(isFinalDeliveryStatus("sent")).toBe(false);
    expect(isFinalDeliveryStatus("error")).toBe(false);
    expect(isFinalDeliveryStatus("something new")).toBe(false);
  });

  it("cannot be changed by callers", () => {
    expect(Object.isFrozen(DELIVERY_STATUSES)).toBe(true);
    expect(Object.isFrozen(FINAL_DELIVERY_STATUSES)).toBe(true);
  });
});
