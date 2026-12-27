import { describe, expect, it } from "vitest";
import { RayoSmsApiError, RayoSmsInvalidArgumentError, type SendSmsRequest } from "../src/index.ts";
import { MOBILE_NUMBER, OTHER_MOBILE_NUMBER, clientWith, fakeFetch, json } from "./helpers.ts";

const CALLBACK_ID = "019b17c4-7c52-7d3a-9f5e-2b6a1c8d4e70";

const SENT = {
  result: {
    username: "user1",
    resultCode: "1",
    resultDescription: "SUCCESS",
    clientRequestId: "order-1001",
    smsServerRequestId: "cc479845-0f15-4ae7-b645-6ef6489868c1",
    smsRequestScheduleId: null,
  },
};

const SCHEDULED = {
  result: {
    ...SENT.result,
    smsServerRequestId: null,
    smsRequestScheduleId: "e0b107da-669a-40f5-b4d0-24fc70409307",
  },
};

/** Sends `request` through a fake API and returns the JSON body the client sent. */
async function sentBody(request: SendSmsRequest, answer: unknown = SENT): Promise<unknown> {
  const { fetch, requests } = fakeFetch(() => json(200, answer));
  await clientWith(fetch).sendSms(request);
  return requests[0]?.json();
}

/** Sends `request` and returns what it rejected with, checking nothing reached the API. */
async function rejection(request: unknown): Promise<unknown> {
  const { fetch, requests } = fakeFetch(() => json(200, SENT));
  const error = await clientWith(fetch)
    .sendSms(request as SendSmsRequest)
    .catch((caught: unknown) => caught);
  expect(requests).toHaveLength(0);
  return error;
}

describe("sendSms", () => {
  it("sends the SMS and returns the API's result", async () => {
    const { fetch, requests } = fakeFetch(() => json(200, SENT));
    const result = await clientWith(fetch).sendSms({
      fromLabel: "MyShop",
      toMobileNumber: MOBILE_NUMBER,
      smsBody: "Your order has shipped.",
      clientRequestId: "order-1001",
      callbackWhenProcessedFlag: true,
      callbackId: CALLBACK_ID,
      simulateSendFlag: true,
    });

    expect(result).toEqual(SENT.result);
    expect(await requests[0]?.json()).toEqual({
      fromLabel: "MyShop",
      toMobileNumber: MOBILE_NUMBER,
      smsBody: "Your order has shipped.",
      clientRequestId: "order-1001",
      callbackWhenProcessedFlag: true,
      callbackId: CALLBACK_ID,
      simulateSendFlag: true,
    });
  });

  it("leaves out the fields it was not given", async () => {
    expect(
      await sentBody({
        fromLabel: " MyShop ",
        toMobileNumber: MOBILE_NUMBER,
        smsBody: "Hi",
        clientRequestId: undefined,
        callbackId: undefined,
        simulateSendFlag: undefined,
      }),
    ).toEqual({ fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody: "Hi" });
  });

  it("keeps the message text exactly as given", async () => {
    const smsBody = "  Καλημέρα!\nYour code is in the app.  ";
    expect(
      await sentBody({ fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody }),
    ).toMatchObject({ smsBody });
  });

  it("joins arrays of numbers and groups with semicolons, skipping blanks", async () => {
    expect(
      await sentBody({
        fromLabel: "MyShop",
        toMobileNumber: [` ${MOBILE_NUMBER} `, "", OTHER_MOBILE_NUMBER],
        toGroup: ["VIP", " Newsletter "],
        smsBody: "Hi",
      }),
    ).toMatchObject({
      toMobileNumber: `${MOBILE_NUMBER};${OTHER_MOBILE_NUMBER}`,
      toGroup: "VIP;Newsletter",
    });
  });

  it("leaves it to the API to check the numbers, so that a wrong one doesn't stop the rest", async () => {
    expect(
      await sentBody({
        fromLabel: "MyShop",
        toMobileNumber: ["+999000000001", MOBILE_NUMBER, "30690"],
        smsBody: "Hi",
      }),
    ).toMatchObject({ toMobileNumber: `+999000000001;${MOBILE_NUMBER};30690` });
  });

  it("passes a string of numbers on as given, whatever separates them", async () => {
    const toMobileNumber = `${MOBILE_NUMBER} ${OTHER_MOBILE_NUMBER}\n306900000003`;
    expect(await sentBody({ fromLabel: "MyShop", toMobileNumber, smsBody: "Hi" })).toMatchObject({
      toMobileNumber,
    });
  });

  it("sends the chosen callback of a scheduled SMS, without the spaces around its id", async () => {
    expect(
      await sentBody(
        {
          fromLabel: "MyShop",
          toMobileNumber: MOBILE_NUMBER,
          smsBody: "Reminder",
          callbackWhenProcessedFlag: true,
          callbackId: ` ${CALLBACK_ID}\n`,
          schedule: { type: "one_off", startsAt: "2026-12-31T09:30:00+02:00" },
        },
        SCHEDULED,
      ),
    ).toMatchObject({
      callbackWhenProcessedFlag: true,
      callbackId: CALLBACK_ID,
      schedule: { type: "one_off", startsAt: "2026-12-31T09:30:00+02:00" },
    });
  });

  it("passes on the API's 422 for a callbackId that is not one of the account's", async () => {
    const body = {
      result: {
        ...SENT.result,
        resultCode: "0",
        resultDescription: "ERROR: callbackId is not the id of one of your callbacks",
        smsServerRequestId: null,
      },
      error: "Callback is not found",
    };
    const { fetch, requests } = fakeFetch(() => json(422, body));
    const error = await clientWith(fetch)
      .sendSms({
        fromLabel: "MyShop",
        toMobileNumber: MOBILE_NUMBER,
        smsBody: "Hi",
        callbackWhenProcessedFlag: true,
        callbackId: CALLBACK_ID,
      })
      .catch((caught: unknown) => caught);

    expect(requests).toHaveLength(1);
    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({
      status: 422,
      error: "Callback is not found",
      resultCode: "0",
      resultDescription: "ERROR: callbackId is not the id of one of your callbacks",
    });
  });

  it.each([
    [
      "a schedule to an unknown group",
      { toGroup: "VIP;Unknown" },
      "Cannot create the SMS Request Schedule",
      "ERROR: To group is not Group of User",
    ],
    [
      "a schedule from a sender id that is not active",
      { toMobileNumber: MOBILE_NUMBER },
      "Cannot create the SMS Request Schedule",
      "ERROR: From label is not active",
    ],
    [
      "a schedule with a text that is too long",
      { toMobileNumber: MOBILE_NUMBER, smsBody: "a".repeat(1001) },
      "Cannot create the SMS Request Schedule",
      "ERROR: Sms body is too long (maximum is 1000 characters)",
    ],
    [
      "recipients that are only separators",
      { toMobileNumber: ";", toGroup: ";" },
      "Recipients are missing",
      "ERROR: at least one of toMobileNumber and toGroup must have a recipient",
    ],
    [
      "mobile numbers that it can't send to",
      { toMobileNumber: "+999000000001;30690" },
      "Recipients are invalid",
      "ERROR: toMobileNumber has no mobile number that we can send to: +999000000001 (The country of the mobile number is not supported), 30690 (It is not a valid mobile number)",
    ],
  ])("passes on the API's 422 for %s", async (_case, fields, reason, resultDescription) => {
    const { fetch, requests } = fakeFetch(() =>
      json(422, {
        result: {
          ...SENT.result,
          resultCode: "0",
          resultDescription,
          smsServerRequestId: null,
        },
        error: reason,
      }),
    );
    const error = await clientWith(fetch)
      .sendSms({
        fromLabel: "MyShop",
        smsBody: "Reminder",
        schedule: { type: "one_off", startsAt: "2026-12-31T09:30:00+02:00" },
        ...fields,
      })
      .catch((caught: unknown) => caught);

    expect(requests).toHaveLength(1);
    expect(await requests[0]?.json()).toMatchObject(fields);
    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 422, error: reason, resultCode: "0", resultDescription });
  });

  it("sends to a group alone", async () => {
    expect(await sentBody({ fromLabel: "MyShop", toGroup: "VIP", smsBody: "Hi" })).toEqual({
      fromLabel: "MyShop",
      toGroup: "VIP",
      smsBody: "Hi",
    });
  });

  describe("schedules", () => {
    it("sends a one-off schedule given as a Date in UTC", async () => {
      const result = await (async () => {
        const { fetch, requests } = fakeFetch(() => json(200, SCHEDULED));
        const answer = await clientWith(fetch).sendSms({
          fromLabel: "MyShop",
          toMobileNumber: MOBILE_NUMBER,
          smsBody: "Reminder",
          schedule: { type: "one_off", startsAt: new Date("2026-12-31T07:30:00Z") },
        });
        return { answer, body: await requests[0]?.json() };
      })();

      expect(result.body).toMatchObject({
        schedule: { type: "one_off", startsAt: "2026-12-31T07:30:00.000Z" },
      });
      expect(result.answer.smsRequestScheduleId).toBe("e0b107da-669a-40f5-b4d0-24fc70409307");
      expect(result.answer.smsServerRequestId).toBeNull();
    });

    it("sends a recurring schedule with its offsets as given", async () => {
      expect(
        await sentBody(
          {
            fromLabel: "MyShop",
            toMobileNumber: MOBILE_NUMBER,
            smsBody: "Weekly offer",
            schedule: {
              type: "recurring",
              expression: " cron(0 9 ? * MON *) ",
              timezone: "Europe/Athens",
              startsAt: "2026-12-07T09:00:00+02:00",
              endsAt: "2027-03-01T09:00:00.5+02:00",
            },
          },
          SCHEDULED,
        ),
      ).toMatchObject({
        schedule: {
          type: "recurring",
          expression: "cron(0 9 ? * MON *)",
          timezone: "Europe/Athens",
          startsAt: "2026-12-07T09:00:00+02:00",
          endsAt: "2027-03-01T09:00:00.5+02:00",
        },
      });
    });

    it.each([
      ["no offset", "2026-12-31T09:30:00"],
      ["a date only", "2026-12-31"],
      ["a day that does not exist", "2026-02-30T09:30:00Z"],
      ["an hour out of range", "2026-12-31T24:00:00Z"],
      ["a space instead of T", "2026-12-31 09:30:00Z"],
    ])("rejects a startsAt with %s", async (_case, startsAt) => {
      const error = await rejection({
        fromLabel: "MyShop",
        toMobileNumber: MOBILE_NUMBER,
        smsBody: "Hi",
        schedule: { type: "one_off", startsAt },
      });
      expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
      expect(String(error)).toContain("schedule.startsAt");
    });

    it.each([
      ["an invalid Date", { type: "one_off", startsAt: new Date("nonsense") }, "schedule.startsAt"],
      ["an unknown type", { type: "weekly", startsAt: "2026-12-31T09:30:00Z" }, "schedule.type"],
      [
        "an expression that is neither cron nor rate",
        {
          type: "recurring",
          expression: "0 9 * * 1",
          timezone: "UTC",
          startsAt: "2026-12-31T09:30:00Z",
        },
        "schedule.expression",
      ],
      [
        "no time zone",
        {
          type: "recurring",
          expression: "rate(1 day)",
          timezone: " ",
          startsAt: "2026-12-31T09:30:00Z",
        },
        "schedule.timezone",
      ],
      [
        "an end before its start",
        {
          type: "recurring",
          expression: "rate(1 day)",
          timezone: "UTC",
          startsAt: "2026-12-31T09:30:00+02:00",
          endsAt: "2026-12-31T07:30:00Z",
        },
        "schedule.endsAt",
      ],
      ["null", null, "schedule"],
    ])("rejects a schedule with %s", async (_case, schedule, field) => {
      const error = await rejection({
        fromLabel: "MyShop",
        toMobileNumber: MOBILE_NUMBER,
        smsBody: "Hi",
        schedule,
      });
      expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
      expect(String(error)).toContain(field);
    });
  });

  describe("checks before sending", () => {
    it.each([
      ["no fromLabel", { toMobileNumber: MOBILE_NUMBER, smsBody: "Hi" }, "fromLabel"],
      [
        "a blank fromLabel",
        { fromLabel: " ", toMobileNumber: MOBILE_NUMBER, smsBody: "Hi" },
        "fromLabel",
      ],
      [
        "a blank smsBody",
        { fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody: " \n" },
        "smsBody",
      ],
      ["no recipient", { fromLabel: "MyShop", smsBody: "Hi" }, "toMobileNumber"],
      [
        "only blank recipients",
        { fromLabel: "MyShop", toMobileNumber: [" "], toGroup: "", smsBody: "Hi" },
        "toMobileNumber",
      ],
      [
        "a number that is not a string",
        { fromLabel: "MyShop", toMobileNumber: 306900000001, smsBody: "Hi" },
        "toMobileNumber",
      ],
      [
        "a flag that is not a boolean",
        {
          fromLabel: "MyShop",
          toMobileNumber: MOBILE_NUMBER,
          smsBody: "Hi",
          simulateSendFlag: "yes",
        },
        "simulateSendFlag",
      ],
      [
        "a blank clientRequestId",
        { fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody: "Hi", clientRequestId: "" },
        "clientRequestId",
      ],
    ])("rejects %s", async (_case, request, field) => {
      const error = await rejection(request);
      expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
      expect(String(error)).toContain(field);
    });

    it.each([
      ["", "The 'callbackId' field cannot be empty. Leave it out to use the default callback."],
      [" \n", "The 'callbackId' field cannot be empty. Leave it out to use the default callback."],
      [42, "The 'callbackId' field must be a string."],
      [null, "The 'callbackId' field must be a string."],
    ])("rejects the callbackId %j and says why", async (callbackId, message) => {
      const error = await rejection({
        fromLabel: "MyShop",
        toMobileNumber: MOBILE_NUMBER,
        smsBody: "Hi",
        callbackId,
      });
      expect(error).toBeInstanceOf(RayoSmsInvalidArgumentError);
      expect(error).toHaveProperty("message", message);
    });

    it("rejects a missing request", async () => {
      expect(await rejection(null)).toBeInstanceOf(RayoSmsInvalidArgumentError);
    });

    it("never puts the message text or the numbers in its errors", async () => {
      const error = await rejection({
        fromLabel: "",
        toMobileNumber: MOBILE_NUMBER,
        smsBody: "secret code 123456",
      });
      expect(String(error)).not.toContain(MOBILE_NUMBER);
      expect(String(error)).not.toContain("123456");
    });
  });

  it("treats a 200 whose resultCode is not 1 as a failure", async () => {
    const body = { result: { ...SENT.result, resultCode: "0", resultDescription: "ERROR: busy" } };
    const { fetch } = fakeFetch(() => json(200, body));
    const error = await clientWith(fetch)
      .sendSms({ fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody: "Hi" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200, resultCode: "0", resultDescription: "ERROR: busy" });
  });

  it("treats a 200 without a result as a failure", async () => {
    const { fetch } = fakeFetch(() => new Response("OK", { status: 200 }));
    const error = await clientWith(fetch)
      .sendSms({ fromLabel: "MyShop", toMobileNumber: MOBILE_NUMBER, smsBody: "Hi" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RayoSmsApiError);
    expect(error).toMatchObject({ status: 200, body: "OK" });
  });
});
