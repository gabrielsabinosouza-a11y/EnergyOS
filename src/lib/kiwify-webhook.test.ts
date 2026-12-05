import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeKiwifyEvent,
  verifyKiwifySignature,
} from "./kiwify-webhook";
import { getKiwifyCheckoutUrl } from "./kiwify-checkout";

const products = { monthly: "monthly-product", annual: "annual-product" };

function event(
  webhookEventType: string,
  orderStatus: string,
  extra: Record<string, unknown> = {},
) {
  return {
    order_id: "order-1",
    order_status: orderStatus,
    webhook_event_type: webhookEventType,
    subscription_id: "subscription-1",
    Product: { id: "monthly-product" },
    Customer: { email: "buyer@example.com" },
    Subscription: {
      status: "active",
      start_date: "2026-01-01T00:00:00.000Z",
      next_payment: "2026-02-01T00:00:00.000Z",
      customer_access: {
        has_access: true,
        access_until: "2026-02-01T00:00:00.000Z",
      },
    },
    ...extra,
  };
}

test("validates Kiwify's documented raw-body HMAC-SHA1 vector", () => {
  const body = Buffer.from(
    '{"order_id":"9b1c2d3e-0000-4000-8000-000000000001","order_status":"paid","webhook_event_type":"order_approved"}',
  );
  assert.equal(
    verifyKiwifySignature(
      body,
      "bf18f352a4f981b91dfa3f6d8742a81080ab8c86",
      "kiwify-token-de-teste",
    ),
    true,
  );
  assert.equal(
    verifyKiwifySignature(body, "bf18f352a4f981b91dfa3f6d8742a81080ab8c87", "kiwify-token-de-teste"),
    false,
  );
});

test("monthly and annual selections resolve only to their configured Kiwify checkout", () => {
  const urls = {
    monthly: "https://pay.kiwify.com.br/monthly",
    annual: "https://pay.kiwify.com.br/annual",
  };
  assert.equal(getKiwifyCheckoutUrl("monthly", urls), urls.monthly);
  assert.equal(getKiwifyCheckoutUrl("annual", urls), urls.annual);
  assert.equal(getKiwifyCheckoutUrl("monthly", { ...urls, monthly: "" }), null);
  assert.equal(getKiwifyCheckoutUrl("annual", { ...urls, annual: "javascript:alert(1)" }), null);
});

test("only paid approvals and renewals grant access", () => {
  assert.equal(normalizeKiwifyEvent(event("order_approved", "paid"), products)?.status, "active");
  assert.equal(normalizeKiwifyEvent(event("subscription_renewed", "paid"), products)?.status, "active");
  assert.equal(normalizeKiwifyEvent(event("pix_created", "waiting_payment"), products)?.status, undefined);
  assert.equal(normalizeKiwifyEvent(event("order_rejected", "refused"), products)?.status, undefined);
  assert.equal(normalizeKiwifyEvent(event("order_approved", "waiting_payment"), products)?.status, undefined);
});

test("refunds and chargebacks revoke while normal cancellation keeps paid access", () => {
  assert.equal(normalizeKiwifyEvent(event("order_refunded", "refunded"), products)?.status, "ended");
  assert.equal(normalizeKiwifyEvent(event("chargeback", "chargedback"), products)?.status, "ended");
  assert.equal(normalizeKiwifyEvent(event("subscription_canceled", "paid"), products)?.status, "canceled");
  assert.equal(
    normalizeKiwifyEvent(event("subscription_canceled", "refunded"), products)?.status,
    "ended",
  );
  assert.equal(normalizeKiwifyEvent(event("subscription_late", "waiting_payment"), products)?.status, "late");
});

test("rejects unrecognized products and malformed payloads instead of guessing a plan", () => {
  assert.equal(normalizeKiwifyEvent(event("order_approved", "paid", {
    Product: { id: "other-product" },
  }), products), null);
  assert.equal(normalizeKiwifyEvent(event("order_approved", "paid"), {
    monthly: undefined,
    annual: undefined,
  }), null);
  assert.equal(normalizeKiwifyEvent([], products), null);
});
