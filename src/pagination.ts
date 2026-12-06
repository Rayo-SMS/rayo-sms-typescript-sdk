import { RayoSmsApiError, RayoSmsInvalidArgumentError } from "./errors.ts";
import { isRecord } from "./is-record.ts";
import { toRfc3339 } from "./rfc3339.ts";

/** The order of a list: `asc` gives the oldest first (the default), `desc` the newest. */
export type SortOrder = "asc" | "desc";

/** The query parameters every list endpoint takes. */
export interface ListQuery {
  /** `asc` returns the oldest first (the default), `desc` the newest. */
  sort?: SortOrder | undefined;
  /**
   * Only what was created at or after this moment: a `Date`, or an RFC 3339 string with an offset.
   */
  dateFrom?: Date | string | undefined;
  /**
   * Only what was created before this moment (`dateTo` itself is excluded): a `Date`, or an RFC 3339
   * string with an offset. It must be later than `dateFrom`.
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
 * It stops after the page whose `nextCursor` is `null`.
 */
export async function* paginate<Item>(
  fetchPage: (cursor: string | undefined) => Promise<{ items: Item[]; nextCursor: string | null }>,
  firstCursor: string | undefined,
): AsyncGenerator<Item, void, undefined> {
  let cursor = firstCursor;
  for (;;) {
    const { items, nextCursor } = await fetchPage(cursor);
    yield* items;
    if (nextCursor === null) return;
    // A cursor that does not move would fetch the same page forever.
    if (nextCursor === cursor) {
      throw new RayoSmsApiError("The API returned the same page cursor twice.", {
        status: 200,
        body: undefined,
      });
    }
    cursor = nextCursor;
  }
}
