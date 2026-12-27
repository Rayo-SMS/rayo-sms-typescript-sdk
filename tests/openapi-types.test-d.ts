import { describe, expectTypeOf, it } from "vitest";
import type {
  DeleteScheduleResult,
  DeliveryStatus,
  DeliveryStatusCallback,
  Message,
  MessagesPage,
  PreviewSmsResult,
  ScheduleState,
  ScheduleStateChangeResult,
  SenderId,
  SenderIdsPage,
  SmsCreditSale,
  SmsDeliveryStatus,
  components,
  paths,
  webhooks,
} from "../src/index.ts";

type SendSmsRequest = components["schemas"]["SendSmsRequest"];

describe("generated OpenAPI types", () => {
  it("describe the send SMS request", () => {
    expectTypeOf<SendSmsRequest["fromLabel"]>().toEqualTypeOf<string>();
    expectTypeOf<SendSmsRequest["smsBody"]>().toEqualTypeOf<string>();
    expectTypeOf<SendSmsRequest>().toHaveProperty("toMobileNumber");
    expectTypeOf<SendSmsRequest>().toHaveProperty("clientRequestId");
    expectTypeOf<SendSmsRequest>().toHaveProperty("simulateSendFlag");
    expectTypeOf<SendSmsRequest["callbackId"]>().toEqualTypeOf<string | undefined>();
  });

  it("cover every endpoint the SDK will call", () => {
    expectTypeOf<paths>().toHaveProperty("/v1/send_sms");
    expectTypeOf<paths>().toHaveProperty("/v1/preview_sms");
    expectTypeOf<paths>().toHaveProperty("/v1/check_status");
    expectTypeOf<paths>().toHaveProperty("/v1/balance_in_credits");
    expectTypeOf<paths>().toHaveProperty("/v1/messages");
    expectTypeOf<paths>().toHaveProperty("/v1/sms_credit_sales");
    expectTypeOf<paths>().toHaveProperty("/v1/sender_ids");
    expectTypeOf<paths>().toHaveProperty("/v1/sms_request_schedules/{id}");
    expectTypeOf<paths>().toHaveProperty("/v1/sms_request_schedules/{id}/disable");
    expectTypeOf<paths>().toHaveProperty("/v1/sms_request_schedules/{id}/enable");
  });

  it("describe the preview of an SMS", () => {
    expectTypeOf<PreviewSmsResult["encoding"]>().toEqualTypeOf<"gsm" | "unicode">();
    expectTypeOf<PreviewSmsResult["parts"]>().toEqualTypeOf<number>();
    expectTypeOf<PreviewSmsResult["credits"]>().toEqualTypeOf<number>();
  });

  it("let a status's clientRequestId be null", () => {
    expectTypeOf<SmsDeliveryStatus["clientRequestId"]>().toEqualTypeOf<string | null>();
  });

  it("describe a listed message, with its nullable ids and optional text", () => {
    expectTypeOf<Message["smsServerRequestId"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Message["smsRequestScheduleId"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Message["clientRequestId"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Message["errorDescription"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Message["message"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<MessagesPage["pagination"]["nextCursor"]>().toEqualTypeOf<string | null>();
  });

  it("describe a credit order", () => {
    expectTypeOf<SmsCreditSale["numberOfCredits"]>().toEqualTypeOf<number>();
    expectTypeOf<SmsCreditSale["sourceSmsCreditSaleId"]>().toEqualTypeOf<
      string | null | undefined
    >();
  });

  it("describe a sender id", () => {
    expectTypeOf<SenderId["label"]>().toEqualTypeOf<string>();
    expectTypeOf<SenderId["type"]>().toEqualTypeOf<"text" | "mobile_number">();
    expectTypeOf<SenderId["usable"]>().toEqualTypeOf<boolean>();
    expectTypeOf<SenderId["confirmationState"]>().toEqualTypeOf<
      "confirmed" | "pending_confirmation" | "expired"
    >();
    expectTypeOf<SenderIdsPage["pagination"]["nextCursor"]>().toEqualTypeOf<string | null>();
  });

  it("describe the answers to deleting, disabling and enabling a schedule", () => {
    expectTypeOf<DeleteScheduleResult["smsRequestScheduleId"]>().toEqualTypeOf<string>();
    expectTypeOf<DeleteScheduleResult["resultCode"]>().toEqualTypeOf<"1">();
    expectTypeOf<DeleteScheduleResult>().not.toHaveProperty("smsRequestScheduleState");
    expectTypeOf<
      ScheduleStateChangeResult["smsRequestScheduleState"]
    >().toEqualTypeOf<ScheduleState>();
    expectTypeOf<ScheduleState>().toEqualTypeOf<"active" | "disabled" | "expired">();
  });

  it("describe the delivery status callback as a POST only", () => {
    expectTypeOf<webhooks["deliveryStatusUpdate"]>().toHaveProperty("post");
    expectTypeOf<webhooks["deliveryStatusUpdate"]["get"]>().toEqualTypeOf<undefined>();
  });

  it("describe the delivery status callback, with its optional ids", () => {
    expectTypeOf<components["schemas"]>().toHaveProperty("DeliveryStatusCallback");
    expectTypeOf<DeliveryStatusCallback["internalSmsOutDeliveryId"]>().toEqualTypeOf<string>();
    expectTypeOf<DeliveryStatusCallback["status"]>().toEqualTypeOf<DeliveryStatus>();
    expectTypeOf<DeliveryStatusCallback["clientRequestId"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<DeliveryStatusCallback["errorDescription"]>().toEqualTypeOf<string | undefined>();
  });
});
