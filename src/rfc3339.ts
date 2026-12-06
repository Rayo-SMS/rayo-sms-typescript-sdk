import { RayoSmsInvalidArgumentError } from "./errors.ts";

const RFC3339 =
  /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(\.\d+)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

/**
 * Returns the date-time as the API expects it: RFC 3339 with an explicit offset (`Z` or `+hh:mm`).
 * A `Date` becomes UTC (`...Z`); a string must already have that form and be a real calendar date.
 */
export function toRfc3339(value: Date | string, field: string): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new RayoSmsInvalidArgumentError(`The '${field}' field is an invalid Date.`);
    }
    return value.toISOString();
  }
  const match = RFC3339.exec(value);
  if (match === null || Number.isNaN(Date.parse(value)) || !isCalendarDate(match)) {
    throw new RayoSmsInvalidArgumentError(
      `The '${field}' field must be an RFC 3339 date-time with an offset, such as 2026-12-31T09:30:00+02:00.`,
    );
  }
  return value;
}

function isCalendarDate(match: RegExpExecArray): boolean {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day;
}
