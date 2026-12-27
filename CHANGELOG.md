# Changelog

All notable changes to the Rayo SMS TypeScript SDK are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each release sets `version` in `package.json` and
is tagged in git (e.g. `v1.0.0`).

## [Unreleased]

## [0.5.0] - 2026-12-27

### Added

- List the sender ids registered in your account with `listSenderIds()` (`GET /v1/sender_ids`), one page at a time, or
  loop over every one with `for await (const senderId of client.senderIds(query))`. The `label` of a sender id is what
  `sendSms()` takes as `fromLabel`. With `usable: true`, you get only the ones that you can send an SMS from, which are
  active and confirmed.

## [0.4.0] - 2026-12-27

### Added

- Preview an SMS before you send it with `previewSms()` (`POST /v1/preview_sms`): the parts it needs, its encoding and
  the credits it costs for one recipient, priced for the country of `toMobileNumber` or, without one, of your account.
  Nothing is sent and no credits are used. Like the read requests, it is retried automatically. The SDK rejects any other
  field, such as `toGroup`, with `RayoSmsInvalidArgumentError`.

### Changed

- **The API now tells you about the mobile numbers that it can't send to:** the ones that are too short or too long,
  which it used to ignore, and the ones that start with `+` or `00` without the country code of a supported country
  after it, which it used to change to a wrong number of your account's country. This applies to every version of the
  SDK, whose code for sending has not changed:
  - `sendSms()`, now or with a `schedule`, rejects with a `RayoSmsApiError` whose `status` is `422` when there is no
    `toGroup` and none of the numbers is valid. It used to succeed. `resultDescription` has the numbers and the reasons.
  - When another number is valid, or there is a `toGroup`, `sendSms()` succeeds as before. Each number that the API can't
    send to now gets an SMS with the status `failure`, which costs no credits, in `checkStatus()`, `listMessages()` and
    the delivery status callback.
  - So `failure` no longer means only that every attempt to send the SMS failed, and the `mobileNumber` of such an SMS is
    as you gave it, without spaces and punctuation: it can start with `+` or `00`.
- **Check what you log.** The `resultDescription`, the `message` and the `body` of a `RayoSmsApiError` can now contain
  recipients' mobile numbers, because the `422` for a `sendSms()` without any valid number names up to 10 of them. The
  README's example logs `status` and `error` instead.
- The README and the descriptions of the types say which numbers the API can't send to.

## [0.3.1] - 2026-12-25

The API now refuses an SMS or a schedule that it can't send as asked, where it used to answer with a success.

### Changed

- **The API now answers these calls with a `422`**, so they reject with a `RayoSmsApiError` whose `resultDescription` (or
  `error`, for `enableSchedule()`) gives the reason. They used to succeed. This applies to every version of the SDK, whose
  code has not changed:
  - `sendSms()` with a `schedule`, when any name in `toGroup` is not one of your groups. No schedule is created, not even
    for the groups that exist. An empty name in a string, as in `"VIP;;Newsletter"`, counts as unknown; in an array, the
    SDK skips it, as before.
  - `sendSms()` with a `schedule`, when the sender id in `fromLabel` is not active or not confirmed.
  - `sendSms()` with a `schedule`, when `smsBody` has more than 1000 characters.
  - `sendSms()`, now or with a `schedule`, when neither `toMobileNumber` nor `toGroup` has a recipient, such as a
    `toMobileNumber` of `";"` or with only letters. The SDK already rejected missing and blank recipients with
    `RayoSmsInvalidArgumentError`.
  - `enableSchedule()`, when the schedule's sender id is not active or not confirmed. The schedule stays `disabled`.
- The README and the descriptions of the types say what the API checks.

### Fixed

- The README and the description of `signingSecret` said to give your endpoint the new signing secret before the old one
  expires. That is not possible, because the API creates the new one only at that moment. The README now explains how to
  change a secret without rejecting updates, with a second callback. The SDK's code has not changed.
- The descriptions in the generated types name the web application's "Advanced" menu. They said "Actions", which doesn't
  exist.

## [0.3.0] - 2026-12-13

An account can now have several delivery status callbacks, each with its own id, URL and signing secret.

### Added

- Choose the callback that receives an SMS's delivery status with `callbackId` in `sendSms()`, for an SMS sent now or
  scheduled. Without it, the account's default callback is used, as before. It needs `callbackWhenProcessedFlag: true`.
  The API rejects an id that is not one of the account's callbacks with a `422`, and the SDK rejects a blank one with
  `RayoSmsInvalidArgumentError`.

### Changed

- The API now also takes spaces as separators in `toMobileNumber`, when the numbers have no spaces in them: a string
  such as `"306900000001 306900000002"`, which sent nothing until now, sends to both numbers and uses credits for both.
  Numbers without spaces, in an array or separated by `;` or `,`, work as before. Only the API and the documentation
  changed, not the SDK's code.

## [0.2.0] - 2026-12-13

The API now sends every delivery status callback as a `POST` with a JSON body, so the SDK no longer
supports `GET` callbacks.

### Changed

- **Breaking:** `parseDeliveryStatusCallback()` takes only the payload, and `CallbackSignatureParts` (the parts you
  give `verifyCallbackSignature()`) has no `method` any more. Remove both from your code: TypeScript reports them as
  errors, while JavaScript ignores them.
- `verifyDeliveryStatusCallback()` rejects a request that is not a `POST` with `RayoSmsSignatureError`.
- For a callback URL without a path, such as `https://<your-host>`, the signature is checked with the path `/`, which
  the API now signs, and no longer with an empty path too. `verifyCallbackSignature()` reads an empty `path` as `/`.

### Removed

- **Breaking:** support for `GET` callbacks in `verifyDeliveryStatusCallback()`, `verifyCallbackSignature()` and
  `parseDeliveryStatusCallback()`.
- **Breaking:** the generated types of the `GET` callback: `operations["receiveDeliveryStatusUpdateByGet"]`, the `get`
  of `webhooks["deliveryStatusUpdate"]`, and the `Callback...` entries of `components["parameters"]` that described its
  query string.

## [0.1.0] - 2026-12-07

The first release: the whole public API of the SMS Gateway.

### Added

- Check the delivery status of a request's SMS with `checkStatus()` (`GET /v1/check_status`), by
  `smsServerRequestId` or `clientRequestId`: one status per recipient of every request found, with
  `clientRequestId` `null` for a request sent without one. `DELIVERY_STATUSES`,
  `FINAL_DELIVERY_STATUSES` and `isFinalDeliveryStatus()` tell which statuses will not change any more.
- Check the account's balance with `getBalance()` (`GET /v1/balance_in_credits`).
- List the account's sent messages with `listMessages()` (`GET /v1/messages`), one page at a time, or loop over
  every one with `for await (const message of client.messages(query))`, which fetches the pages as it needs
  them. The query filters by date, delivery status, mobile number, `clientRequestId`, request and schedule,
  and can return each message's text.
- List the account's credit orders with `listSmsCreditSales()` (`GET /v1/sms_credit_sales`), or loop over
  every one with `smsCreditSales()`.
- Delete, disable and enable a schedule with `deleteSchedule()` (`DELETE /v1/sms_request_schedules/{id}`),
  `disableSchedule()` and `enableSchedule()` (`PUT .../disable` and `.../enable`), by the `smsRequestScheduleId`
  that `sendSms()` returned. Disabling and enabling return the schedule's new state. These calls are never
  retried automatically.
- Verify delivery status callbacks with `verifyDeliveryStatusCallback()`, which checks a web-standard
  `Request` and returns its `DeliveryStatusCallback`, or with `verifyCallbackSignature()` and
  `parseDeliveryStatusCallback()` for frameworks such as Express. The HMAC-SHA256 signature is checked with
  Web Crypto, in constant time, against one or more signing secrets, and a `Date` header more than
  `maxAgeSeconds` (300 by default) from now is rejected. A failed check throws `RayoSmsSignatureError`.
- Read requests are retried after a connection error, a timeout, `429` or a `5xx`: twice by default
  (`maxRetries`, from 0 to 10), waiting longer each time or as long as `Retry-After` asks, up to a
  minute. Sends are never retried.
- `RayoSmsClient`, configured with your API key and the API base URL (`/v1` is added when missing), with an optional
  `timeoutMs` (10 seconds by default) and a custom `fetch`.
- Send an SMS now or schedule it with `sendSms()` (`POST /v1/send_sms`): to mobile numbers and contact groups, given
  as strings or arrays, with `clientRequestId`, `callbackWhenProcessedFlag`, `simulateSendFlag` and a one-off or
  recurring `schedule`. Date-times are a `Date` or an RFC 3339 string with an offset. The input is checked before
  anything is sent, and a send is never retried automatically, so the SDK itself never sends an SMS twice.
- Errors: `RayoSmsError`, and its subclasses `RayoSmsInvalidArgumentError`, `RayoSmsApiError` (with `status`,
  `error`, `resultCode`, `resultDescription` and `body`), `RayoSmsConnectionError` and `RayoSmsTimeoutError`.
- Every call takes an optional `AbortSignal`.
- The API's request, response and delivery status callback types, generated from its OpenAPI spec and exported as
  `paths`, `operations`, `components` and `webhooks`.

[Unreleased]: https://github.com/Rayo-SMS/rayo-sms-typescript-sdk/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/Rayo-SMS/rayo-sms-typescript-sdk/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Rayo-SMS/rayo-sms-typescript-sdk/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/Rayo-SMS/rayo-sms-typescript-sdk/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/Rayo-SMS/rayo-sms-typescript-sdk/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Rayo-SMS/rayo-sms-typescript-sdk/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Rayo-SMS/rayo-sms-typescript-sdk/releases/tag/v0.1.0
