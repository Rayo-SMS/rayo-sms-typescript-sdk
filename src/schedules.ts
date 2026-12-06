import { RayoSmsApiError, RayoSmsInvalidArgumentError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import { isRecord } from "./is-record.ts";

/**
 * The API's answer to `deleteSchedule()`: `smsRequestScheduleId` is the deleted schedule, and
 * `username` the user the API key belongs to.
 */
export type DeleteScheduleResult =
  components["schemas"]["SmsRequestScheduleDeleteResponse"]["result"];

/**
 * The API's answer to `disableSchedule()` and `enableSchedule()`: the schedule, and the state it is
 * in after the request.
 */
export type ScheduleStateChangeResult =
  components["schemas"]["SmsRequestScheduleStateChangeResponse"]["result"];

/**
 * The state of a schedule after it was disabled or enabled. Enabling a schedule whose end has
 * passed meanwhile leaves it `expired`.
 */
export type ScheduleState = ScheduleStateChangeResult["smsRequestScheduleState"];

/** Every state a schedule can be in after it was disabled or enabled. */
const SCHEDULE_STATES: readonly ScheduleState[] = ["active", "disabled", "expired"];

/**
 * Checks a schedule id and returns the path of the schedule. The id is sent as it is, URL-encoded;
 * the API checks that it is one of your schedules.
 */
export function toSchedulePath(id: unknown): string {
  if (typeof id !== "string" || id.trim() === "") {
    throw new RayoSmsInvalidArgumentError("The schedule id must be a non-empty string.");
  }
  // encodeURIComponent keeps dots, and a URL resolves "." and ".." as path segments; a proxy that
  // decodes %2F or %5C could do the same with a slash or a backslash inside the id.
  if (id === "." || id === ".." || /[/\\]/.test(id)) {
    throw new RayoSmsInvalidArgumentError(`The schedule id '${id}' is not a schedule id.`);
  }
  return `sms_request_schedules/${encodeURIComponent(id)}`;
}

/** Returns the result of a schedule deletion, or throws if the API did not report a success. */
export function toDeleteScheduleResult(status: number, data: unknown): DeleteScheduleResult {
  return toSuccessfulResult(status, data, "delete") as DeleteScheduleResult;
}

/** Returns the result of disabling or enabling a schedule, or throws if it did not succeed. */
export function toScheduleStateChangeResult(
  status: number,
  data: unknown,
  action: "disable" | "enable",
): ScheduleStateChangeResult {
  const result = toSuccessfulResult(status, data, action);
  const states: readonly unknown[] = SCHEDULE_STATES;
  if (!states.includes(result.smsRequestScheduleState)) {
    throw new RayoSmsApiError(
      `The API answered HTTP ${String(status)} without a known state of the schedule.`,
      { status, resultCode: "1", body: data },
    );
  }
  return result as ScheduleStateChangeResult;
}

function toSuccessfulResult(
  status: number,
  data: unknown,
  action: "delete" | "disable" | "enable",
): Record<string, unknown> {
  const result = isRecord(data) && isRecord(data.result) ? data.result : undefined;
  if (result?.resultCode === "1" && typeof result.smsRequestScheduleId === "string") return result;

  const resultCode = typeof result?.resultCode === "string" ? result.resultCode : undefined;
  const resultDescription =
    typeof result?.resultDescription === "string" ? result.resultDescription : undefined;
  throw new RayoSmsApiError(
    `The API did not report that it could ${action} the schedule (HTTP ${String(status)})${resultDescription ? `: ${resultDescription}` : "."}`,
    { status, resultCode, resultDescription, body: data },
  );
}
