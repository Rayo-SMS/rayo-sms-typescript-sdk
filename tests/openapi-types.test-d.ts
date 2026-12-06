import { describe, expectTypeOf, it } from "vitest";
import type { SmsDeliveryStatus, components, paths } from "../src/index.ts";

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

  it("describe the delivery status callback", () => {
    expectTypeOf<components["schemas"]>().toHaveProperty("DeliveryStatusCallback");
  });
});
