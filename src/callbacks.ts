import { DELIVERY_STATUSES } from "./check-status.ts";
import { RayoSmsInvalidArgumentError, RayoSmsSignatureError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import { isRecord } from "./is-record.ts";

/**
 * A delivery status update, as the API sends it to your callback URL: the outgoing SMS
 * (`internalSmsOutDeliveryId`, the `id` of a listed message), the request that sent it
 * (`smsServerRequestId`, and `clientRequestId` when you gave one), and its new `status`.
 * `errorDescription` is there only when the API recorded one. For a number that the API can't send to,
 * `status` is `failure`, and `mobileNumber` is the one you gave, without spaces and punctuation.
 *
 * `senderId` is the label that the SMS was sent from, as you gave it in `fromLabel`. To find its
 * `SenderId`, compare it with the `label`, not with the `id`, and ignore the letter case, as the API
 * does.
 *
 * The API leaves out every blank value. `smsServerRequestId` is typed as always there, but it is
 * missing for an SMS sent before June 2016 (whose listed message has `smsServerRequestId: null`):
 * check it before you use it, if your account is that old. `parseDeliveryStatusCallback()` checks
 * only `internalSmsOutDeliveryId` and `status`.
 */
export type DeliveryStatusCallback = components["schemas"]["DeliveryStatusCallback"];

/** How far, in seconds, a callback's `Date` may be from now, unless `maxAgeSeconds` says otherwise. */
export const DEFAULT_CALLBACK_MAX_AGE_SECONDS = 300;

/** The signing secrets and checks that apply to every callback. */
interface CallbackCheckOptions {
  /**
   * The signing secret of the callback that has this URL, from its page in
   * **Advanced → Settings → Callbacks** in the web application: every callback has its own. Give an
   * array to accept the secrets of two callbacks with the same URL, for example while you move from
   * one to the other to change the secret.
   */
  signingSecret: string | readonly string[];
  /**
   * How far, in seconds, the callback's `Date` header may be from now, before or after, so that a
   * recorded callback cannot be replayed later. Defaults to 300; `null` turns the check off.
   */
  maxAgeSeconds?: number | null | undefined;
}

/** The parts of a callback request that its signature covers. */
export interface CallbackSignatureParts extends CallbackCheckOptions {
  /** The value of the request's signature header. */
  signature: string | null | undefined;
  /** The request's `Content-Type` header. */
  contentType?: string | null | undefined;
  /**
   * The request's path, without the query string, as it appears in your callback URL. When the URL
   * has no path, give `/` or an empty string: both are checked as `/`, which the API signs.
   */
  path: string;
  /** The request's raw body. */
  payload: string;
  /** The request's `Date` header. */
  date: string | null | undefined;
}

/** The settings of {@link verifyDeliveryStatusCallback}. */
export interface VerifyDeliveryStatusCallbackOptions extends CallbackCheckOptions {
  /**
   * The name of the header that holds the signature, as your brand's API documentation gives it
   * (`X-...-Signature`).
   */
  signatureHeader: string;
}

/**
 * Checks that a delivery status callback comes from the API, and returns its payload. Every
 * callback is a `POST` with a JSON body, so a request with another method is rejected. Use it in a
 * handler that receives a web-standard `Request`, such as a Next.js route handler, Hono, Deno, Bun
 * or Cloudflare Workers.
 *
 * ```ts
 * export async function POST(request: Request): Promise<Response> {
 *   try {
 *     const update = await verifyDeliveryStatusCallback(request, {
 *       signingSecret: process.env.SMS_CALLBACK_SIGNING_SECRET,
 *       signatureHeader: "X-...-Signature",
 *     });
 *     await recordDeliveryStatus(update.internalSmsOutDeliveryId, update.status);
 *     return new Response(null, { status: 204 });
 *   } catch (error) {
 *     if (error instanceof RayoSmsSignatureError) return new Response(null, { status: 401 });
 *     throw error;
 *   }
 * }
 * ```
 *
 * It reads the request's body. The path it checks is the one in `request.url`: when a proxy
 * rewrites the path, use {@link verifyCallbackSignature} with the path of your callback URL.
 *
 * @throws {RayoSmsSignatureError} The signature or the `Date` header is missing or wrong, or the
 *   request is not a `POST`.
 * @throws {RayoSmsInvalidArgumentError} The options are malformed, or the signed payload is not a
 *   delivery status update.
 */
export async function verifyDeliveryStatusCallback(
  request: Request,
  options: VerifyDeliveryStatusCallbackOptions,
): Promise<DeliveryStatusCallback> {
  const settings: unknown = options;
  if (!isRecord(settings)) {
    throw new RayoSmsInvalidArgumentError("verifyDeliveryStatusCallback needs an options object.");
  }
  const { signatureHeader } = settings;
  if (typeof signatureHeader !== "string" || signatureHeader.trim() === "") {
    throw new RayoSmsInvalidArgumentError("The 'signatureHeader' option is required.");
  }
  // Headers.get() throws a plain TypeError for a name that is not an HTTP token.
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(signatureHeader.trim())) {
    throw new RayoSmsInvalidArgumentError(
      "The 'signatureHeader' option must be a header name only, such as X-...-Signature.",
    );
  }
  // Checked before the body is read, so that a configuration error leaves the request readable.
  toSigningSecrets(options.signingSecret);
  toMaxAgeMs(options.maxAgeSeconds);
  if (request.method !== "POST") throw new RayoSmsSignatureError("The callback is not a POST.");
  const payload = await request.text();
  const failure = await signatureFailure({
    signingSecret: options.signingSecret,
    maxAgeSeconds: options.maxAgeSeconds,
    signature: request.headers.get(signatureHeader.trim()),
    contentType: request.headers.get("Content-Type"),
    path: new URL(request.url).pathname,
    payload,
    date: request.headers.get("Date"),
  });
  if (failure !== undefined) throw new RayoSmsSignatureError(failure);
  return parseDeliveryStatusCallback(payload);
}

/**
 * Checks the signature of a callback from its parts, for frameworks that do not give you a
 * web-standard `Request`, such as Express. The payload must be the raw body, as it arrived: a JSON
 * body parsed and serialized again may no longer match its signature.
 *
 * ```ts
 * app.post("/sms/callback", express.raw({ type: "application/json" }), async (req, res) => {
 *   const valid = await verifyCallbackSignature({
 *     signingSecret: process.env.SMS_CALLBACK_SIGNING_SECRET,
 *     signature: req.get("X-...-Signature"),
 *     contentType: req.get("Content-Type"),
 *     path: new URL(req.originalUrl, "http://localhost").pathname,
 *     payload: req.body.toString("utf8"),
 *     date: req.get("Date"),
 *   });
 *   if (!valid) return res.sendStatus(401);
 *   const update = parseDeliveryStatusCallback(req.body.toString("utf8"));
 *   // ...
 * });
 * ```
 *
 * @returns Whether the signature matches one of the signing secrets and the `Date` is recent.
 * @throws {RayoSmsInvalidArgumentError} The signing secret or another part is malformed.
 */
export async function verifyCallbackSignature(parts: CallbackSignatureParts): Promise<boolean> {
  return (await signatureFailure(parts)) === undefined;
}

/**
 * Reads a delivery status update from a callback's payload, its raw JSON body. Check its signature
 * first, with {@link verifyCallbackSignature}.
 *
 * @throws {RayoSmsInvalidArgumentError} The payload is not a delivery status update: it has no
 *   `internalSmsOutDeliveryId`, an unknown `status`, or a value that is not a string.
 */
export function parseDeliveryStatusCallback(payload: string): DeliveryStatusCallback {
  if (typeof payload !== "string") {
    throw new RayoSmsInvalidArgumentError("The payload must be a string.");
  }
  let data: unknown;
  try {
    data = JSON.parse(payload) as unknown;
  } catch {
    throw new RayoSmsInvalidArgumentError("The callback's body is not JSON.");
  }

  if (!isRecord(data) || !Object.values(data).every((value) => typeof value === "string")) {
    throw new RayoSmsInvalidArgumentError(
      "The callback's payload must be an object of string values.",
    );
  }
  if (data.internalSmsOutDeliveryId === undefined || data.internalSmsOutDeliveryId === "") {
    throw new RayoSmsInvalidArgumentError("The callback has no 'internalSmsOutDeliveryId'.");
  }
  const statuses: readonly unknown[] = DELIVERY_STATUSES;
  if (!statuses.includes(data.status)) {
    throw new RayoSmsInvalidArgumentError(
      `The callback's 'status' must be one of ${DELIVERY_STATUSES.join(", ")}.`,
    );
  }
  return data as DeliveryStatusCallback;
}

/** Why a callback's signature does not hold, or undefined when it does. */
async function signatureFailure(parts: CallbackSignatureParts): Promise<string | undefined> {
  const input: unknown = parts;
  if (!isRecord(input)) {
    throw new RayoSmsInvalidArgumentError("verifyCallbackSignature needs an object of parts.");
  }
  const secrets = toSigningSecrets(parts.signingSecret);
  const maxAgeMs = toMaxAgeMs(parts.maxAgeSeconds);
  const { signature, contentType, path, payload, date } = parts;
  for (const [name, value] of Object.entries({ path, payload })) {
    if (typeof value !== "string") {
      throw new RayoSmsInvalidArgumentError(`The '${name}' part must be a string.`);
    }
  }
  if (typeof signature !== "string" || signature.trim() === "") {
    return "The callback has no signature.";
  }
  if (typeof date !== "string" || date.trim() === "") return "The callback has no Date header.";
  if (maxAgeMs !== undefined) {
    const sentAt = Date.parse(date);
    if (Number.isNaN(sentAt)) return "The callback's Date header is not a date.";
    if (Math.abs(Date.now() - sentAt) > maxAgeMs) {
      return "The callback's Date header is too far from now: check your server's clock, or maxAgeSeconds.";
    }
  }
  const signatureBytes = fromHex(signature.trim());
  if (signatureBytes === undefined) return "The callback's signature is not a SHA-256 hex digest.";

  // Some URL parsers give "" for a callback URL without a path, for which the API signs "/".
  const signedPath = path === "" ? "/" : path;
  const signed = ["post", contentType ?? "", signedPath, payload, date].join(",");
  const data = new TextEncoder().encode(signed);
  for (const secret of secrets) {
    if (await verifyHmac(secret, signatureBytes, data)) return undefined;
  }
  return "The callback's signature does not match the signing secret.";
}

function toSigningSecrets(value: unknown): string[] {
  const secrets: unknown[] = Array.isArray(value) ? value : [value];
  if (
    secrets.length === 0 ||
    !secrets.every((secret) => typeof secret === "string" && secret.trim() !== "")
  ) {
    throw new RayoSmsInvalidArgumentError(
      "The 'signingSecret' option must be a non-empty string, or a list of them.",
    );
  }
  return secrets as string[];
}

function toMaxAgeMs(value: unknown): number | undefined {
  if (value === null) return undefined;
  if (value === undefined) return DEFAULT_CALLBACK_MAX_AGE_SECONDS * 1000;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RayoSmsInvalidArgumentError(
      "The 'maxAgeSeconds' option must be a positive number of seconds, or null.",
    );
  }
  return value * 1000;
}

/** The bytes of a SHA-256 hex digest, or undefined when it is not one. */
function fromHex(hex: string): Uint8Array<ArrayBuffer> | undefined {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return undefined;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/** Whether `signature` is the HMAC-SHA256 of `data` with `secret`, compared in constant time. */
async function verifyHmac(
  secret: string,
  signature: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const { subtle } = globalThis.crypto;
  const key = await subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return subtle.verify("HMAC", key, signature, data);
}
