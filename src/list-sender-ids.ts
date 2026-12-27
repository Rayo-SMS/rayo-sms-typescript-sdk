import { RayoSmsInvalidArgumentError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import {
  checkPage,
  type ListQuery,
  rejectUnknownFields,
  toLimit,
  toListParameters,
} from "./pagination.ts";

/**
 * One sender id registered in your account. Its `label`, not its `id`, is what you give `sendSms()`
 * as `fromLabel`, and what the recipients see as the sender. You can send an SMS from it only when it
 * is `usable`: `active`, and with a `confirmationState` of `confirmed`.
 *
 * The `senderId` of a listed message and of a delivery status callback is a label too, as it was given
 * in `fromLabel`: compare it with the `label`, not with the `id`, and ignore the letter case, as the
 * API does.
 */
export type SenderId = components["schemas"]["SenderId"];

/** One page of sender ids, with the `pagination.nextCursor` of the next page. */
export type SenderIdsPage = components["schemas"]["SenderIdsResponse"];

/** The most sender ids a page can hold. */
export const MAX_SENDER_IDS_PAGE_LIMIT = 100;

/**
 * Which sender ids to list, and how. Every field is optional. `sort` orders them by when they were
 * created. There is no `dateFrom` or `dateTo`.
 */
export interface ListSenderIdsQuery extends Pick<ListQuery, "sort" | "cursor"> {
  /** The most sender ids in a page, from 1 to 100. Defaults to 25. */
  limit?: number | undefined;
  /**
   * `true` lists only the sender ids that you can send an SMS from, which are active and confirmed.
   * `false` lists only the others. Leave it out for all of them.
   */
  usable?: boolean | undefined;
}

const SENDER_IDS_QUERY_FIELDS: readonly string[] = ["sort", "cursor", "limit", "usable"];

/** Checks a sender ids query and returns its query string parameters. */
export function toListSenderIdsParameters(query: Record<string, unknown>): Record<string, string> {
  rejectUnknownFields(query, SENDER_IDS_QUERY_FIELDS);
  const parameters = toListParameters(query);
  const { limit, usable } = query;

  if (limit !== undefined) parameters.limit = toLimit(limit, MAX_SENDER_IDS_PAGE_LIMIT);
  if (usable !== undefined) {
    if (typeof usable !== "boolean") {
      throw new RayoSmsInvalidArgumentError("The 'usable' field must be a boolean.");
    }
    parameters.usable = String(usable);
  }
  return parameters;
}

/** Returns the page in a sender ids response, or throws if it is not one. */
export function toSenderIdsPage(status: number, data: unknown): SenderIdsPage {
  checkPage(status, data, "senderIds");
  return data as SenderIdsPage;
}
