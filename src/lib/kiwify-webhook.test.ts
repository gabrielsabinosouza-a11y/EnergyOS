import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  canApplyKiwifyStatusTransition,
  resolveKiwifyAccessUntil,
  verifyKiwifySignature,
  normalizeKiwifyEvent,
} from "./kiwify-webhook";

const SECRET = "test-webhook-secret-12345";
const MONTHLY = "prod-monthly-123";
const ANNUAL = "prod-annual-456";
const PRODUCTS = { monthly: MONTHLY, annual: ANNUAL };

function sign(body: string, secret = SECRET): string {
  return createHmac("sha1", secret).update(body).digest("hex");
}

/* ------------------------------------------------------------------ */
/*  verifyKiwifySignature                                              */
/* ------------------------------------------------------------------ */

test("signature: aceita HMAC-SHA1 válido do body cru", () => {
  const body = Buffer.from(JSON.stringify({ webhook_event_type: "order_approved" }));
  assert.equal(verifyKiwifySignature(body, sign(body.toString()), SECRET), true);
});

test("signature: rejeita assinatura inválida", () => {
  const body = Buffer.from("{}");
  assert.equal(
    verifyKiwifySignature(body, "0".repeat(40), SECRET),
    false,
  );
});

test("signature: rejeita assinatura ausente ou malformada", () => {
  const body = Buffer.from("{}");
  assert.equal(verifyKiwifySignature(body, null, SECRET), false);
  assert.equal(verifyKiwifySignature(body, "not-hex", SECRET), false);
  assert.equal(verifyKiwifySignature(body, "ab12", SECRET), false);
});

test("signature: rejeita segredo vazio", () => {
  const body = Buffer.from("{}");
  assert.equal(verifyKiwifySignature(body, sign(body.toString()), ""), false);
});

test("signature: body alterado invalida a assinatura", () => {
  const original = Buffer.from(JSON.stringify({ a: 1 }));
  const tampered = Buffer.from(JSON.stringify({ a: 2 }));
  assert.equal(verifyKiwifySignature(tampered, sign(original.toString()), SECRET), false);
});

/* ------------------------------------------------------------------ */
/*  normalizeKiwifyEvent — máquina de estados                         */
/* ------------------------------------------------------------------ */

function payload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    webhook_event_type: "order_approved",
    order_id: "order-1",
    subscription_id: "sub-1",
    order_status: "paid",
    Product: { product_id: MONTHLY },
    Subscription: {
      id: "sub-1",
      customer_access: { has_access: true, access_until: "2026-01-15T00:00:00Z" },
      start_date: "2025-12-15T00:00:00Z",
      next_payment: "2026-01-15T00:00:00Z",
    },
    Customer: { id: "cust-1", email: "User@Example.com " },
    ...overrides,
  };
}

test("normalize: order_approved pago com acesso → active, plano mensal", () => {
  const event = normalizeKiwifyEvent(payload(), PRODUCTS);
  assert.ok(event);
  assert.equal(event.eventType, "order_approved");
  assert.equal(event.orderId, "order-1");
  assert.equal(event.subscriptionId, "sub-1");
  assert.equal(event.plan, "monthly");
  assert.equal(event.status, "active");
  assert.equal(event.buyerEmail, "user@example.com");
  assert.equal(event.accessUntil?.toISOString(), "2026-01-15T00:00:00.000Z");
});

test("normalize: subscription_renewed no produto anual → annual + active", () => {
  const event = normalizeKiwifyEvent(
    payload({
      webhook_event_type: "subscription_renewed",
      order_id: "order-2",
      Product: { product_id: ANNUAL },
    }),
    PRODUCTS,
  );
  assert.ok(event);
  assert.equal(event.plan, "annual");
  assert.equal(event.status, "active");
});

test("normalize: subscription_late → late (mantém acesso até access_until)", () => {
  const event = normalizeKiwifyEvent(
    payload({ webhook_event_type: "subscription_late", order_status: "pending" }),
    PRODUCTS,
  );
  assert.ok(event);
  assert.equal(event.status, "late");
});

test("normalize: subscription_canceled com has_access → canceled (não corta)", () => {
  const event = normalizeKiwifyEvent(
    payload({ webhook_event_type: "subscription_canceled" }),
    PRODUCTS,
  );
  assert.ok(event);
  assert.equal(event.status, "canceled");
});

test("normalize: subscription_canceled com has_access=false preserva período pago", () => {
  const event = normalizeKiwifyEvent(
    payload({
      webhook_event_type: "subscription_canceled",
      Subscription: {
        id: "sub-1",
        customer_access: { has_access: false },
      },
    }),
    PRODUCTS,
  );
  assert.ok(event);
  assert.equal(event.status, "canceled");
});

test("normalize: subscription_canceled com reembolso ou chargeback encerra acesso", () => {
  for (const paymentStatus of ["refunded", "chargedback", "chargeback"]) {
    const event = normalizeKiwifyEvent(
      payload({
        webhook_event_type: "subscription_canceled",
        order_status: paymentStatus,
      }),
      PRODUCTS,
    );
    assert.ok(event, paymentStatus);
    assert.equal(event.status, "ended", paymentStatus);
  }
});

test("normalize: order_refunded → ended (revoga imediato)", () => {
  const event = normalizeKiwifyEvent(
    payload({ webhook_event_type: "order_refunded", order_status: "refunded" }),
    PRODUCTS,
  );
  assert.ok(event);
  assert.equal(event.status, "ended");
});

test("normalize: chargeback → ended mesmo com has_access true", () => {
  const event = normalizeKiwifyEvent(
    payload({ webhook_event_type: "chargeback", order_status: "chargedback" }),
    PRODUCTS,
  );
  assert.ok(event);
  assert.equal(event.status, "ended");
});

test("normalize: eventos informativos não mudam entitlement", () => {
  for (const type of ["pix_created", "billet_created", "order_rejected"]) {
    const event = normalizeKiwifyEvent(
      payload({ webhook_event_type: type, order_status: "pending" }),
      PRODUCTS,
    );
    assert.ok(event, type);
    assert.equal(event.status, undefined, type);
  }
});

test("normalize: aceita Product.id legado como fallback", () => {
  const event = normalizeKiwifyEvent(
    payload({ Product: { id: MONTHLY } }),
    PRODUCTS,
  );
  assert.ok(event);
  assert.equal(event.plan, "monthly");
});

test("normalize: subscription_trial_started sem order_id → active com dedup por subscription", () => {
  const p = payload({
    webhook_event_type: "subscription_trial_started",
    order_id: undefined,
    order_status: "trial",
  });
  delete p.order_id;
  const event = normalizeKiwifyEvent(p, PRODUCTS);
  assert.ok(event);
  assert.equal(event.status, "active");
  assert.equal(event.orderId, "trial:sub-1");
});

test("normalize: subscription_trial_canceled com has_access=false → ended", () => {
  const p = payload({
    webhook_event_type: "subscription_trial_canceled",
    order_status: "canceled",
    Subscription: {
      id: "sub-1",
      customer_access: { has_access: false, access_until: "2026-01-01T00:00:00Z" },
    },
  });
  delete p.order_id;
  const event = normalizeKiwifyEvent(p, PRODUCTS);
  assert.ok(event);
  assert.equal(event.status, "ended");
});

test("normalize: rejeita produto fora do allowlist", () => {
  assert.equal(
    normalizeKiwifyEvent(payload({ Product: { id: "prod-outro" } }), PRODUCTS),
    null,
  );
});

test("normalize: rejeita payload sem order_id", () => {
  const p = payload();
  delete p.order_id;
  assert.equal(normalizeKiwifyEvent(p, PRODUCTS), null);
});

test("normalize: e-mail vem de Customer.email com prioridade e lowercase", () => {
  const event = normalizeKiwifyEvent(payload(), PRODUCTS);
  assert.equal(event?.buyerEmail, "user@example.com");

  const event2 = normalizeKiwifyEvent(
    payload({ Customer: undefined, email: "Outro@X.com" }),
    PRODUCTS,
  );
  assert.equal(event2?.buyerEmail, "outro@x.com");
});

test("idempotency: order_id + event_type formam a chave de dedup", () => {
  // O registro usa (provider, order_id, event_type) como chave única —
  // eventos distintos no mesmo pedido não colidem, reentregas sim.
  const a = normalizeKiwifyEvent(payload({ order_id: "o-1", webhook_event_type: "order_approved" }), PRODUCTS);
  const b = normalizeKiwifyEvent(payload({ order_id: "o-1", webhook_event_type: "subscription_renewed" }), PRODUCTS);
  const dup = normalizeKiwifyEvent(payload({ order_id: "o-1", webhook_event_type: "order_approved" }), PRODUCTS);
  assert.ok(a && b && dup);
  assert.notEqual(`${a.orderId}:${a.eventType}`, `${b.orderId}:${b.eventType}`);
  assert.equal(`${dup.orderId}:${dup.eventType}`, `${a.orderId}:${a.eventType}`);
});

test("status: eventos atrasados não reabrem assinaturas canceladas ou encerradas", () => {
  assert.equal(canApplyKiwifyStatusTransition("active", "canceled"), true);
  assert.equal(canApplyKiwifyStatusTransition("canceled", "canceled"), true);
  assert.equal(canApplyKiwifyStatusTransition("canceled", "ended"), true);
  assert.equal(canApplyKiwifyStatusTransition("canceled", "active"), false);
  assert.equal(canApplyKiwifyStatusTransition("ended", "late"), false);
  assert.equal(canApplyKiwifyStatusTransition("ended", "active"), false);
  assert.equal(canApplyKiwifyStatusTransition("ended", "ended"), true);
  assert.equal(canApplyKiwifyStatusTransition(null, "active"), true);
});

test("status: cancelamento mantém o maior período pago conhecido", () => {
  const current = new Date("2026-12-30T00:00:00.000Z");
  assert.equal(
    resolveKiwifyAccessUntil("canceled", current, new Date("2026-12-20T00:00:00.000Z"))?.toISOString(),
    current.toISOString(),
  );
  assert.equal(
    resolveKiwifyAccessUntil("canceled", current, new Date("2027-01-15T00:00:00.000Z"))?.toISOString(),
    "2027-01-15T00:00:00.000Z",
  );
});
