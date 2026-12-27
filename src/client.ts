import {
  RayoSmsApiError,
  RayoSmsConnectionError,
  RayoSmsInvalidArgumentError,
  RayoSmsTimeoutError,
} from "./errors.ts";
import { type BalanceResult, toBalanceResult } from "./balance.ts";
import {
  type CheckStatusQuery,
  type SmsDeliveryStatus,
  toCheckStatusParameters,
  toDeliveryStatuses,
} from "./check-status.ts";
import { isRecord } from "./is-record.ts";
import {
  type ListMessagesQuery,
  type Message,
  type MessagesPage,
  toListMessagesParameters,
  toMessagesPage,
} from "./list-messages.ts";
import {
  type ListSenderIdsQuery,
  type SenderId,
  type SenderIdsPage,
  toListSenderIdsParameters,
  toSenderIdsPage,
} from "./list-sender-ids.ts";
import {
  type ListSmsCreditSalesQuery,
  type SmsCreditSale,
  type SmsCreditSalesPage,
  toListSmsCreditSalesParameters,
  toSmsCreditSalesPage,
} from "./list-sms-credit-sales.ts";
import { paginate, toQueryRecord } from "./pagination.ts";
import {
  type PreviewSmsRequest,
  type PreviewSmsResult,
  toPreviewSmsBody,
  toPreviewSmsResult,
} from "./preview-sms.ts";
import {
  type DeleteScheduleResult,
  type ScheduleStateChangeResult,
  toDeleteScheduleResult,
  toSchedulePath,
  toScheduleStateChangeResult,
} from "./schedules.ts";
import {
  type SendSmsRequest,
  type SendSmsResult,
  toSendSmsBody,
  toSendSmsResult,
} from "./send-sms.ts";
import { VERSION } from "./version.ts";

/** How long to wait for the API, in milliseconds, unless the client's `timeoutMs` says otherwise. */
export const DEFAULT_TIMEOUT_MS = 10_000;

/** The longest `timeoutMs`: JavaScript timers treat anything longer (about 24.8 days) as 1 ms. */
export const MAX_TIMEOUT_MS = 2_147_483_647;

/** How many times a read request is retried, unless the client's `maxRetries` says otherwise. */
export const DEFAULT_MAX_RETRIES = 2;

/** The most retries `maxRetries` allows. */
export const MAX_RETRIES = 10;

/** The first wait before a retry, doubled for each further retry, in milliseconds. */
const RETRY_BASE_DELAY_MS = 500;
/** The longest wait between retries the client chooses itself, in milliseconds. */
const RETRY_MAX_DELAY_MS = 8_000;
/** The longest `Retry-After` the client waits for; a longer one ends the retries. */
const RETRY_AFTER_LIMIT_MS = 60_000;

/** The settings of a {@link RayoSmsClient}. */
export interface RayoSmsClientOptions {
  /**
   * Your API key, from **Advanced → Settings** in the web application. It acts as your whole
   * account: keep it on the server, in an environment variable or a secret store.
   */
  apiKey: string;
  /**
   * The API base URL of the brand you have an account with, such as `https://<base-url>`. The
   * `/v1` path is optional: the client adds it when it is missing. Plain `http` is accepted only
   * for local development hosts (`localhost`, `*.localhost`, `*.test`, `127.0.0.1`, `[::1]`),
   * because the API key would otherwise cross the network unencrypted.
   */
  baseUrl: string;
  /**
   * How long to wait for each response, in milliseconds: from 1 to {@link MAX_TIMEOUT_MS}.
   * Defaults to 10 seconds.
   */
  timeoutMs?: number | undefined;
  /**
   * The `fetch` to use instead of the runtime's built-in one, for example to go through a proxy or
   * to record requests in tests.
   */
  fetch?: typeof fetch | undefined;
  /**
   * How many times to retry a read request (such as `checkStatus()` or `getBalance()`) or a
   * `previewSms()` that failed with a connection error, a timeout, `429` or a `5xx`, from 0 to
   * {@link MAX_RETRIES}. Defaults to 2. The client waits longer before each retry, or as long as the API's `Retry-After` header
   * says. Sends and changes to schedules are never retried.
   */
  maxRetries?: number | undefined;
}

/** Settings for a single call. */
export interface RequestOptions {
  /** Cancels the call when aborted. The call then rejects with the signal's `reason`. */
  signal?: AbortSignal | undefined;
}

interface ApiRequest {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal | undefined;
  /** Whether the request may be retried: only when sending it twice cannot do harm. */
  retry: boolean;
}

interface ApiResponse {
  status: number;
  data: unknown;
}

interface Attempt extends ApiResponse {
  location: string | null;
  retryAfter: string | null;
}

/**
 * The client for the SMS Gateway API. Create one per API key and reuse it: it holds no
 * connections of its own.
 *
 * ```ts
 * const client = new RayoSmsClient({
 *   apiKey: process.env.SMS_API_KEY,
 *   baseUrl: "https://<base-url>",
 * });
 * ```
 */
export class RayoSmsClient {
  /** The normalized API base URL, ending in `/v1/`. */
  readonly baseUrl: string;
  readonly #apiKey: string;
  readonly #timeoutMs: number;
  readonly #fetch: typeof fetch;
  readonly #maxRetries: number;

  constructor(options: RayoSmsClientOptions) {
    const settings: unknown = options;
    if (typeof settings !== "object" || settings === null) {
      throw new RayoSmsInvalidArgumentError("RayoSmsClient needs an options object.");
    }
    this.#apiKey = normalizeApiKey(options.apiKey);
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.#timeoutMs = normalizeTimeout(options.timeoutMs);
    this.#maxRetries = normalizeMaxRetries(options.maxRetries);
    const fetchImplementation: unknown = options.fetch ?? globalThis.fetch;
    if (typeof fetchImplementation !== "function") {
      throw new RayoSmsInvalidArgumentError(
        "No fetch is available: use a runtime with a built-in fetch, or pass one as 'fetch'.",
      );
    }
    const fetchFunction = fetchImplementation as typeof fetch;
    this.#fetch = (input, init) => fetchFunction(input, init);
  }

  /**
   * Sends an SMS now, or schedules it (`POST /v1/send_sms`).
   *
   * ```ts
   * const { smsServerRequestId } = await client.sendSms({
   *   fromLabel: "MyShop",
   *   toMobileNumber: "306900000001",
   *   smsBody: "Your order has shipped.",
   *   clientRequestId: "order-1001",
   * });
   * ```
   *
   * The SDK never retries a send by itself, because a send that failed on the way back may still
   * have been delivered. If it rejects with a {@link RayoSmsConnectionError} or a `5xx`
   * {@link RayoSmsApiError}, look the message up by its `clientRequestId` before sending it again.
   *
   * A mobile number that the API can't send to doesn't stop the others: it gets the status `failure`,
   * which `checkStatus()`, `listMessages()` and the delivery status callback report.
   *
   * @returns The API's answer: `smsServerRequestId` identifies an SMS sent now, and
   *   `smsRequestScheduleId` identifies the schedule of one sent later.
   * @throws {RayoSmsInvalidArgumentError} The request is incomplete or malformed; nothing was sent.
   * @throws {RayoSmsApiError} The API rejected the request, e.g. `401` for the API key or `422`
   *   for an unknown group or `callbackId`, a text that is too long, a sender id that is unknown,
   *   not active or not confirmed, or, without a `toGroup`, no mobile number that it can send to.
   *   After a `422`, nothing was sent or scheduled.
   * @throws {RayoSmsConnectionError} No response arrived, or none in time ({@link RayoSmsTimeoutError}).
   */
  async sendSms(request: SendSmsRequest, options?: RequestOptions): Promise<SendSmsResult> {
    const body = toSendSmsBody(request);
    const { status, data } = await this.#request({
      method: "POST",
      path: "send_sms",
      body,
      signal: options?.signal,
      retry: false,
    });
    return toSendSmsResult(status, data);
  }

  /**
   * Returns how many parts an SMS needs and how many credits it costs for one recipient, before you
   * send it (`POST /v1/preview_sms`). Nothing is sent or stored, and no credits are used.
   *
   * ```ts
   * const { parts, credits } = await client.previewSms({
   *   smsBody: "Your order has shipped.",
   *   toMobileNumber: "306900000001",
   * });
   * ```
   *
   * The price is the one of the country of `toMobileNumber`, or of your account's country without
   * it. It is what the same text costs when you send it, unless prices change in the meantime or, in
   * rare cases, the mobile network operators count its parts differently.
   *
   * @throws {RayoSmsInvalidArgumentError} The request is incomplete or malformed, or has a field that
   *   a preview does not take, such as `toGroup`; nothing was sent.
   * @throws {RayoSmsApiError} `422` for a text that is too long or a `toMobileNumber` that is not one
   *   mobile number of a supported country (its `error` says which), or `401` for the API key.
   * @throws {RayoSmsConnectionError} No response arrived, even after the retries.
   */
  async previewSms(
    request: PreviewSmsRequest,
    options?: RequestOptions,
  ): Promise<PreviewSmsResult> {
    const { status, data } = await this.#request({
      method: "POST",
      path: "preview_sms",
      body: toPreviewSmsBody(request),
      signal: options?.signal,
      retry: true,
    });
    return toPreviewSmsResult(status, data);
  }

  /**
   * Returns the delivery status of every SMS a request sent, one per recipient
   * (`GET /v1/check_status`). Look the request up by the `smsServerRequestId` that `sendSms()`
   * returned, or by the `clientRequestId` you sent it with. A `clientRequestId` finds every request
   * sent with it.
   *
   * ```ts
   * const statuses = await client.checkStatus({ clientRequestId: "order-1001" });
   * for (const { mobileNumber, status } of statuses) {
   *   console.log(mobileNumber, status, isFinalDeliveryStatus(status));
   * }
   * ```
   *
   * The API creates a request's outgoing SMS moments after it accepts the request, and a scheduled
   * SMS has none until the schedule sends it, so such a request is not found yet. A request that
   * produced no SMS (a group without contacts, or a duplicate of a recent message) is never found.
   *
   * @throws {RayoSmsInvalidArgumentError} Not exactly one id was given; nothing was sent.
   * @throws {RayoSmsApiError} `404` when no SMS of the request is found, `401` for the API key.
   * @throws {RayoSmsConnectionError} No response arrived, even after the retries.
   */
  async checkStatus(
    query: CheckStatusQuery,
    options?: RequestOptions,
  ): Promise<SmsDeliveryStatus[]> {
    const { status, data } = await this.#request({
      method: "GET",
      path: "check_status",
      query: toCheckStatusParameters(query),
      signal: options?.signal,
      retry: true,
    });
    return toDeliveryStatuses(status, data);
  }

  /**
   * Returns your account's balance in credits (`GET /v1/balance_in_credits`).
   *
   * ```ts
   * const { balance } = await client.getBalance();
   * if (balance.credits < 100) console.warn("Fewer than 100 credits left");
   * ```
   *
   * @throws {RayoSmsApiError} `401` for the API key, or a `5xx` that lasted through the retries.
   * @throws {RayoSmsConnectionError} No response arrived, even after the retries.
   */
  async getBalance(options?: RequestOptions): Promise<BalanceResult> {
    const { status, data } = await this.#request({
      method: "GET",
      path: "balance_in_credits",
      signal: options?.signal,
      retry: true,
    });
    return toBalanceResult(status, data);
  }

  /**
   * Returns one page of the SMS your account sent, with their delivery status
   * (`GET /v1/messages`): the oldest first, 25 to a page, unless the query says otherwise.
   *
   * ```ts
   * const page = await client.listMessages({ status: "delivered", sort: "desc", limit: 50 });
   * const next = page.pagination.nextCursor; // null on the last page
   * if (next !== null) await client.listMessages({ status: "delivered", sort: "desc", limit: 50, cursor: next });
   * ```
   *
   * To get the next page, call it again with the same query and the page's `pagination.nextCursor`
   * as `cursor`. {@link RayoSmsClient.messages} does this for you.
   *
   * @throws {RayoSmsInvalidArgumentError} The query is malformed; nothing was sent.
   * @throws {RayoSmsApiError} `422` for a query the API rejects, such as a cursor of another `sort`,
   *   or `401` for the API key.
   * @throws {RayoSmsConnectionError} No response arrived, even after the retries.
   */
  async listMessages(query?: ListMessagesQuery, options?: RequestOptions): Promise<MessagesPage> {
    const parameters = toListMessagesParameters(toQueryRecord(query, "listMessages"));
    return this.#listMessages(parameters, options?.signal);
  }

  /**
   * Yields every SMS that matches the query, fetching the pages (`GET /v1/messages`) one at a time,
   * only as the loop needs them. Stopping the loop early fetches no further page.
   *
   * ```ts
   * for await (const message of client.messages({ dateFrom: "2026-12-01T00:00:00+02:00" })) {
   *   console.log(message.mobileNumber, message.status);
   * }
   * ```
   *
   * The query is checked at once: a malformed one throws a {@link RayoSmsInvalidArgumentError}
   * before anything is fetched. A failed page rejects the loop with the error of that page, after
   * the retries. `options.signal` cancels the whole iteration.
   */
  messages(query?: ListMessagesQuery, options?: RequestOptions): AsyncGenerator<Message, void> {
    const { cursor, ...parameters } = toListMessagesParameters(toQueryRecord(query, "messages"));
    const signal = options?.signal;
    return paginate(
      async (next) => {
        const page = await this.#listMessages(withCursor(parameters, next), signal);
        return { items: page.messages, nextCursor: page.pagination.nextCursor };
      },
      cursor,
      signal,
    );
  }

  /**
   * Returns one page of your account's credit orders (`GET /v1/sms_credit_sales`): the oldest first,
   * 25 to a page, unless the query says otherwise.
   *
   * ```ts
   * const page = await client.listSmsCreditSales({ sort: "desc" });
   * for (const sale of page.smsCreditSales) console.log(sale.soldAtUtc, sale.numberOfCredits);
   * ```
   *
   * To get the next page, call it again with the same query and the page's `pagination.nextCursor`
   * as `cursor`. {@link RayoSmsClient.smsCreditSales} does this for you.
   *
   * @throws {RayoSmsInvalidArgumentError} The query is malformed; nothing was sent.
   * @throws {RayoSmsApiError} `422` for a query the API rejects, such as a cursor of another `sort`,
   *   or `401` for the API key.
   * @throws {RayoSmsConnectionError} No response arrived, even after the retries.
   */
  async listSmsCreditSales(
    query?: ListSmsCreditSalesQuery,
    options?: RequestOptions,
  ): Promise<SmsCreditSalesPage> {
    const parameters = toListSmsCreditSalesParameters(toQueryRecord(query, "listSmsCreditSales"));
    return this.#listSmsCreditSales(parameters, options?.signal);
  }

  /**
   * Yields every credit order that matches the query, fetching the pages
   * (`GET /v1/sms_credit_sales`) one at a time, only as the loop needs them. Stopping the loop early
   * fetches no further page.
   *
   * ```ts
   * let credits = 0;
   * for await (const sale of client.smsCreditSales({ dateFrom: new Date("2026-01-01T00:00:00Z") })) {
   *   credits += sale.numberOfCredits;
   * }
   * ```
   *
   * The query is checked at once: a malformed one throws a {@link RayoSmsInvalidArgumentError}
   * before anything is fetched. A failed page rejects the loop with the error of that page, after
   * the retries. `options.signal` cancels the whole iteration.
   */
  smsCreditSales(
    query?: ListSmsCreditSalesQuery,
    options?: RequestOptions,
  ): AsyncGenerator<SmsCreditSale, void> {
    const { cursor, ...parameters } = toListSmsCreditSalesParameters(
      toQueryRecord(query, "smsCreditSales"),
    );
    const signal = options?.signal;
    return paginate(
      async (next) => {
        const page = await this.#listSmsCreditSales(withCursor(parameters, next), signal);
        return { items: page.smsCreditSales, nextCursor: page.pagination.nextCursor };
      },
      cursor,
      signal,
    );
  }

  /**
   * Returns one page of the sender ids registered in your account (`GET /v1/sender_ids`): the oldest
   * first, 25 to a page, unless the query says otherwise. The `label` of a sender id is what
   * `sendSms()` takes as `fromLabel`.
   *
   * ```ts
   * const page = await client.listSenderIds({ usable: true, limit: 100 });
   * const labels = page.senderIds.map((senderId) => senderId.label);
   * ```
   *
   * With `usable: true`, you get only the ones that you can send an SMS from, which are active and
   * confirmed. To get the next page, call it again with the same query and the page's
   * `pagination.nextCursor` as `cursor`. {@link RayoSmsClient.senderIds} does this for you.
   *
   * @throws {RayoSmsInvalidArgumentError} The query is malformed; nothing was sent.
   * @throws {RayoSmsApiError} `422` for a query the API rejects, such as a cursor of another `sort`,
   *   or `401` for the API key.
   * @throws {RayoSmsConnectionError} No response arrived, even after the retries.
   */
  async listSenderIds(
    query?: ListSenderIdsQuery,
    options?: RequestOptions,
  ): Promise<SenderIdsPage> {
    const parameters = toListSenderIdsParameters(toQueryRecord(query, "listSenderIds"));
    return this.#listSenderIds(parameters, options?.signal);
  }

  /**
   * Yields every sender id that matches the query, fetching the pages (`GET /v1/sender_ids`) one at a
   * time, only as the loop needs them. Stopping the loop early fetches no further page.
   *
   * ```ts
   * for await (const senderId of client.senderIds({ usable: true })) {
   *   console.log(senderId.label);
   * }
   * ```
   *
   * The query is checked at once: a malformed one throws a {@link RayoSmsInvalidArgumentError}
   * before anything is fetched. A failed page rejects the loop with the error of that page, after
   * the retries. `options.signal` cancels the whole iteration.
   */
  senderIds(query?: ListSenderIdsQuery, options?: RequestOptions): AsyncGenerator<SenderId, void> {
    const { cursor, ...parameters } = toListSenderIdsParameters(toQueryRecord(query, "senderIds"));
    const signal = options?.signal;
    return paginate(
      async (next) => {
        const page = await this.#listSenderIds(withCursor(parameters, next), signal);
        return { items: page.senderIds, nextCursor: page.pagination.nextCursor };
      },
      cursor,
      signal,
    );
  }

  /**
   * Deletes a schedule that has not sent any SMS yet (`DELETE /v1/sms_request_schedules/{id}`). The
   * id is the `smsRequestScheduleId` that `sendSms()` returned, or that a listed message has.
   *
   * ```ts
   * await client.deleteSchedule("e0b107da-669a-40f5-b4d0-24fc70409307");
   * ```
   *
   * The API refuses with a `422` once the schedule has sent an SMS, so that its messages keep their
   * schedule: disable it instead. A refused delete (`422`) or a `5xx` keeps the schedule.
   *
   * The SDK never retries it by itself: see {@link RayoSmsClient.disableSchedule} for when to send
   * it again. A `404` for a delete sent again means the schedule is gone, perhaps because the first
   * one worked.
   *
   * @throws {RayoSmsInvalidArgumentError} The id is empty; nothing was sent.
   * @throws {RayoSmsApiError} `404` when your account has no such schedule, `422` when it cannot be
   *   deleted (its `error` says why), `5xx` for a temporary failure.
   * @throws {RayoSmsConnectionError} No response arrived, so the schedule may or may not be deleted.
   */
  async deleteSchedule(id: string, options?: RequestOptions): Promise<DeleteScheduleResult> {
    const { status, data } = await this.#request({
      method: "DELETE",
      path: toSchedulePath(id),
      signal: options?.signal,
      retry: false,
    });
    return toDeleteScheduleResult(status, data);
  }

  /**
   * Disables an `active` schedule, so that it sends nothing until it is enabled again
   * (`PUT /v1/sms_request_schedules/{id}/disable`).
   *
   * ```ts
   * const { smsRequestScheduleState } = await client.disableSchedule(scheduleId); // "disabled"
   * ```
   *
   * The SDK never retries a change to a schedule by itself. When a response is lost after the API
   * made the change, a second request is refused, and its error would hide that the first one
   * worked. A `5xx`, a `429` or a {@link RayoSmsConnectionError} can be sent again by you; then a
   * `422` for a disable means the schedule is no longer `active`, perhaps because the first request
   * worked.
   *
   * @throws {RayoSmsInvalidArgumentError} The id is empty; nothing was sent.
   * @throws {RayoSmsApiError} `404` when your account has no such schedule, `422` when it is not
   *   `active`, `5xx` for a temporary failure.
   * @throws {RayoSmsConnectionError} No response arrived, so the schedule may or may not be disabled.
   */
  async disableSchedule(id: string, options?: RequestOptions): Promise<ScheduleStateChangeResult> {
    return this.#changeSchedule(id, "disable", options);
  }

  /**
   * Enables a `disabled` schedule again (`PUT /v1/sms_request_schedules/{id}/enable`). It is
   * `active` afterwards, or `expired` when its end has passed meanwhile.
   *
   * ```ts
   * const { smsRequestScheduleState } = await client.enableSchedule(scheduleId); // "active"
   * ```
   *
   * The SDK never retries it by itself: see {@link RayoSmsClient.disableSchedule}.
   *
   * @throws {RayoSmsInvalidArgumentError} The id is empty; nothing was sent.
   * @throws {RayoSmsApiError} `404` when your account has no such schedule, `422` when it is not
   *   `disabled`, is a one-off schedule past its time, its sender id is not active or not confirmed,
   *   or your company details are not confirmed, `5xx` for a temporary failure.
   * @throws {RayoSmsConnectionError} No response arrived, so the schedule may or may not be enabled.
   */
  async enableSchedule(id: string, options?: RequestOptions): Promise<ScheduleStateChangeResult> {
    return this.#changeSchedule(id, "enable", options);
  }

  async #changeSchedule(
    id: string,
    action: "disable" | "enable",
    options: RequestOptions | undefined,
  ): Promise<ScheduleStateChangeResult> {
    const { status, data } = await this.#request({
      method: "PUT",
      path: `${toSchedulePath(id)}/${action}`,
      signal: options?.signal,
      retry: false,
    });
    return toScheduleStateChangeResult(status, data, action);
  }

  async #listMessages(
    parameters: Record<string, string>,
    signal: AbortSignal | undefined,
  ): Promise<MessagesPage> {
    const { status, data } = await this.#request({
      method: "GET",
      path: "messages",
      query: parameters,
      signal,
      retry: true,
    });
    return toMessagesPage(status, data);
  }

  async #listSmsCreditSales(
    parameters: Record<string, string>,
    signal: AbortSignal | undefined,
  ): Promise<SmsCreditSalesPage> {
    const { status, data } = await this.#request({
      method: "GET",
      path: "sms_credit_sales",
      query: parameters,
      signal,
      retry: true,
    });
    return toSmsCreditSalesPage(status, data);
  }

  async #listSenderIds(
    parameters: Record<string, string>,
    signal: AbortSignal | undefined,
  ): Promise<SenderIdsPage> {
    const { status, data } = await this.#request({
      method: "GET",
      path: "sender_ids",
      query: parameters,
      signal,
      retry: true,
    });
    return toSenderIdsPage(status, data);
  }

  /**
   * Sends the request, retrying a read request that failed in a way that may pass, and returns the
   * status and parsed body of the successful response.
   */
  async #request(request: ApiRequest): Promise<ApiResponse> {
    const retries = request.retry ? this.#maxRetries : 0;
    for (let attempt = 0; ; attempt++) {
      let response: Attempt;
      try {
        response = await this.#attempt(request);
      } catch (error) {
        // A user's abort is rethrown as it is; connection errors and timeouts may pass.
        if (!(error instanceof RayoSmsConnectionError) || attempt >= retries) throw error;
        await sleep(backoff(attempt), request.signal);
        continue;
      }

      const { status, data, location } = response;
      if (status >= 200 && status <= 299) return { status, data };
      if (status === 0 || (status >= 300 && status <= 399)) {
        throw redirectError(status, location, data);
      }
      const delay = status === 429 || status >= 500 ? retryDelay(response, attempt) : undefined;
      if (delay === undefined || attempt >= retries) throw apiError(status, data);
      await sleep(delay, request.signal);
    }
  }

  /** Sends the request once and returns the response, or throws when no response arrived. */
  async #attempt(request: ApiRequest): Promise<Attempt> {
    const { signal } = request;
    signal?.throwIfAborted();

    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${this.#apiKey}`,
      "User-Agent": `rayo-sms-typescript-sdk/${VERSION}`,
    };
    // A redirect means a wrong baseUrl: following it would turn a POST into a GET or drop the key.
    const init: RequestInit = { method: request.method, headers, redirect: "manual" };
    if (request.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(request.body);
    }

    const controller = new AbortController();
    init.signal = controller.signal;
    const timeout = new Error("timeout");
    const timer = setTimeout(() => {
      controller.abort(timeout);
    }, this.#timeoutMs);
    const forwardAbort = (): void => {
      controller.abort(signal?.reason);
    };
    signal?.addEventListener("abort", forwardAbort, { once: true });

    const url = new URL(request.path, this.baseUrl);
    for (const [name, value] of Object.entries(request.query ?? {})) {
      url.searchParams.set(name, value);
    }

    let status: number;
    let location: string | null;
    let retryAfter: string | null;
    let text: string;
    try {
      const response = await this.#fetch(url, init);
      status = response.status;
      location = response.headers.get("Location");
      retryAfter = response.headers.get("Retry-After");
      text = await response.text();
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (controller.signal.reason === timeout) {
        throw new RayoSmsTimeoutError(
          `The API did not answer within ${String(this.#timeoutMs)} ms.`,
          { cause: error },
        );
      }
      throw new RayoSmsConnectionError(`Could not reach the API: ${describe(error)}`, {
        cause: error,
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", forwardAbort);
    }

    return { status, data: parseBody(text), location, retryAfter };
  }
}

/** The query string parameters of a list page: the query's own, plus the page's cursor if any. */
function withCursor(
  parameters: Record<string, string>,
  cursor: string | undefined,
): Record<string, string> {
  return cursor === undefined ? parameters : { ...parameters, cursor };
}

/** The wait before retry number `attempt + 1`: doubling from 500 ms up to 8 s, with jitter. */
function backoff(attempt: number): number {
  const delay = Math.min(RETRY_BASE_DELAY_MS * 2 ** attempt, RETRY_MAX_DELAY_MS);
  return delay / 2 + Math.random() * (delay / 2);
}

/**
 * The wait before retrying a `429` or `5xx`: what `Retry-After` asks for (in seconds or as a
 * date), or the usual backoff. Undefined when `Retry-After` asks for more than a minute, because
 * a caller should not hang that long.
 */
function retryDelay(response: Attempt, attempt: number): number | undefined {
  const header = response.retryAfter?.trim();
  if (header === undefined || header === "") return backoff(attempt);
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  if (Number.isNaN(delay)) return backoff(attempt);
  if (delay > RETRY_AFTER_LIMIT_MS) return undefined;
  return Math.max(delay, 0);
}

/** Waits `ms` milliseconds, or rejects with the signal's reason when it aborts first. */
function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason as Error);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function normalizeApiKey(value: unknown): string {
  const apiKey = typeof value === "string" ? value.trim().replace(/^Bearer(\s+|$)/i, "") : "";
  if (apiKey === "") throw new RayoSmsInvalidArgumentError("The 'apiKey' option is required.");
  // Only printable ASCII: anything else would make fetch fail with the key in its error message.
  if (!/^[\x21-\x7e]+$/.test(apiKey)) {
    throw new RayoSmsInvalidArgumentError(
      "The 'apiKey' option contains characters an API key cannot have.",
    );
  }
  return apiKey;
}

function normalizeBaseUrl(value: unknown): string {
  let url: URL;
  try {
    url = new URL(typeof value === "string" ? value.trim() : "");
  } catch {
    throw new RayoSmsInvalidArgumentError(
      "The 'baseUrl' option must be a full URL, such as https://<base-url>.",
    );
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalHost(url.hostname))) {
    throw new RayoSmsInvalidArgumentError(
      "The 'baseUrl' option must be an https URL (http is accepted only for local development hosts).",
    );
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") {
    throw new RayoSmsInvalidArgumentError(
      "The 'baseUrl' option must not have credentials, a query or a fragment.",
    );
  }
  let path = url.pathname.replace(/\/+$/, "");
  if (!/\/v1$/i.test(path)) path += "/v1";
  return `${url.origin}${path}/`;
}

/** Whether `hostname` is a local development host, where plain http is acceptable. */
function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".test") ||
    /^127(\.\d{1,3}){3}$/.test(host) ||
    host === "[::1]"
  );
}

function normalizeMaxRetries(value: unknown): number {
  if (value === undefined) return DEFAULT_MAX_RETRIES;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_RETRIES) {
    throw new RayoSmsInvalidArgumentError(
      `The 'maxRetries' option must be a whole number from 0 to ${String(MAX_RETRIES)}.`,
    );
  }
  return value;
}

function normalizeTimeout(value: unknown): number {
  if (value === undefined) return DEFAULT_TIMEOUT_MS;
  if (typeof value !== "number" || !(value > 0 && value <= MAX_TIMEOUT_MS)) {
    throw new RayoSmsInvalidArgumentError(
      `The 'timeoutMs' option must be a number of milliseconds from 1 to ${String(MAX_TIMEOUT_MS)}.`,
    );
  }
  return value;
}

/** Parses a JSON body; returns the raw text when it isn't JSON, and undefined when empty. */
function parseBody(text: string): unknown {
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function redirectError(status: number, location: string | null, data: unknown): RayoSmsApiError {
  const target = location === null ? "" : ` to ${location}`;
  return new RayoSmsApiError(
    `The API answered with a redirect (HTTP ${String(status)})${target}: check the client's baseUrl.`,
    { status, body: data },
  );
}

function apiError(status: number, data: unknown): RayoSmsApiError {
  const record = isRecord(data) ? data : {};
  const result = isRecord(record.result) ? record.result : {};
  const error = typeof record.error === "string" ? record.error : undefined;
  const resultCode = typeof result.resultCode === "string" ? result.resultCode : undefined;
  const resultDescription =
    typeof result.resultDescription === "string" ? result.resultDescription : undefined;

  const details = [error, resultDescription].filter((part) => part !== undefined && part !== "");
  let reason = details.join(" - ");
  if (reason === "" && status === 401) reason = "the API key is missing, invalid or inactive";
  if (reason === "" && status === 404) reason = "not found";
  const message = `The API answered HTTP ${String(status)}${reason === "" ? "." : `: ${reason}`}`;
  return new RayoSmsApiError(message, { status, error, resultCode, resultDescription, body: data });
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
