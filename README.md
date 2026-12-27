# Rayo SMS TypeScript SDK

Official TypeScript and JavaScript SDK for the Rayo SMS Gateway API.

Send an SMS now or schedule it, once or repeatedly; preview how many parts it needs and what it costs;
delete, disable and enable a schedule; check an SMS's delivery status and your balance; list your sent
messages, credit orders and sender ids; and verify the delivery status callbacks the API sends you.

> **Version 0.x.** The SDK covers the whole public API, but until 1.0 a minor version (0.2, 0.3...)
> may still change its interface. Every change is listed in the [changelog](CHANGELOG.md).

- **One package for JavaScript and TypeScript.** Written in TypeScript and published as compiled
  JavaScript with its type definitions: no separate `@types` package.
- **ESM and CommonJS.** Both `import` and `require` work.
- **No runtime dependencies.** It uses the built-in `fetch`, so it runs on Node.js 22 or later, Bun,
  Deno and serverless or edge runtimes.
- **Types generated from the API's OpenAPI spec**, so the SDK cannot drift from the API.
- **Every brand.** You give the client the API base URL (`https://<base-url>`) of the brand you
  have an account with.

## Server-side only

The SDK authenticates with your account's API key, which acts as your whole account. Use it only on
a server or in a serverless function, and never ship the key to a browser or a mobile app.

## Installation

```bash
npm install @rayo-sms/sdk
```

Or `pnpm add @rayo-sms/sdk`, `yarn add @rayo-sms/sdk` or `bun add @rayo-sms/sdk`. Versions published
from this repository's release workflow carry an
[npm provenance](https://docs.npmjs.com/generating-provenance-statements) statement that links them
to the commit they were built from.

## Quick start

Create a client with your API key (from **Advanced → Settings** in the web application) and the API
base URL. Create it once and reuse it.

```ts
import { RayoSmsClient } from "@rayo-sms/sdk";

const client = new RayoSmsClient({
  apiKey: process.env.SMS_API_KEY!,
  baseUrl: "https://<base-url>",
});

const { smsServerRequestId } = await client.sendSms({
  fromLabel: "MYBRAND",
  toMobileNumber: "306900000001",
  smsBody: "Your order has shipped.",
  clientRequestId: "order-1001",
  simulateSendFlag: true, // Remove to really send: simulated SMS use no credits.
});
```

CommonJS works the same way: `const { RayoSmsClient } = require("@rayo-sms/sdk");`.

| Option       | Description                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiKey`     | Required. Your API key. A leading `Bearer ` is ignored.                                                                                                                      |
| `baseUrl`    | Required. `https://<base-url>`, with or without the `/v1` path. Plain `http` only for local development hosts (`localhost`, `*.localhost`, `*.test`, `127.0.0.1`, `[::1]`).  |
| `timeoutMs`  | How long to wait for each response, in milliseconds, up to `2147483647` (about 24.8 days). Defaults to `10000`.                                                              |
| `fetch`      | A `fetch` to use instead of the runtime's, for example to go through a proxy.                                                                                                |
| `maxRetries` | How many times to retry a read request or a preview that failed with a connection error, a timeout, `429` or a `5xx`: `0` to `10`. Defaults to `2`. Sends are never retried. |

## Sending an SMS (`POST /v1/send_sms`)

```ts
const result = await client.sendSms({
  fromLabel: "MYBRAND",
  toMobileNumber: ["306900000001", "306900000002"], // or "306900000001;306900000002"
  toGroup: "VIP Customers", // a contact group of your account, instead of or as well as numbers
  smsBody: "Our sale starts tomorrow.",
  clientRequestId: "campaign-42",
  callbackWhenProcessedFlag: true,
});
```

| Field                       | Description                                                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fromLabel`                 | Required. The `label` of one of the sender ids registered in your account. It must be active and confirmed: see [Listing sender ids](#listing-sender-ids-get-v1sender_ids).                                                     |
| `smsBody`                   | Required. The message text, sent exactly as given: at most 1000 characters.                                                                                                                                                     |
| `toMobileNumber`            | Mobile numbers in international format, without `+` or `00`: one, several separated by `;` or `,`, or an array. The API also takes new lines and spaces as separators, but spaces only when the numbers have no spaces in them. |
| `toGroup`                   | Names of your contact groups: one, several separated by `;`, or an array. Give it, `toMobileNumber`, or both. Each name must be one of your groups.                                                                             |
| `clientRequestId`           | Your own reference, such as an order id. The API returns it in responses, callbacks and status checks.                                                                                                                          |
| `callbackWhenProcessedFlag` | `true` to receive delivery status callbacks. You need an enabled callback in your account.                                                                                                                                      |
| `callbackId`                | The id of the callback that receives them, when it is not your account's default one: see [Choosing a callback](#choosing-a-callback).                                                                                          |
| `simulateSendFlag`          | `true` to test: nothing is delivered and no credits are used.                                                                                                                                                                   |
| `schedule`                  | Send later, once or repeatedly: see below.                                                                                                                                                                                      |

The API answers with a `422`, which is a `RayoSmsApiError`, and sends nothing when:

- the sender id is not one of yours, not active or not confirmed;
- the text has more than 1000 characters;
- any of the groups is not one of yours: nothing is sent to the other groups either;
- `callbackId` is not the id of one of your callbacks;
- there is no recipient, for example when `toMobileNumber` has only separators;
- there is no `toGroup`, and the API can't send to any of the numbers in `toMobileNumber`.
  `resultDescription` names the numbers, up to 10 of them, with the reasons.

The API can't send to a mobile number that:

- starts with `+` or `00`, without the country code of a supported country after it. This includes a
  national number with a `+` by mistake;
- or is too short or too long, counting its country code. The API adds the country code of your account
  to a number that doesn't have one.

When there is a `toGroup`, or another number is valid, such a number doesn't stop the rest. The API
accepts the request, sends to the others, and records an SMS with the status `failure`, which costs no
credits, for each number that it can't send to. `checkStatus()`, `listMessages()` and the delivery status
callback report it, with a `mobileNumber` that is as you gave it, without spaces and punctuation, so it
can start with `+` or `00`. In the last two, `errorDescription` has the reason.

The SDK itself rejects a request without a `fromLabel`, an `smsBody` or any recipient before sending
it: see [Errors](#errors).

`sendSms()` returns the API's result:

```ts
{
  username: "user1",
  resultCode: "1",
  resultDescription: "SUCCESS",
  clientRequestId: "campaign-42",
  smsServerRequestId: "cc479845-0f15-4ae7-b645-6ef6489868c1", // null when scheduled
  smsRequestScheduleId: null, // the schedule's id when scheduled
}
```

## Previewing the cost of an SMS (`POST /v1/preview_sms`)

Find out how many parts a text needs, and how many credits it costs for one recipient, before you send
it. Nothing is sent or stored, and no credits are used:

```ts
const preview = await client.previewSms({
  smsBody: "Your order has shipped.",
  toMobileNumber: "306900000001", // optional: its country sets the price
});
```

```ts
{
  requestId: "7d6939ec-7213-4bf9-9b41-2902b54cfa71",
  destinationCountry: "GR", // the country of the price
  encoding: "gsm", // or "unicode"
  characters: 23,
  parts: 1,
  creditsPerPart: 1,
  credits: 1, // parts × creditsPerPart, for one recipient
}
```

Without `toMobileNumber`, the price is the one for the country of your account. Give one number at most:
the API answers with a `422` to a list, and to a number that `sendSms()` can't send to. The SDK rejects
any other field, such as `toGroup`, before it calls the API, so give it only these two and not a whole
`sendSms()` request.

| `encoding` | When                                                                                    | One part             | More parts          |
| ---------- | --------------------------------------------------------------------------------------- | -------------------- | ------------------- |
| `gsm`      | Every character is in the GSM alphabet or can be converted to it, as Greek letters can. | Up to 160 characters | 153 characters each |
| `unicode`  | Any other character, such as an emoji, makes the whole SMS Unicode.                     | Up to 70 characters  | 67 characters each  |

- `characters` can differ from the length of your text. In `gsm`, each of `^ { } \ [ ~ ] | €` counts as
  2; in `unicode`, most emojis count as 2 or more.
- In a text of more than 70 characters, the API removes the accents of Greek letters and the quotes `«`
  and `»`, and replaces a few other characters with similar ones, so that it needs fewer parts.
- In a `gsm` SMS, small Greek letters arrive as capitals.
- Sending the same text costs what the preview says, unless prices change in the meantime. In the rare
  case that the mobile network operators count the parts differently, you pay for the parts that were
  used.

## Scheduling an SMS

Give a `schedule` to send later. Date-times are a `Date`, or an RFC 3339 string with an offset (`Z`
or `+hh:mm`), such as `2026-12-31T09:30:00+02:00`. A string without an offset is rejected, because
the API could not tell which time you mean.

The API checks the sender id, the recipients and the text when you create the schedule, as it does for
an SMS sent now. If it answers with a `422`, no schedule was created. If it can't send to some of the
numbers, they get a `failure` every time the schedule runs.

Once, at least five minutes from now:

```ts
const { smsRequestScheduleId } = await client.sendSms({
  fromLabel: "MYBRAND",
  toMobileNumber: "306900000001",
  smsBody: "Reminder: your appointment is tomorrow at 10:00.",
  schedule: { type: "one_off", startsAt: new Date(Date.now() + 2 * 60 * 60 * 1000) },
});
```

Repeatedly, with a `cron(...)` or `rate(...)` expression read in an IANA time zone, optionally
until `endsAt`:

```ts
await client.sendSms({
  fromLabel: "MYBRAND",
  toGroup: "Newsletter",
  smsBody: "This week's offers are in the app.",
  schedule: {
    type: "recurring",
    expression: "cron(0 9 ? * MON *)", // every Monday at 09:00
    timezone: "Europe/Athens",
    startsAt: "2026-12-07T09:00:00+02:00",
    endsAt: "2027-03-01T00:00:00+02:00",
  },
});
```

## Deleting, disabling and enabling a schedule

A schedule is found by the `smsRequestScheduleId` that `sendSms()` returned, or that a listed
message has. The API cannot list or show schedules.

```ts
await client.disableSchedule(smsRequestScheduleId); // sends nothing until enabled again
const { smsRequestScheduleState } = await client.enableSchedule(smsRequestScheduleId);
await client.deleteSchedule(smsRequestScheduleId);
```

| Method              | Endpoint                                     | Accepted when                                                                                                                                                                   |
| ------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deleteSchedule()`  | `DELETE /v1/sms_request_schedules/{id}`      | The schedule has not sent any SMS yet. Once it has, disable it instead, so that its messages keep their schedule.                                                               |
| `disableSchedule()` | `PUT /v1/sms_request_schedules/{id}/disable` | The schedule is `active`.                                                                                                                                                       |
| `enableSchedule()`  | `PUT /v1/sms_request_schedules/{id}/enable`  | The schedule is `disabled`, is not a one-off past its time, its sender id is active and confirmed, and your company details (if your account has to submit them) are confirmed. |

`disableSchedule()` and `enableSchedule()` return the state of the schedule afterwards: `disabled`,
or `active`, or `expired` for a schedule whose end has passed meanwhile. A schedule your account does
not have is a `404`, and a refusal is a `422` whose `error` says why. See [Retries](#retries) for
what to do when a call fails.

## Checking delivery status (`GET /v1/check_status`)

Look a request up by the `smsServerRequestId` that `sendSms()` returned, or by the `clientRequestId`
you sent it with, exactly as you sent it (the SDK doesn't trim it). Give one of the two: the SDK
rejects both, so it is clear which one is used. You get one status per recipient:

```ts
import { isFinalDeliveryStatus } from "@rayo-sms/sdk";

const statuses = await client.checkStatus({ clientRequestId: "order-1001" });
// [{ smsServerRequestId, clientRequestId, internalSmsOutDeliveryId, mobileNumber, status }]

for (const { mobileNumber, status } of statuses) {
  console.log(mobileNumber, status, isFinalDeliveryStatus(status) ? "final" : "may still change");
}
```

| Status               | Meaning                                                                                                                    | Final |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----- |
| `new`, `temp_locked` | Accepted, not yet sent.                                                                                                    | No    |
| `error`              | A temporary error: the SMS will be tried again.                                                                            | No    |
| `sent`               | Sent out, waiting for the delivery report.                                                                                 | No    |
| `delivered`          | Delivered to the handset.                                                                                                  | Yes   |
| `not_delivered`      | Sent out, but not delivered.                                                                                               | Yes   |
| `unknown_delivery`   | Sent out, but whether it was delivered is unknown.                                                                         | Yes   |
| `failure`            | Every attempt to send it failed, or none was made, because the mobile number is not valid or its country is not supported. | Yes   |
| `processing_error`   | It could not be processed and was not sent.                                                                                | Yes   |

`DELIVERY_STATUSES` and `FINAL_DELIVERY_STATUSES` list them.

- A `clientRequestId` doesn't have to be unique. If you sent more than one request with it (e.g. a
  resend, or each run of a recurring schedule), you get the SMS of all of them; tell them apart by
  `smsServerRequestId`.
- `clientRequestId` is `null` for a request sent without one.
- When no SMS is found, `checkStatus()` rejects with a `RayoSmsApiError` whose `status` is `404`. That
  doesn't always mean the id is wrong: the API creates a request's SMS moments after accepting it, and
  a scheduled SMS has none until the schedule sends it, so try again later. It stays `404` for good
  when the request produced no SMS, e.g. its group has no contacts, or the same message had already been
  sent to the recipients recently.

To be told about status changes instead of asking, set `callbackWhenProcessedFlag` when sending and
receive the delivery status callbacks at a callback URL of your account: see
[Receiving delivery status callbacks](#receiving-delivery-status-callbacks).

## Checking the balance (`GET /v1/balance_in_credits`)

```ts
const { balance } = await client.getBalance();
if (balance.credits < 100) console.warn("Fewer than 100 credits left");
```

## Listing messages (`GET /v1/messages`)

List the SMS your account sent, with their delivery status. Loop over every message that matches
the query with `for await`; the client fetches the pages one at a time, only as the loop needs them,
and stopping the loop early fetches no further page:

```ts
for await (const message of client.messages({
  dateFrom: "2026-12-01T00:00:00+02:00",
  status: ["not_delivered", "failure"],
})) {
  console.log(message.mobileNumber, message.status, message.errorDescription);
}
```

Or get one page at a time with `listMessages()`, and pass its `pagination.nextCursor` as `cursor`,
with the same query, to get the next. `nextCursor` is `null` on the last page:

```ts
const query = { sort: "desc", limit: 100 } as const;
let page = await client.listMessages(query);
while (page.pagination.nextCursor !== null) {
  page = await client.listMessages({ ...query, cursor: page.pagination.nextCursor });
}
```

Every field of the query is optional:

| Field                  | Description                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `sort`                 | `asc` (the default) returns the oldest first, `desc` the newest.                                                 |
| `limit`                | The most messages in a page: `1` to `100`. Defaults to `25`.                                                     |
| `dateFrom`, `dateTo`   | Only messages created at or after `dateFrom` and before `dateTo`: a `Date` or an RFC 3339 string with an offset. |
| `status`               | Only messages in this delivery status, or in one of these.                                                       |
| `mobileNumber`         | Only messages to a mobile number that ends with these digits, optionally after a `+`.                            |
| `clientRequestId`      | Only messages sent with exactly this `clientRequestId`.                                                          |
| `smsServerRequestId`   | Only messages of this request, or of these requests (up to 100).                                                 |
| `smsRequestScheduleId` | Only messages sent by this schedule.                                                                             |
| `returnMessageContent` | `true` also returns each message's text, in `message`, and whether it has been masked, in `masked`.              |
| `cursor`               | The previous page's `pagination.nextCursor`.                                                                     |

A message's `id` is the `internalSmsOutDeliveryId` of `checkStatus()` and of the delivery status
callback. Every timestamp comes twice, in UTC (`createdAtUtc`) and in your account's time zone
(`createdAtInUserTimeZone`, with the page's `timeZone`).

A message's `senderId` is the label that it was sent from, not the `id` of a sender id: see
[Matching messages to sender ids](#matching-messages-to-sender-ids).

## Listing credit orders (`GET /v1/sms_credit_sales`)

The same way, with `smsCreditSales()` to loop over every order and `listSmsCreditSales()` for one
page of up to 25. The query takes `sort`, `dateFrom` and `dateTo` (when the order was sold) and
`cursor`:

```ts
let credits = 0;
for await (const sale of client.smsCreditSales({ dateFrom: new Date("2026-01-01T00:00:00Z") })) {
  credits += sale.numberOfCredits;
  console.log(sale.soldAtInUserTimeZone, sale.amountPaid, sale.currency, sale.paymentMethod);
}
```

## Listing sender ids (`GET /v1/sender_ids`)

List the sender ids registered in your account, for example to let your users choose the sender of an
SMS. With `usable: true`, you get only the ones that you can send from. Use `senderIds()` to loop over
every one, or `listSenderIds()` for one page:

```ts
const labels: string[] = [];
for await (const senderId of client.senderIds({ usable: true })) {
  labels.push(senderId.label); // what sendSms() takes as fromLabel
}
```

Every field of the query is optional:

| Field    | Description                                                                                                                 |
| -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `usable` | `true` returns only the sender ids that are active and confirmed, `false` only the others. Without it, you get all of them. |
| `sort`   | `asc` (the default) returns the oldest first, `desc` the newest, by when they were created.                                 |
| `limit`  | The most sender ids in a page: `1` to `100`. Defaults to `25`.                                                              |
| `cursor` | The previous page's `pagination.nextCursor`.                                                                                |

Each sender id has:

| Field                                     | Description                                                                                                                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                      | Its unique id. `sendSms()` doesn't take it: give it the `label`.                                                                                                                                         |
| `label`                                   | What the recipients see as the sender.                                                                                                                                                                   |
| `type`                                    | `mobile_number` when the `label` has only digits, optionally after a `+`. Otherwise, `text`.                                                                                                             |
| `usable`                                  | Whether you can send an SMS from it: `true` when it is `active` and its `confirmationState` is `confirmed`.                                                                                              |
| `active`                                  | `false` when it has been deactivated in the web application.                                                                                                                                             |
| `confirmationState`                       | `confirmed`, `pending_confirmation` or `expired`. A `mobile_number` has to be confirmed with the code that is sent to it, and expires when the code is not used in time. A `text` needs no confirmation. |
| `createdAtUtc`, `createdAtInUserTimeZone` | When it was created, in UTC and in your account's time zone.                                                                                                                                             |

### Matching messages to sender ids

The `senderId` of a listed message and of a delivery status callback is the label that the SMS was sent
from, as you gave it in `fromLabel`. Compare it with the `label` of a sender id, not with its `id`, and
ignore the letter case, as the API does: it accepts the `fromLabel` `MYSHOP` for the sender id
`MyShop`, and the `senderId` of that SMS is `MYSHOP`.

```ts
// senderIds: the sender ids you listed, in an array
const sender = senderIds.find(
  ({ label }) => label.toLowerCase() === message.senderId.toLowerCase(),
);
```

## Receiving delivery status callbacks

Add a callback, with the URL of your endpoint, in **Advanced → Settings → Callbacks**. When you send
an SMS with `callbackWhenProcessedFlag: true`, the API calls that URL each time the SMS's delivery
status changes. Every call is a `POST` with a JSON body, signed with the callback's signing secret.
Check the signature before you trust the update: anyone can call your URL.

The callback URL must be an `http://` or `https://` address that is reachable from the internet. The
API sends nothing to private or internal addresses, such as `localhost`, and doesn't follow
redirects, so give the final address of your endpoint.

### Choosing a callback

Your account can have several callbacks, for example one for each of your systems. Each has its own
id, URL and signing secret, and one of them is the default: it receives the updates of every SMS that
doesn't choose another. To choose one, give its id, from the same page, as `callbackId`:

```ts
await client.sendSms({
  fromLabel: "MYBRAND",
  toMobileNumber: "306900000001",
  smsBody: "Your order has shipped.",
  callbackWhenProcessedFlag: true, // without it, callbackId has no effect
  callbackId: "019b17c4-7c52-7d3a-9f5e-2b6a1c8d4e70",
});
```

- With a `schedule`, the choice applies to every SMS the schedule sends.
- An id that is not one of your callbacks is a `RayoSmsApiError` with `status` `422`, and no SMS is
  sent. The SDK rejects a blank id before sending anything.
- Leave `callbackId` out to use the default callback. `undefined` means the same, so check that the
  setting you read the id from is there.
- When the chosen callback is disabled, or deleted after you sent the request, the SMS is still sent
  but nobody receives its updates: they don't go to the default callback instead.

### Checking the signature

You need:

- **The signing secret** of the callback, from its page in **Advanced → Settings → Callbacks**. Keep it
  on the server, like the API key.
- **The name of the signature header**, `X-...-Signature`. It depends on your brand: your brand's API
  documentation gives it, under the delivery status callback.

With a web-standard `Request` (Next.js route handlers, Hono, Deno, Bun, Cloudflare Workers),
`verifyDeliveryStatusCallback()` checks the request and returns the update:

```ts
import { RayoSmsSignatureError, verifyDeliveryStatusCallback } from "@rayo-sms/sdk";

export async function POST(request: Request): Promise<Response> {
  try {
    const update = await verifyDeliveryStatusCallback(request, {
      signingSecret: process.env.SMS_CALLBACK_SIGNING_SECRET,
      signatureHeader: "X-...-Signature",
    });
    // update.internalSmsOutDeliveryId is the SMS (the `id` of a listed message),
    // update.clientRequestId your reference, if you gave one.
    await recordDeliveryStatus(update.internalSmsOutDeliveryId, update.status);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof RayoSmsSignatureError) return new Response(null, { status: 401 });
    throw error;
  }
}
```

With Express, or another framework without a `Request`, give `verifyCallbackSignature()` the parts
of the request, and read the update with `parseDeliveryStatusCallback()`. The signature covers the
**raw** body: keep it with `express.raw()`, because a body parsed and serialized again may differ
from the one that was signed.

```ts
import express from "express";
import { parseDeliveryStatusCallback, verifyCallbackSignature } from "@rayo-sms/sdk";

app.post("/sms/callback", express.raw({ type: "application/json" }), async (req, res) => {
  const body = req.body.toString("utf8");
  const valid = await verifyCallbackSignature({
    signingSecret: process.env.SMS_CALLBACK_SIGNING_SECRET,
    signature: req.get("X-...-Signature"),
    contentType: req.get("Content-Type"),
    path: new URL(req.originalUrl, "http://localhost").pathname,
    payload: body,
    date: req.get("Date"),
  });
  if (!valid) return res.sendStatus(401);

  const update = parseDeliveryStatusCallback(body);
  // ...
  res.sendStatus(204);
});
```

- **The path** is the one in your callback URL. If a proxy or a mount point changes it before your
  handler, pass the callback URL's path to `verifyCallbackSignature()`. When the URL has no path, an
  empty path is checked as `/`, which the API signs.
- **Replays.** A callback is rejected when its `Date` header is more than 5 minutes from your
  server's clock, before or after, so a recorded callback cannot be sent again later. Keep the clock
  in sync, set `maxAgeSeconds` to allow more, or set it to `null` to turn the check off.
- **Changing the signing secret** needs a second callback if you don't want to reject any updates: see
  [below](#changing-a-signing-secret).
- **The `senderId`** of an update is the label that the SMS was sent from, not the `id` of a sender id:
  see [Matching messages to sender ids](#matching-messages-to-sender-ids).
- An update can arrive more than once, and updates can arrive out of order: compare
  `lastStatusUpdatedTimestampUtc` before you overwrite a newer status with an older one.
- **A signed update the SDK cannot read**, such as one with a `status` newer than your SDK version,
  throws a `RayoSmsInvalidArgumentError` after the signature passed. Answer it with a `2xx` and log
  it, then upgrade the SDK: an error answer makes the API send the same update again until it gives
  up. Malformed options throw the same error, so log it where you will see it.

### Changing a signing secret

A callback has one signing secret at a time. When you replace it in the web application, the API
creates the new secret only when the old one expires, so you can't give it to your endpoint earlier.
The endpoint rejects every update from that moment until you deploy the new secret.

To change it without rejecting updates, use a second callback:

1. In **Advanced → Settings → Callbacks**, add a callback with the same URL. It gets its own signing
   secret.
2. Deploy your endpoint with both secrets: `signingSecret: [newSecret, oldSecret]`. An update is
   valid when its signature matches either of them.
3. Move to the new callback: make it the default one in the web application or, if you send a
   `callbackId`, send the new callback's id.
4. When you expect no more updates for the old callback, delete it and remove its secret from your
   endpoint. If a schedule chose the old callback with `callbackId`, keep both until the schedule
   ends.

## Errors

Every error the SDK throws is a `RayoSmsError`. Check the subclass to tell them apart:

| Error                         | When                                                                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RayoSmsInvalidArgumentError` | The SDK rejected the input before sending anything, e.g. a missing `fromLabel` or a date without offset.                                                         |
| `RayoSmsApiError`             | The API answered with an error: `status` (`401`, `404`, `422`, `5xx`, or `3xx` when `baseUrl` redirects), `error`, `resultCode`, `resultDescription` and `body`. |
| `RayoSmsConnectionError`      | No response arrived. The original error is its `cause`.                                                                                                          |
| `RayoSmsTimeoutError`         | A `RayoSmsConnectionError`: no response within `timeoutMs`.                                                                                                      |
| `RayoSmsSignatureError`       | A delivery status callback's signature or `Date` header is missing or wrong. Answer with `401`.                                                                  |

```ts
import { RayoSmsApiError, RayoSmsConnectionError } from "@rayo-sms/sdk";

try {
  await client.sendSms(request);
} catch (error) {
  if (error instanceof RayoSmsApiError && error.status === 422) {
    // Not resultDescription, message or body: they can contain mobile numbers.
    console.error("Rejected:", error.status, error.error);
  } else if (error instanceof RayoSmsConnectionError) {
    // The SMS may or may not have been accepted: see "Retries" below.
  } else {
    throw error;
  }
}
```

**Mobile numbers in errors.** The `resultDescription`, the `message` and the `body` of a
`RayoSmsApiError` can contain recipients' mobile numbers: when the API can't send to any of the numbers,
its answer names up to 10 of them. `resultDescription` has the details of what went wrong, so read it
while you develop, but keep all three out of your logs and your error tracker, which usually records the
`message` by itself.

### Retries

Read requests, such as `checkStatus()`, `getBalance()` and every page of a list, and `previewSms()`,
which changes nothing either, are retried automatically when they fail with a connection error, a
timeout, `429` or a `5xx`: twice by default (set `maxRetries` to change it). The client waits about
0.5 s before the first retry and twice as long before each further one, or as long as the API's
`Retry-After` header asks, up to a minute.

`sendSms()` is never retried. A send that timed out or failed with a `5xx` may still have been
accepted, and sending it again could deliver the SMS twice. Give every SMS a `clientRequestId`, and
before sending one again, look it up with `checkStatus({ clientRequestId })`. The API creates a
request's outgoing SMS moments after accepting it, so wait a little (a minute is plenty) before you
take a `404` to mean it was not accepted. A scheduled SMS stays `404` until the schedule sends it.

`deleteSchedule()`, `disableSchedule()` and `enableSchedule()` are never retried either. When a
response is lost after the API made the change, a second request is refused, and its error would hide
that the first one worked. A `5xx` and a `429` are temporary, and the change can be sent again; so can
one that failed with a `RayoSmsConnectionError`, which may or may not have made the change. When you
send it again, a `404` for a delete means the schedule is gone, and a `422` for a disable or enable
can mean that the first request worked, so the schedule is no longer in the state it needs. The
error's `error` gives the reason.

## Cancelling a call

Every method takes an optional `AbortSignal`. When it aborts, the call rejects with the signal's
reason:

```ts
await client.sendSms(request, { signal: AbortSignal.timeout(3_000) });
```

The signal given to `messages()`, `smsCreditSales()` or `senderIds()` cancels the whole loop, whichever
page it is on.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Notable changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
