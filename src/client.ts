import {
  RayoSmsApiError,
  RayoSmsConnectionError,
  RayoSmsInvalidArgumentError,
  RayoSmsTimeoutError,
} from "./errors.ts";
import { isRecord } from "./is-record.ts";
import {
  type SendSmsRequest,
  type SendSmsResult,
  toSendSmsBody,
  toSendSmsResult,
} from "./send-sms.ts";
import { VERSION } from "./version.ts";

/** How long to wait for the API, in milliseconds, unless the client's `timeoutMs` says otherwise. */
export const DEFAULT_TIMEOUT_MS = 10_000;

/** The settings of a {@link RayoSmsClient}. */
export interface RayoSmsClientOptions {
  /**
   * Your API key, from **Actions → Settings** in the web application. It acts as your whole
   * account: keep it on the server, in an environment variable or a secret store.
   */
  apiKey: string;
  /**
   * The API base URL of the brand you have an account with, such as `https://<base-url>`. The
   * `/v1` path is optional: the client adds it when it is missing.
   */
  baseUrl: string;
  /** How long to wait for each response, in milliseconds. Defaults to 10 seconds. */
  timeoutMs?: number | undefined;
  /**
   * The `fetch` to use instead of the runtime's built-in one, for example to go through a proxy or
   * to record requests in tests.
   */
  fetch?: typeof fetch | undefined;
}

/** Settings for a single call. */
export interface RequestOptions {
  /** Cancels the call when aborted. The call then rejects with the signal's `reason`. */
  signal?: AbortSignal | undefined;
}

interface ApiRequest {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  signal?: AbortSignal | undefined;
}

interface ApiResponse {
  status: number;
  data: unknown;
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

  constructor(options: RayoSmsClientOptions) {
    const settings: unknown = options;
    if (typeof settings !== "object" || settings === null) {
      throw new RayoSmsInvalidArgumentError("RayoSmsClient needs an options object.");
    }
    this.#apiKey = normalizeApiKey(options.apiKey);
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.#timeoutMs = normalizeTimeout(options.timeoutMs);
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
   * @returns The API's answer: `smsServerRequestId` identifies an SMS sent now, and
   *   `smsRequestScheduleId` identifies the schedule of one sent later.
   * @throws {RayoSmsInvalidArgumentError} The request is incomplete or malformed; nothing was sent.
   * @throws {RayoSmsApiError} The API rejected the request, e.g. `401` for the API key or `422`
   *   for an unknown sender id.
   * @throws {RayoSmsConnectionError} No response arrived, or none in time ({@link RayoSmsTimeoutError}).
   */
  async sendSms(request: SendSmsRequest, options: RequestOptions = {}): Promise<SendSmsResult> {
    const body = toSendSmsBody(request);
    const { status, data } = await this.#request({
      method: "POST",
      path: "send_sms",
      body,
      signal: options.signal,
    });
    return toSendSmsResult(status, data);
  }

  /** Sends one request and returns its status and parsed body, or throws for an error status. */
  async #request(request: ApiRequest): Promise<ApiResponse> {
    const { signal } = request;
    signal?.throwIfAborted();

    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${this.#apiKey}`,
      "User-Agent": `rayo-sms-typescript-sdk/${VERSION}`,
    };
    const init: RequestInit = { method: request.method, headers };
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

    let status: number;
    let text: string;
    try {
      const response = await this.#fetch(new URL(request.path, this.baseUrl), init);
      status = response.status;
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

    const data = parseBody(text);
    if (status < 200 || status > 299) throw apiError(status, data);
    return { status, data };
  }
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
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new RayoSmsInvalidArgumentError("The 'baseUrl' option must be an https (or http) URL.");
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

function normalizeTimeout(value: unknown): number {
  if (value === undefined) return DEFAULT_TIMEOUT_MS;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RayoSmsInvalidArgumentError(
      "The 'timeoutMs' option must be a positive number of milliseconds.",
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
  const message = `The API answered HTTP ${String(status)}${reason === "" ? "." : `: ${reason}`}`;
  return new RayoSmsApiError(message, { status, error, resultCode, resultDescription, body: data });
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
