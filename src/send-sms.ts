import { RayoSmsApiError, RayoSmsInvalidArgumentError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import { isRecord } from "./is-record.ts";
import { toRfc3339 } from "./rfc3339.ts";

type ApiSendSmsRequest = components["schemas"]["SendSmsRequest"];
type ApiSchedule = NonNullable<ApiSendSmsRequest["schedule"]>;

/** Sends the SMS once, at `startsAt`. */
export interface OneOffSchedule {
  type: "one_off";
  /**
   * When to send: at least five minutes from now. A `Date`, or an RFC 3339 string with an offset,
   * such as `2026-12-31T09:30:00+02:00`.
   */
  startsAt: Date | string;
}

/** Sends the SMS repeatedly, as `expression` says, from `startsAt` until `endsAt` (if given). */
export interface RecurringSchedule {
  type: "recurring";
  /**
   * A calendar expression, `cron(minutes hours day-of-month month day-of-week year)`, or a fixed
   * interval, `rate(value unit)`: for example `cron(0 9 ? * MON *)` or `rate(1 day)`.
   */
  expression: string;
  /** The IANA time zone the expression is read in, such as `Europe/Athens`. */
  timezone: string;
  /** When the schedule starts: a `Date`, or an RFC 3339 string with an offset. */
  startsAt: Date | string;
  /** When the schedule ends, after `startsAt`: a `Date`, or an RFC 3339 string with an offset. */
  endsAt?: Date | string | undefined;
}

/** When to send the SMS, instead of now. */
export type SmsSchedule = OneOffSchedule | RecurringSchedule;

/**
 * What {@link RayoSmsClient.sendSms} sends. Give `toMobileNumber`, `toGroup`, or both. The API
 * checks a scheduled SMS as it checks one sent now: when it rejects a field with a `422`, nothing is
 * sent or scheduled.
 */
export interface SendSmsRequest {
  /**
   * The sender: the `label` of one of the sender ids registered in your account, active and
   * confirmed. `listSenderIds({ usable: true })` returns the ones you can use.
   */
  fromLabel: string;
  /** The message text: not blank, and at most 1000 characters. */
  smsBody: string;
  /**
   * The recipients' mobile numbers in international format without `+` or `00`, such as
   * `306900000001`: one number, several separated by `;` or `,`, or an array. The API also takes
   * new lines and spaces as separators, but spaces only when the numbers have no spaces in them.
   *
   * The API can't send to a number that is too short or too long, or that starts with `+` or `00`
   * without the country code of a supported country after it. It sends to the others, and records an
   * SMS with the status `failure` for each such number. Without a `toGroup`, it rejects the request
   * with a `422` when there is no number that it can send to.
   */
  toMobileNumber?: string | readonly string[] | undefined;
  /**
   * The name of one of your contact groups, several separated by `;`, or an array of names. The API
   * rejects the whole request with a `422` when any of them is not one of your groups.
   */
  toGroup?: string | readonly string[] | undefined;
  /**
   * Your own reference for the message, such as an order id. The API returns it in the response,
   * in delivery status callbacks and in status checks, so you can match them to your records.
   */
  clientRequestId?: string | undefined;
  /**
   * `true` to receive delivery status callbacks, at the callback that `callbackId` chooses or else
   * at your account's default one. The callback must be enabled in your account.
   */
  callbackWhenProcessedFlag?: boolean | undefined;
  /**
   * The id of the callback that receives this request's delivery status callbacks, from
   * **Advanced → Settings → Callbacks** in the web application. Leave it out to use your account's
   * default callback. With a `schedule`, it applies to every SMS the schedule sends.
   *
   * It has an effect only when `callbackWhenProcessedFlag` is `true`. The API rejects an id that is
   * not one of your callbacks with a `422`, and sends nothing. When the callback is disabled, the
   * SMS is sent without callbacks: they don't go to the default callback instead.
   */
  callbackId?: string | undefined;
  /** `true` to go through every step except delivery: nothing is sent and no credits are used. */
  simulateSendFlag?: boolean | undefined;
  /** Send later, once or repeatedly, instead of now. */
  schedule?: SmsSchedule | undefined;
}

/** What the API returns for an accepted SMS. */
export type SendSmsResult = components["schemas"]["SendSmsSuccessResponse"]["result"];

/** Checks the request and returns the body to send, as the API's OpenAPI spec defines it. */
export function toSendSmsBody(request: SendSmsRequest): ApiSendSmsRequest {
  const input: unknown = request;
  if (typeof input !== "object" || input === null) {
    throw new RayoSmsInvalidArgumentError("sendSms() needs a request object.");
  }
  const fromLabel = requiredText(request.fromLabel, "fromLabel").trim();
  const smsBody = requiredText(request.smsBody, "smsBody");
  if (smsBody.trim() === "") {
    throw new RayoSmsInvalidArgumentError("The 'smsBody' field is required.");
  }
  const toMobileNumber = joinList(request.toMobileNumber, "toMobileNumber");
  const toGroup = joinList(request.toGroup, "toGroup");
  if (toMobileNumber === undefined && toGroup === undefined) {
    throw new RayoSmsInvalidArgumentError("Give 'toMobileNumber', 'toGroup', or both.");
  }

  const body: ApiSendSmsRequest = { fromLabel, smsBody };
  if (toMobileNumber !== undefined) body.toMobileNumber = toMobileNumber;
  if (toGroup !== undefined) body.toGroup = toGroup;
  if (request.clientRequestId !== undefined) {
    body.clientRequestId = requiredText(request.clientRequestId, "clientRequestId");
  }
  if (request.callbackWhenProcessedFlag !== undefined) {
    body.callbackWhenProcessedFlag = flag(
      request.callbackWhenProcessedFlag,
      "callbackWhenProcessedFlag",
    );
  }
  if (request.callbackId !== undefined) {
    body.callbackId = toCallbackId(request.callbackId);
  }
  if (request.simulateSendFlag !== undefined) {
    body.simulateSendFlag = flag(request.simulateSendFlag, "simulateSendFlag");
  }
  if (request.schedule !== undefined) body.schedule = toApiSchedule(request.schedule);
  return body;
}

/** Returns the `result` of a send response, or throws if the API did not accept the SMS. */
export function toSendSmsResult(status: number, data: unknown): SendSmsResult {
  const result = isRecord(data) && isRecord(data.result) ? data.result : undefined;
  if (result?.resultCode === "1") return result as SendSmsResult;

  const resultDescription =
    typeof result?.resultDescription === "string" ? result.resultDescription : undefined;
  throw new RayoSmsApiError(
    `The API did not accept the SMS (HTTP ${String(status)})${resultDescription ? `: ${resultDescription}` : "."}`,
    {
      status,
      resultCode: typeof result?.resultCode === "string" ? result.resultCode : undefined,
      resultDescription,
      body: data,
    },
  );
}

function toApiSchedule(schedule: SmsSchedule): ApiSchedule {
  const input: unknown = schedule;
  if (typeof input !== "object" || input === null) {
    throw new RayoSmsInvalidArgumentError("The 'schedule' field must be an object.");
  }
  if (schedule.type === "one_off") {
    return { type: "one_off", startsAt: toRfc3339(schedule.startsAt, "schedule.startsAt") };
  }
  if ((schedule as { type: unknown }).type !== "recurring") {
    throw new RayoSmsInvalidArgumentError(
      "The 'schedule.type' field must be 'one_off' or 'recurring'.",
    );
  }

  const expression = requiredText(schedule.expression, "schedule.expression").trim();
  if (!/^(cron|rate)\(.+\)$/.test(expression)) {
    throw new RayoSmsInvalidArgumentError(
      "The 'schedule.expression' field must be a cron(...) or rate(...) expression.",
    );
  }
  const timezone = requiredText(schedule.timezone, "schedule.timezone").trim();
  const startsAt = toRfc3339(schedule.startsAt, "schedule.startsAt");
  const recurring: ApiSchedule = { type: "recurring", expression, timezone, startsAt };
  if (schedule.endsAt !== undefined) {
    const endsAt = toRfc3339(schedule.endsAt, "schedule.endsAt");
    if (Date.parse(endsAt) <= Date.parse(startsAt)) {
      throw new RayoSmsInvalidArgumentError(
        "The 'schedule.endsAt' field must be after 'schedule.startsAt'.",
      );
    }
    recurring.endsAt = endsAt;
  }
  return recurring;
}

/**
 * Trims a callback id and rejects a blank one: the API would read it as the default callback, which
 * may belong to another system.
 */
function toCallbackId(value: unknown): string {
  if (typeof value !== "string") {
    throw new RayoSmsInvalidArgumentError("The 'callbackId' field must be a string.");
  }
  const id = value.trim();
  if (id === "") {
    throw new RayoSmsInvalidArgumentError(
      "The 'callbackId' field cannot be empty. Leave it out to use the default callback.",
    );
  }
  return id;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new RayoSmsInvalidArgumentError(`The '${field}' field is required.`);
  }
  return value;
}

function flag(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new RayoSmsInvalidArgumentError(`The '${field}' field must be true or false.`);
  }
  return value;
}

/** Joins an array with `;`, trims a string, and returns undefined when nothing is left. */
function joinList(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value.trim() === "" ? undefined : value.trim();
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    const items = value.map((item) => item.trim()).filter((item) => item !== "");
    return items.length === 0 ? undefined : items.join(";");
  }
  throw new RayoSmsInvalidArgumentError(
    `The '${field}' field must be a string or an array of strings.`,
  );
}
