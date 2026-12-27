import { DELIVERY_STATUSES, type DeliveryStatus } from "./check-status.ts";
import { RayoSmsInvalidArgumentError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import {
  checkPage,
  LIST_QUERY_FIELDS,
  type ListQuery,
  rejectUnknownFields,
  toListParameters,
  toNonEmptyString,
} from "./pagination.ts";

/**
 * One SMS your account sent, with its delivery status. `id` is the same as the
 * `internalSmsOutDeliveryId` of `checkStatus()` and of the delivery status callback.
 * `smsRequestScheduleId` is `null` for an SMS not sent by a schedule, and `smsServerRequestId` is
 * `null` only for some SMS sent before June 2016. `message` and `masked` are there only when the
 * query set `returnMessageContent`.
 *
 * A number that the API can't send to is listed too, as a `failure` that costs no credits: its
 * `mobileNumber` is the one you gave, without spaces and punctuation, and `errorDescription` has the
 * reason.
 */
export type Message = components["schemas"]["Message"];

/** One page of messages, with the `pagination.nextCursor` of the next page. */
export type MessagesPage = components["schemas"]["MessagesResponse"];

/** The most messages a page can hold. */
export const MAX_MESSAGES_PAGE_LIMIT = 100;

/** The most `smsServerRequestId`s a messages query can give. */
const MAX_SMS_SERVER_REQUEST_IDS = 100;

/** Which messages to list, and how. Every field is optional. */
export interface ListMessagesQuery extends ListQuery {
  /** The most messages in a page, from 1 to 100. Defaults to 25. */
  limit?: number | undefined;
  /** Only messages in this delivery status, or in one of these. */
  status?: DeliveryStatus | readonly DeliveryStatus[] | undefined;
  /** Only messages sent to a mobile number that ends with these digits, optionally after a `+`. */
  mobileNumber?: string | undefined;
  /**
   * Only messages whose `clientRequestId` is exactly this value: case-sensitive, and sent as it is,
   * untrimmed.
   */
  clientRequestId?: string | undefined;
  /** Only messages of this request, or of these requests (up to 100). */
  smsServerRequestId?: string | readonly string[] | undefined;
  /** Only messages sent by this schedule. */
  smsRequestScheduleId?: string | undefined;
  /** Also return each message's text, in `message`, and whether it has been masked, in `masked`. */
  returnMessageContent?: boolean | undefined;
}

const MESSAGES_QUERY_FIELDS: readonly string[] = [
  ...LIST_QUERY_FIELDS,
  "limit",
  "status",
  "mobileNumber",
  "clientRequestId",
  "smsServerRequestId",
  "smsRequestScheduleId",
  "returnMessageContent",
];

/** Checks a messages query and returns its query string parameters. */
export function toListMessagesParameters(query: Record<string, unknown>): Record<string, string> {
  rejectUnknownFields(query, MESSAGES_QUERY_FIELDS);
  const parameters = toListParameters(query);
  const {
    limit,
    status,
    mobileNumber,
    clientRequestId,
    smsServerRequestId,
    smsRequestScheduleId,
    returnMessageContent,
  } = query;

  if (limit !== undefined) {
    if (
      typeof limit !== "number" ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > MAX_MESSAGES_PAGE_LIMIT
    ) {
      throw new RayoSmsInvalidArgumentError(
        `The 'limit' field must be a whole number from 1 to ${String(MAX_MESSAGES_PAGE_LIMIT)}.`,
      );
    }
    parameters.limit = String(limit);
  }
  if (status !== undefined) parameters.status = toStatuses(status).join(",");
  if (mobileNumber !== undefined) {
    if (typeof mobileNumber !== "string" || !/^\+?[0-9]{1,50}$/.test(mobileNumber)) {
      throw new RayoSmsInvalidArgumentError(
        "The 'mobileNumber' field must be digits, optionally after a '+'.",
      );
    }
    parameters.mobileNumber = mobileNumber;
  }
  if (clientRequestId !== undefined) {
    parameters.clientRequestId = toNonEmptyString(clientRequestId, "clientRequestId");
  }
  if (smsServerRequestId !== undefined) {
    parameters.smsServerRequestId = toRequestIds(smsServerRequestId).join(",");
  }
  if (smsRequestScheduleId !== undefined) {
    parameters.smsRequestScheduleId = toId(smsRequestScheduleId, "smsRequestScheduleId");
  }
  if (returnMessageContent !== undefined) {
    if (typeof returnMessageContent !== "boolean") {
      throw new RayoSmsInvalidArgumentError("The 'returnMessageContent' field must be a boolean.");
    }
    parameters.returnMessageContent = String(returnMessageContent);
  }
  return parameters;
}

function toStatuses(value: unknown): string[] {
  const statuses: unknown[] = Array.isArray(value) ? value : [value];
  const known: readonly string[] = DELIVERY_STATUSES;
  if (statuses.length === 0 || !statuses.every((status) => known.includes(status as string))) {
    throw new RayoSmsInvalidArgumentError(
      `The 'status' field must be one or more of ${DELIVERY_STATUSES.join(", ")}.`,
    );
  }
  return statuses as string[];
}

function toRequestIds(value: unknown): string[] {
  const ids: unknown[] = Array.isArray(value) ? value : [value];
  if (ids.length === 0 || ids.length > MAX_SMS_SERVER_REQUEST_IDS) {
    throw new RayoSmsInvalidArgumentError(
      `The 'smsServerRequestId' field must have from 1 to ${String(MAX_SMS_SERVER_REQUEST_IDS)} ids.`,
    );
  }
  return ids.map((id) => toId(id, "smsServerRequestId"));
}

/** An id is sent as it is, so it must not be blank or hold the comma that separates a list. */
function toId(value: unknown, field: string): string {
  const id = toNonEmptyString(value, field);
  if (id.includes(",")) {
    throw new RayoSmsInvalidArgumentError(`The '${field}' field must not contain a comma.`);
  }
  return id;
}

/** Returns the page in a messages response, or throws if it is not one. */
export function toMessagesPage(status: number, data: unknown): MessagesPage {
  checkPage(status, data, "messages");
  return data as MessagesPage;
}
