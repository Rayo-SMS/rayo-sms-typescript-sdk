/** The base class of every error the SDK throws, so `instanceof RayoSmsError` catches them all. */
export class RayoSmsError extends Error {
  override name = "RayoSmsError";
}

/**
 * The SDK rejected the input before sending anything: a missing or malformed argument, such as an
 * empty `fromLabel` or a date-time without an offset. Nothing reached the API.
 */
export class RayoSmsInvalidArgumentError extends RayoSmsError {
  override name = "RayoSmsInvalidArgumentError";
}

/** The parts of an API error body that the SDK reads. */
export interface RayoSmsApiErrorDetails {
  /** The HTTP status code, e.g. `401`, `422` or `500`. */
  status: number;
  /** The API's short error message (the body's `error`), when it sent one. */
  error?: string | undefined;
  /** The body's `result.resultCode`, when it sent one: anything other than `"1"` is a failure. */
  resultCode?: string | undefined;
  /** The body's `result.resultDescription`, when it sent one: what went wrong, in more detail. */
  resultDescription?: string | undefined;
  /** The response body: parsed JSON, or the raw text when it isn't JSON. */
  body: unknown;
}

/**
 * The API answered, but with an error: `401` for a missing, invalid or inactive API key, `422` for
 * data the API rejects, `5xx` for a server error, or a response the SDK cannot read.
 *
 * `message`, `resultDescription` and `body` can contain recipients' mobile numbers, for example when
 * `sendSms()` has no number that the API can send to. Log `status` and `error` instead.
 */
export class RayoSmsApiError extends RayoSmsError {
  override name = "RayoSmsApiError";
  /** The HTTP status code, e.g. `401`, `422` or `500`. */
  readonly status: number;
  /** The API's short error message (the body's `error`), when it sent one. */
  readonly error: string | undefined;
  /** The body's `result.resultCode`, when it sent one: anything other than `"1"` is a failure. */
  readonly resultCode: string | undefined;
  /** The body's `result.resultDescription`, when it sent one: what went wrong, in more detail. */
  readonly resultDescription: string | undefined;
  /** The response body: parsed JSON, or the raw text when it isn't JSON. */
  readonly body: unknown;

  constructor(message: string, details: RayoSmsApiErrorDetails) {
    super(message);
    this.status = details.status;
    this.error = details.error;
    this.resultCode = details.resultCode;
    this.resultDescription = details.resultDescription;
    this.body = details.body;
  }
}

/**
 * No response arrived: the network failed, the host could not be reached, or the request timed out
 * (see {@link RayoSmsTimeoutError}). The original error is in `cause`.
 *
 * A request that failed this way may still have reached the API. Before sending an SMS again, look
 * it up by the `clientRequestId` you sent with it, so that the recipient does not get it twice.
 */
export class RayoSmsConnectionError extends RayoSmsError {
  override name = "RayoSmsConnectionError";
}

/** The API did not answer within the client's `timeoutMs`. */
export class RayoSmsTimeoutError extends RayoSmsConnectionError {
  override name = "RayoSmsTimeoutError";
}

/**
 * A delivery status callback failed its check: the signature header or the `Date` header is
 * missing, the signature does not match any signing secret, the `Date` is too far from now, or the
 * request is not a `POST`.
 * Answer such a request with `401` and ignore its payload.
 */
export class RayoSmsSignatureError extends RayoSmsError {
  override name = "RayoSmsSignatureError";
}
