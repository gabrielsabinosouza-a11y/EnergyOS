/**
 * Testes do webhook Kiwify com payloads assinados (HMAC-SHA1).
 * Uso: KIWIFY_WEBHOOK_TOKEN=test-secret KIWIFY_MONTHLY_PRODUCT_ID=prod_mensal \
 *      KIWIFY_ANNUAL_PRODUCT_ID=prod_anual npx tsx scripts/test-kiwify-webhook.ts
 *
 * Cobre: assinatura válida/inválida/ausente, cada tipo de evento, payloads
 * duplicados e fora de ordem (via canApplyKiwifyStatusTransition), e o
 * parser de valores de amount.
 */
import { createHmac } from "node:crypto";
import { verifyKiwifySignature, normalizeKiwifyEvent, canApplyKiwifyStatusTransition } from "../src/lib/kiwify-webhook";

const TOKEN = process.env.KIWIFY_WEBHOOK_TOKEN ?? "test-secret";
const PRODUCTS = {
  monthly: process.env.KIWIFY_MONTHLY_PRODUCT_ID ?? "prod_mensal",
  annual: process.env.KIWIFY_ANNUAL_PRODUCT_ID ?? "prod_anual",
};

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}`, extra ?? ""); }
}

function sign(body: string): string {
  return createHmac("sha1", TOKEN).update(Buffer.from(body, "utf8")).digest("hex");
}

function payload(eventType: string, over: Record<string, unknown> = {}) {
  return {
    webhook_event_type: eventType,
    order_id: `order_${Math.random().toString(36).slice(2, 8)}`,
    order_amount: 4990,
    order_currency: "BRL",
    order_status: "paid",
    subscription_id: "sub_123",
    Customer: { id: "cust_1", email: "buyer@example.com" },
    Product: { product_id: PRODUCTS.monthly },
    Subscription: {
      id: "sub_123",
      start_date: "2026-01-01T00:00:00Z",
      next_payment: "2026-02-01T00:00:00Z",
      customer_access: { has_access: true, access_until: "2026-02-01T00:00:00Z" },
    },
    ...over,
  };
}

// ---------- signature ----------
{
  const body = JSON.stringify(payload("order_approved"));
  const sig = sign(body);
  check("valid signature accepted", verifyKiwifySignature(Buffer.from(body), sig, TOKEN));
  check("tampered body rejected", !verifyKiwifySignature(Buffer.from(body + " "), sig, TOKEN));
  check("wrong signature rejected", !verifyKiwifySignature(Buffer.from(body), "0".repeat(40), TOKEN));
  check("missing signature rejected", !verifyKiwifySignature(Buffer.from(body), null, TOKEN));
  check("empty secret rejected", !verifyKiwifySignature(Buffer.from(body), sig, ""));
  check("non-hex signature rejected", !verifyKiwifySignature(Buffer.from(body), "z".repeat(40), TOKEN));
}

// ---------- event normalization ----------
const cases: Array<[string, string | undefined, Record<string, unknown>?]> = [
  ["order_approved", "active"],
  ["subscription_renewed", "active"],
  ["subscription_trial_started", "active"],
  ["subscription_late", "late"],
  ["subscription_canceled", "canceled"],
  ["order_refunded", "refunded"],
  ["chargeback", "charged_back"],
  ["order_rejected", undefined],
  ["pix_created", undefined],
  ["subscription_plan_changed", undefined],
];
for (const [type, expected] of cases) {
  const over: Record<string, unknown> = {};
  if (type === "subscription_trial_started" || type === "subscription_trial_canceled") {
    over.order_id = undefined;
    over.order_status = "trial";
  }
  if (type === "subscription_trial_canceled") over.Subscription = {
    id: "sub_123", customer_access: { has_access: false },
  };
  const ev = normalizeKiwifyEvent(payload(type, over), PRODUCTS);
  check(`${type} → status ${expected ?? "none"}`, ev?.status === expected, ev?.status);
  if (ev && type !== "subscription_trial_started" && type !== "subscription_trial_canceled") {
    check(`${type} amountCents=4990 currency=BRL`, ev.amountCents === 4990 && ev.currency === "BRL", { a: ev.amountCents, c: ev.currency });
  }
}
// trial events dedup by subscription id when no order_id
{
  const ev = normalizeKiwifyEvent(payload("subscription_trial_started", { order_id: undefined, order_status: "trial" }), PRODUCTS);
  check("trial orderId falls back to subscription", ev?.orderId === "trial:sub_123", ev?.orderId);
}
// refund via canceled+refunded payment status
{
  const ev = normalizeKiwifyEvent(payload("subscription_canceled", { order_status: "refunded" }), PRODUCTS);
  check("canceled+refunded → refunded", ev?.status === "refunded", ev?.status);
}
// product not in allowlist
{
  const ev = normalizeKiwifyEvent(payload("order_approved", { Product: { product_id: "other" } }), PRODUCTS);
  check("unknown product rejected", ev === null);
}

// ---------- transition guard (out-of-order) ----------
check("active→active ok", canApplyKiwifyStatusTransition("active", "active"));
check("active→late ok", canApplyKiwifyStatusTransition("active", "late"));
check("active→canceled ok", canApplyKiwifyStatusTransition("active", "canceled"));
check("canceled→active BLOCKED (stale)", !canApplyKiwifyStatusTransition("canceled", "active"));
check("ended→active BLOCKED", !canApplyKiwifyStatusTransition("ended", "active"));
check("refunded→active BLOCKED", !canApplyKiwifyStatusTransition("refunded", "active"));
check("charged_back→active BLOCKED", !canApplyKiwifyStatusTransition("charged_back", "active"));
check("refunded→ended BLOCKED (sticky badge)", !canApplyKiwifyStatusTransition("refunded", "ended"));
check("charged_back→refunded ok", canApplyKiwifyStatusTransition("charged_back", "refunded"));
check("ended→refunded ok", canApplyKiwifyStatusTransition("ended", "refunded"));
check("active→refunded ok", canApplyKiwifyStatusTransition("active", "refunded"));
check("late→charged_back ok", canApplyKiwifyStatusTransition("late", "charged_back"));
check("null→active ok (new sub)", canApplyKiwifyStatusTransition(null, "active"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
