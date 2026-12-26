import { createHmac, timingSafeEqual } from "node:crypto";
import type { PremiumPlan, SubscriptionStatus } from "@/config/premium";

type JsonRecord = Record<string, unknown>;

export interface NormalizedKiwifyEvent {
  eventType: string;
  orderId: string;
  subscriptionId: string | null;
  buyerEmail: string | null;
  providerCustomerId: string | null;
  /** Valor de tracking enviado no checkout (s1 = profileId interno). */
  trackingProfileId: string | null;
  productId: string;
  plan: PremiumPlan;
  status?: SubscriptionStatus;
  paymentStatus: string | null;
  startedAt: Date | null;
  nextBillingAt: Date | null;
  accessUntil: Date | null;
  /** order_amount in minor units (cents) — verify against a real payload. */
  amountCents: number | null;
  currency: string | null;
  /** Billing frequency when the product maps to one (monthly/annual today). */
  frequency: PremiumPlan | null;
  raw: JsonRecord;
}

export function canApplyKiwifyStatusTransition(
  current: SubscriptionStatus | null,
  incoming: SubscriptionStatus,
): boolean {
  // Terminal states never grant access again — a late/old event must not
  // resurrect a refunded, charged-back or ended subscription. Refund and
  // chargeback are sticky: a later generic "ended" must not downgrade them.
  if (current === "refunded" || current === "charged_back") {
    return incoming === "refunded" || incoming === "charged_back";
  }
  if (current === "ended") {
    return incoming === "ended" || incoming === "refunded" || incoming === "charged_back";
  }
  if (current === "canceled") {
    return incoming === "canceled" || incoming === "ended"
      || incoming === "refunded" || incoming === "charged_back";
  }
  return true;
}

export function resolveKiwifyAccessUntil(
  status: SubscriptionStatus,
  current: Date | string | null,
  incoming: Date | null,
): Date | null {
  const currentDate = current === null ? null : new Date(current);
  if (status === "canceled" && currentDate) {
    return incoming && incoming.getTime() > currentDate.getTime() ? incoming : currentDate;
  }
  return incoming ?? currentDate;
}

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function string(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function date(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function verifyKiwifySignature(
  body: Uint8Array,
  signature: string | null,
  secret: string,
): boolean {
  if (!signature || !/^[a-f0-9]{40}$/.test(signature) || !secret) return false;
  const expected = createHmac("sha1", secret).update(body).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function normalizeKiwifyEvent(
  raw: unknown,
  products: { monthly: string | undefined; annual: string | undefined },
): NormalizedKiwifyEvent | null {
  const payload = record(raw);
  if (!payload) return null;

  const eventType = string(payload.webhook_event_type);
  const subscription = record(payload.Subscription);
  const subscriptionIdEarly = string(payload.subscription_id) ?? string(subscription?.id);
  // Trial events have no order — dedup falls back to the subscription id
  // (docs: use subscription_id + webhook_event_type for those).
  const isTrialEvent = eventType === "subscription_trial_started"
    || eventType === "subscription_trial_canceled";
  const orderId = string(payload.order_id)
    ?? (isTrialEvent && subscriptionIdEarly ? `trial:${subscriptionIdEarly}` : null);
  if (!eventType || !orderId) return null;

  const customerAccess = record(subscription?.customer_access);
  const customer = record(payload.Customer) ?? record(payload.customer);
  const product = record(payload.Product) ?? record(payload.product);
  // Official payload uses Product.product_id; older integrations used Product.id.
  const productId = string(product?.product_id) ?? string(product?.id) ?? string(payload.product_id);
  if (!productId || !products.monthly || !products.annual) return null;

  const plan: PremiumPlan | null = productId === products.monthly
    ? "monthly"
    : productId === products.annual
      ? "annual"
      : null;
  if (!plan) return null;

  const paymentStatus = string(payload.order_status)?.toLowerCase() ?? null;
  const hasAccess = customerAccess?.has_access;
  let status: SubscriptionStatus | undefined;

  switch (eventType) {
    case "order_approved":
    case "subscription_renewed":
      if (paymentStatus === "paid" && hasAccess !== false) status = "active";
      break;
    case "subscription_trial_started":
      // order_status is "trial" (no charge yet) — access comes from customer_access.
      if (hasAccess !== false) status = "active";
      break;
    case "subscription_trial_canceled":
      status = hasAccess === false ? "ended" : "canceled";
      break;
    case "subscription_late":
      status = "late";
      break;
    case "subscription_canceled":
      status = paymentStatus === "refunded" || paymentStatus === "chargedback"
        || paymentStatus === "chargeback"
        ? "refunded"
        : "canceled";
      break;
    case "order_refunded":
      status = "refunded";
      break;
    case "chargeback":
      status = "charged_back";
      break;
    case "subscription_plan_changed":
      // Informational: updates plan/frequency below; access unchanged.
      break;
    case "pix_created":
    case "billet_created":
    case "order_rejected":
      break;
    default:
      return null;
  }

  const buyerEmail = string(customer?.email)
    ?? string(payload.email)
    ?? string(payload.buyer_email);

  // TrackingParameters: campos de rastreio do checkout (sck, src, utm_*, s1..s3).
  // Enviamos s1 = profileId interno — é o vínculo mais forte quando presente.
  const tracking = record(payload.TrackingParameters) ?? record(payload.tracking_parameters);
  const trackingProfileId = tracking
    ? (string(tracking.s1) ?? string(tracking.s2) ?? string(tracking.s3)
       ?? string(tracking.sck) ?? string(tracking.src) ?? string(tracking.utm_content))
    : null;

  return {
    eventType,
    orderId,
    subscriptionId: string(payload.subscription_id) ?? string(subscription?.id),
    buyerEmail: buyerEmail?.toLowerCase() ?? null,
    providerCustomerId: string(customer?.id),
    trackingProfileId,
    productId,
    plan,
    status,
    paymentStatus,
    startedAt: date(subscription?.start_date),
    nextBillingAt: date(subscription?.next_payment),
    accessUntil: date(customerAccess?.access_until) ?? date(subscription?.next_payment),
    amountCents: amountCents(payload),
    currency: string(payload.order_currency) ?? string(payload.currency)?.toUpperCase() ?? null,
    frequency: plan,
    raw: payload,
  };
}

/**
 * Kiwify sends order_amount in minor units (cents). Accepts the documented
 * field names; returns null when absent or non-numeric.
 */
function amountCents(payload: JsonRecord): number | null {
  const raw = payload.order_amount ?? payload.order_total ?? payload.amount;
  const n = typeof raw === "number" ? raw
    : typeof raw === "string" && raw.trim() ? Number(raw.replace(",", "."))
    : NaN;
  return Number.isFinite(n) ? Math.round(n) : null;
}
