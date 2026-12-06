import { RayoSmsApiError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import { isRecord } from "./is-record.ts";

/**
 * Your account's balance, as the API returns it: `balance.credits` is the credits left, and
 * `request_id` identifies the request (useful when you contact support).
 */
export type BalanceResult = components["schemas"]["BalanceResponse"];

/** Returns the balance in a balance_in_credits response, or throws if it has none. */
export function toBalanceResult(status: number, data: unknown): BalanceResult {
  if (isRecord(data) && isRecord(data.balance) && typeof data.balance.credits === "number") {
    return data as BalanceResult;
  }
  throw new RayoSmsApiError(
    `The API answered HTTP ${String(status)} with a body that has no balance.`,
    { status, body: data },
  );
}
