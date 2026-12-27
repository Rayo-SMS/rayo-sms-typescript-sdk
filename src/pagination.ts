import { RayoSmsApiError, RayoSmsInvalidArgumentError } from "./errors.ts";
import { isRecord } from "./is-record.ts";
import { toRfc3339 } from "./rfc3339.ts";

/** The order of a list: `asc` gives the oldest first (the default), `desc` the newest. */
export type SortOrder = "asc" | "desc";

/**
 * The query parameters that the lists share. Sender ids take only `sort` and `cursor` of them, because
 * they are not filtered by date.
 */
export interface ListQuery {
  /** `asc` returns the oldest first (the default), `desc` the newest. */
  sort?: SortOrder | undefined;
  /**
   * Only what dates from this moment on (messages by when they were created, credit orders by when
   * they were sold): a `Date`, or an RFC 3339 string with an offset.
   */
  dateFrom?: Date | string | undefined;
  /**
   * Only what dates from before this moment (`dateTo` itself is excluded), as for `dateFrom`: a
   * `Date`, or an RFC 3339 string with an offset. It must be later than `dateFrom`.
   */
  dateTo?: Date | string | undefined;
  /**
   * The `pagination.nextCursor` of the previous page, to get the next one. Send it with the same
   * `sort` and filters as the previous page.
   */
  cursor?: string | undefined;
}

/** Checks a list query's own type and returns it as a record, `{}` when it is missing. */
export function toQueryRecord(query: unknown, method: string): Record<string, unknown> {
  if (query === undefined || query === null) return {};
  if (!isRecord(query)) {
    throw new RayoSmsInvalidArgumentError(`${method}() takes a query object.`);
  }
  return query;
}

/** The fields of {@link ListQuery}. */
export const LIST_QUERY_FIELDS: readonly string[] = ["sort", "dateFrom", "dateTo", "cursor"];

/**
 * Throws for a field the endpoint does not take, even an `undefined` one, so that a misspelled field
 * cannot be silently ignored: a list would then have everything in it, and a preview the price of
 * another country. `subject` is what the error says has no such field.
 */
export function rejectUnknownFields(
  query: Record<string, unknown>,
  fields: readonly string[],
  subject = "query",
): void {
  const unknown = Object.keys(query).find((field) => !fields.includes(field));
  if (unknown !== undefined) {
    throw new RayoSmsInvalidArgumentError(
      `The ${subject} has no '${unknown}' field. It takes ${fields.join(", ")}.`,
    );
  }
}

/** Checks `sort`, `dateFrom`, `dateTo` and `cursor` and returns their query string parameters. */
export function toListParameters(query: Record<string, unknown>): Record<string, string> {
  const parameters: Record<string, string> = {};
  const { sort, dateFrom, dateTo, cursor } = query;

  if (sort !== undefined) {
    if (sort !== "asc" && sort !== "desc") {
      throw new RayoSmsInvalidArgumentError("The 'sort' field must be 'asc' or 'desc'.");
    }
    parameters.sort = sort;
  }
  if (dateFrom !== undefined) parameters.dateFrom = toDate(dateFrom, "dateFrom");
  if (dateTo !== undefined) parameters.dateTo = toDate(dateTo, "dateTo");
  if (
    parameters.dateFrom !== undefined &&
    parameters.dateTo !== undefined &&
    Date.parse(parameters.dateFrom) >= Date.parse(parameters.dateTo)
  ) {
    throw new RayoSmsInvalidArgumentError("The 'dateTo' field must be later than 'dateFrom'.");
  }
  if (cursor !== undefined) parameters.cursor = toNonEmptyString(cursor, "cursor");
  return parameters;
}

/** Checks a page's `limit` and returns its query string parameter. */
export function toLimit(value: unknown, max: number): string {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new RayoSmsInvalidArgumentError(
      `The 'limit' field must be a whole number from 1 to ${String(max)}.`,
    );
  }
  return String(value);
}

function toDate(value: unknown, field: string): string {
  if (!(value instanceof Date) && typeof value !== "string") {
    throw new RayoSmsInvalidArgumentError(
      `The '${field}' field must be a Date or an RFC 3339 string with an offset.`,
    );
  }
  return toRfc3339(value, field);
}

/** Returns the value when it is a string with something other than whitespace in it. */
export function toNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new RayoSmsInvalidArgumentError(`The '${field}' field must be a non-empty string.`);
  }
  return value;
}

/**
 * Throws unless a list response has a list of objects in `itemsField` and a pagination whose
 * `nextCursor` is a string or `null`.
 */
export function checkPage(status: number, data: unknown, itemsField: string): void {
  if (
    isRecord(data) &&
    Array.isArray(data[itemsField]) &&
    (data[itemsField] as unknown[]).every(isRecord) &&
    isRecord(data.pagination) &&
    (typeof data.pagination.nextCursor === "string" || data.pagination.nextCursor === null)
  ) {
    return;
  }
  throw new RayoSmsApiError(
    `The API answered HTTP ${String(status)} with a body that is not a page of ${itemsField}.`,
    { status, body: data },
  );
}

/**
 * Yields every item of every page, fetching each page only when the previous one has been used up.
 * It stops after the page whose `nextCursor` is `null`. When `signal` aborts, it rejects with the
 * signal's reason at the next item, even in the middle of the last page.
 */
export async function* paginate<Item>(
  fetchPage: (cursor: string | undefined) => Promise<{ items: Item[]; nextCursor: string | null }>,
  firstCursor: string | undefined,
  signal: AbortSignal | undefined,
): AsyncGenerator<Item, void, undefined> {
  let cursor = firstCursor;
  const used = new Set<string>();
  for (;;) {
    if (cursor !== undefined) used.add(cursor);
    const { items, nextCursor } = await fetchPage(cursor);
    for (const item of items) {
      signal?.throwIfAborted();
      yield item;
    }
    signal?.throwIfAborted();
    if (nextCursor === null) return;
    // A cursor that comes back would fetch the same pages forever.
    if (used.has(nextCursor)) {
      throw new RayoSmsApiError(
        "The API returned a page cursor it had already returned; the iteration stopped to avoid an endless loop.",
        { status: 200, body: { nextCursor } },
      );
    }
    cursor = nextCursor;
  }
}
