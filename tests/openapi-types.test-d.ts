import { describe, expectTypeOf, it } from "vitest";
import type {
  Message,
  MessagesPage,
  SmsCreditSale,
  SmsDeliveryStatus,
  components,
  paths,
} from "../src/index.ts";

type SendSmsRequest = components["schemas"]["SendSmsRequest"];

describe("generated OpenAPI types", () => {
  it("describe the send SMS request", () => {
    expectTypeOf<SendSmsRequest["fromLabel"]>().toEqualTypeOf<string>();
    expectTypeOf<SendSmsRequest["smsBody"]>().toEqualTypeOf<string>();
    expectTypeOf<SendSmsRequest>().toHaveProperty("toMobileNumber");
    expectTypeOf<SendSmsRequest>().toHaveProperty("clientRequestId");
    expectTypeOf<SendSmsRequest>().toHaveProperty("simulateSendFlag");
  });

  it("cover every endpoint the SDK will call", () => {
    expectTypeOf<paths>().toHaveProperty("/v1/send_sms");
    expectTypeOf<paths>().toHaveProperty("/v1/check_status");
    expectTypeOf<paths>().toHaveProperty("/v1/balance_in_credits");
    expectTypeOf<paths>().toHaveProperty("/v1/messages");
    expectTypeOf<paths>().toHaveProperty("/v1/sms_credit_sales");
    expectTypeOf<paths>().toHaveProperty("/v1/sms_request_schedules/{id}");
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

  it("describe the delivery status callback", () => {
    expectTypeOf<components["schemas"]>().toHaveProperty("DeliveryStatusCallback");
  });
});
