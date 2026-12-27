import { RayoSmsApiError, RayoSmsInvalidArgumentError } from "./errors.ts";
import type { components } from "./generated/openapi.ts";
import { isRecord } from "./is-record.ts";
import { rejectUnknownFields } from "./pagination.ts";

type ApiPreviewSmsRequest = components["schemas"]["PreviewSmsRequest"];

const PREVIEW_FIELDS: readonly string[] = ["smsBody", "toMobileNumber"];

/**
 * The SMS that {@link RayoSmsClient.previewSms} counts and prices. The SDK rejects any other field,
 * such as `toGroup`, because the price would not be the one you expect.
 */
export interface PreviewSmsRequest {
  /** The message text: not blank, and at most 1000 characters. */
  smsBody: string;
  /**
   * One mobile number, whose country sets the price, in international format without `+` or `00`,
   * such as `306900000001`. Leave it out to get the price for the country of your account.
   *
   * The API rejects a list of numbers, and a number that `sendSms()` can't send to, with a `422`.
   */
  toMobileNumber?: string | undefined;
}

/**
 * How many parts an SMS needs, and what it costs for one recipient:
 *
 * - `encoding`: `gsm` when every character is in the GSM alphabet or can be converted to it, else
 *   `unicode`, which fits fewer characters in a part.
 * - `characters`: the characters that count towards the parts. It can differ from the length of your
 *   text, because some characters count as 2 and the API replaces a few in a long text.
 * - `credits`: `parts` times `creditsPerPart`, the price of one part in `destinationCountry`.
 */
export type PreviewSmsResult = components["schemas"]["PreviewSmsResponse"];

/** Checks the request and returns the body to send, as the API's OpenAPI spec defines it. */
export function toPreviewSmsBody(request: PreviewSmsRequest): ApiPreviewSmsRequest {
  const input: unknown = request;
  if (!isRecord(input)) {
    throw new RayoSmsInvalidArgumentError("previewSms() needs a request object.");
  }
  rejectUnknownFields(input, PREVIEW_FIELDS, "preview");
  const { smsBody, toMobileNumber } = input;
  if (typeof smsBody !== "string" || smsBody.trim() === "") {
    throw new RayoSmsInvalidArgumentError("The 'smsBody' field is required.");
  }
  if (toMobileNumber === undefined || toMobileNumber === null) return { smsBody };
  // A blank number is a mistake: without a number, the price could be the one of another country.
  if (typeof toMobileNumber !== "string" || toMobileNumber.trim() === "") {
    throw new RayoSmsInvalidArgumentError(
      "The 'toMobileNumber' field must be one mobile number, as a string. Leave it out to use the country of your account.",
    );
  }
  return { smsBody, toMobileNumber: toMobileNumber.trim() };
}

/** Returns the preview in a preview_sms response, or throws if it has no parts or credits. */
export function toPreviewSmsResult(status: number, data: unknown): PreviewSmsResult {
  if (isRecord(data) && typeof data.parts === "number" && typeof data.credits === "number") {
    return data as PreviewSmsResult;
  }
  throw new RayoSmsApiError(
    `The API answered HTTP ${String(status)} with a body that is not a preview of an SMS.`,
    { status, body: data },
  );
}
