import type { components } from "./generated/openapi.ts";
import {
  checkPage,
  LIST_QUERY_FIELDS,
  type ListQuery,
  rejectUnknownFields,
  toListParameters,
} from "./pagination.ts";

/**
 * One order of SMS credits your account bought: what it cost (`amount` before VAT, `vatAmount` and
 * `amountPaid`, in `currency`), how many credits it added and how it was paid.
 * `sourceSmsCreditSaleId` is returned only to brand owners: for credits transferred to one of your
 * users, the `id` of that user's order, and `null` for your own orders.
 */
export type SmsCreditSale = components["schemas"]["SmsCreditSale"];

/** One page of credit orders (25 at most), with the `pagination.nextCursor` of the next page. */
export type SmsCreditSalesPage = components["schemas"]["SmsCreditSalesResponse"];

/**
 * Which credit orders to list, and how. Every field is optional; `dateFrom` and `dateTo` filter on
 * when the order was sold.
 */
export type ListSmsCreditSalesQuery = ListQuery;

/** Checks a credit orders query and returns its query string parameters. */
export function toListSmsCreditSalesParameters(
  query: Record<string, unknown>,
): Record<string, string> {
  rejectUnknownFields(query, LIST_QUERY_FIELDS);
  return toListParameters(query);
}

/** Returns the page in a credit orders response, or throws if it is not one. */
export function toSmsCreditSalesPage(status: number, data: unknown): SmsCreditSalesPage {
  checkPage(status, data, "smsCreditSales");
  return data as SmsCreditSalesPage;
}
