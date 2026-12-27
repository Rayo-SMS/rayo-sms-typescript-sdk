import { describe, expect, it } from "vitest";
import {
  type PreviewSmsRequest,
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

const PREVIEW = {
  requestId: "7d6939ec-7213-4bf9-9b41-2902b54cfa71",
  destinationCountry: "GR",
  encoding: "gsm",
  characters: 161,
  parts: 2,
  creditsPerPart: 1.5,
  credits: 3,
};

/** Previews `request` through a fake API and returns the JSON body the client sent. */
async function sentBody(request: unknown): Promise<unknown> {
  const { fetch, requests } = fakeFetch(() => json(200, PREVIEW));
  await clientWith(fetch).previewSms(request as PreviewSmsRequest);
  return requests[0]?.json();
}

describe("previewSms", () => {
  it("returns the parts and the credits of the SMS", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, PREVIEW));
    const preview = await clientWith(fetch).previewSms({
      smsBody: "a".repeat(161),
      toMobileNumber: MOBILE_NUMBER,
    });

    expect(preview).toEqual(PREVIEW);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url).toBe(`${BASE_URL}/v1/preview_sms`);
    expect(requests[0]?.headers.get("Content-Type")).toBe("application/json");
    expect(await requests[0]?.json()).toEqual({
      smsBody: "a".repeat(161),
      toMobileNumber: MOBILE_NUMBER,
    });
  });

  it.each([
    ["left out", {}],
    ["undefined", { toMobileNumber: undefined }],
    ["null", { toMobileNumber: null }],
  ])("sends no mobile number when it is %s", async (_case, fields) => {
    expect(await sentBody({ smsBody: "Hi", ...fields })).toEqual({ smsBody: "Hi" });
  });

  it("keeps the text exactly as given, and trims the mobile number", async () => {
    const smsBody = "  Καλημέρα!\nYour code is in the app.  ";
    expect(await sentBody({ smsBody, toMobileNumber: ` ${MOBILE_NUMBER}\n` })).toEqual({
      smsBody,
      toMobileNumber: MOBILE_NUMBER,
    });
  });

  it.each([
    ["a group", { toGroup: "VIP" }, "toGroup"],
    ["a misspelled mobile number", { mobileNumber: MOBILE_NUMBER }, "mobileNumber"],
    ["a field of sendSms()", { toMobileNumber: MOBILE_NUMBER, fromLabel: "MyShop" }, "fromLabel"],
    ["an unknown field that is undefined", { toGroup: undefined }, "toGroup"],
  ])("rejects %s without calling the API", async (_case, fields, unknown) => {
    const { fetch, requests } = fakeFetch(() => json(200, PREVIEW));
    const request = { smsBody: "Hi", ...fields };
    const error = await clientWith(fetch)
      .previewSms(request)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
    expect(error).toHaveProperty(
      "message",
      `The preview has no '${unknown}' field. It takes smsBody, toMobileNumber.`,
    );
    expect(requests).toHaveLength(0);
  });

  it.each([
    ["no request", null, "request object"],
    ["no smsBody", { toMobileNumber: MOBILE_NUMBER }, "smsBody"],
    ["a blank smsBody", { smsBody: " \n" }, "smsBody"],
    ["an smsBody that is not a string", { smsBody: 42 }, "smsBody"],
    ["a blank toMobileNumber", { smsBody: "Hi", toMobileNumber: " " }, "toMobileNumber"],
    [
      "an array of numbers",
      { smsBody: "Hi", toMobileNumber: [MOBILE_NUMBER, OTHER_MOBILE_NUMBER] },
      "toMobileNumber",
    ],
    [
      "a number that is not a string",
      { smsBody: "Hi", toMobileNumber: 306900000001 },
      "toMobileNumber",
    ],
  ])("rejects %s without calling the API", async (_case, request, field) => {
    const { fetch, requests } = fakeFetch(() => json(200, PREVIEW));
    const error = await clientWith(fetch)
      .previewSms(request as unknown as PreviewSmsRequest)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
    expect(String(error)).toContain(field);
    expect(requests).toHaveLength(0);
  });

  it.each([
    [
      "a text that is too long",
      { smsBody: "a".repeat(1001) },
      "Sms body is too long (maximum is 1000 characters)",
    ],
    [
      "more than one mobile number",
      { smsBody: "Hi", toMobileNumber: `${MOBILE_NUMBER};${OTHER_MOBILE_NUMBER}` },
      "To mobile number must be one mobile number",
    ],
    [
      "a mobile number of a country that is not supported",
      { smsBody: "Hi", toMobileNumber: "+999000000001" },
      "To mobile number has the country code of a country that is not supported",
    ],
  ])("passes on the API's 422 for %s, without retrying", async (_case, request, reason) => {
    const { fetch, requests } = fakeFetch(() =>
      json(422, {
        result: { username: "user1", resultCode: "0", resultDescription: `ERROR: ${reason}` },
        error: reason,
      }),
    );
    const error = await clientWith(fetch)
      .previewSms(request)
      .catch((caught: unknown) => caught);

    expect(requests).toHaveLength(1);
    expect(await requests[0]?.json()).toEqual(request);
    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({
      status: 422,
      error: reason,
      resultCode: "0",
      resultDescription: `ERROR: ${reason}`,
    });
  });

  it.each([
    ["no parts", { ...PREVIEW, parts: undefined }],
    ["credits that are not a number", { ...PREVIEW, credits: "3" }],
    ["a body that is not JSON", "OK"],
  ])("treats a 200 with %s as a failure", async (_case, body) => {
    const { fetch } = fakeFetch(() =>
      typeof body === "string" ? new Response(body, { status: 200 }) : json(200, body),
    );
    const error = await clientWith(fetch)
      .previewSms({ smsBody: "Hi" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200 });
  });
});
