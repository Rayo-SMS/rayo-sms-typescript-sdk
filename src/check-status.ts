import { RayoSmsApiError, RayoSmsInvalidArgumentError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import { isRecord } from "./is-record.ts";

/**
 * Where an outgoing SMS stands:
 *
 * - `new`, `temp_locked`: accepted, not yet sent.
 * - `error`: a temporary error; the SMS will be tried again.
 * - `sent`: sent out, waiting for the delivery report.
 * - `delivered`: delivered to the handset.
 * - `not_delivered`: sent out, but not delivered.
 * - `unknown_delivery`: sent out, but whether it was delivered is unknown.
 * - `failure`: every attempt to send it failed, or none was made, because the mobile number is not
 *   valid or its country is not supported.
 * - `processing_error`: it could not be processed and was not sent.
 */
export type DeliveryStatus = components["schemas"]["DeliveryStatus"];

/** Whether each status is final, i.e. will not change any more. */
const FINAL = {
  new: false,
  temp_locked: false,
  error: false,
  sent: false,
  delivered: true,
  not_delivered: true,
  unknown_delivery: true,
  failure: true,
  processing_error: true,
} as const satisfies Record<DeliveryStatus, boolean>;

/** Every delivery status the API reports. */
export const DELIVERY_STATUSES: readonly DeliveryStatus[] = Object.freeze(
  Object.keys(FINAL) as DeliveryStatus[],
);

/** The delivery statuses that will not change any more. */
export const FINAL_DELIVERY_STATUSES: readonly DeliveryStatus[] = Object.freeze(
  DELIVERY_STATUSES.filter((status) => FINAL[status]),
);

/** Whether a delivery status is final, i.e. the SMS's status will not change any more. */
export function isFinalDeliveryStatus(status: string): boolean {
  return (FINAL_DELIVERY_STATUSES as readonly string[]).includes(status);
}

/**
 * The status of one outgoing SMS: one per recipient of each request found. `clientRequestId` is
 * `null` when the request was sent without one. For a number that the API can't send to,
 * `mobileNumber` is the one you gave, without spaces and punctuation: it can start with `+` or `00`.
 */
export type SmsDeliveryStatus = components["schemas"]["SmsDeliveryStatus"];

/**
 * Which requests {@link RayoSmsClient.checkStatus} looks up: give exactly one of the two ids. The API
 * would accept both and ignore `smsServerRequestId`; the SDK rejects both, so it is clear which id is
 * used.
 */
export type CheckStatusQuery =
  | {
      /** The `smsServerRequestId` that `sendSms()` returned. */
      smsServerRequestId: string;
      clientRequestId?: undefined;
    }
  | {
      /**
       * The `clientRequestId` you sent the SMS with, exactly (it is sent as it is, untrimmed). It
       * need not be unique: every request sent with it is found, each with its own
       * `smsServerRequestId`.
       */
      clientRequestId: string;
      smsServerRequestId?: undefined;
    };

/** Checks the query and returns its query string parameters. */
export function toCheckStatusParameters(query: CheckStatusQuery): Record<string, string> {
  const input: unknown = query;
  if (typeof input !== "object" || input === null) {
    throw new RayoSmsInvalidArgumentError("checkStatus() needs a query object.");
  }
  const { smsServerRequestId, clientRequestId } = input as Record<string, unknown>;
  const given = [
    ["smsServerRequestId", smsServerRequestId],
    ["clientRequestId", clientRequestId],
  ].filter(([, value]) => value !== undefined && value !== null);
  if (given.length !== 1) {
    throw new RayoSmsInvalidArgumentError(
      "Give exactly one of 'smsServerRequestId' and 'clientRequestId'.",
    );
  }
  const [name, value] = given[0] as [string, unknown];
  if (typeof value !== "string" || value.trim() === "") {
    throw new RayoSmsInvalidArgumentError(`The '${name}' field must be a non-empty string.`);
  }
  return { [name]: value };
}

/** Returns the statuses in a check_status response, or throws if the body is not a list. */
export function toDeliveryStatuses(status: number, data: unknown): SmsDeliveryStatus[] {
  if (Array.isArray(data) && data.every(isRecord)) return data as unknown as SmsDeliveryStatus[];
  throw new RayoSmsApiError(
    `The API answered HTTP ${String(status)} with a body that is not a list of statuses.`,
    { status, body: data },
  );
}
