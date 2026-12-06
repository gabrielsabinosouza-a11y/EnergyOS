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
  raw: JsonRecord;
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
  const orderId = string(payload.order_id);
  if (!eventType || !orderId) return null;

  const subscription = record(payload.Subscription);
  const customerAccess = record(subscription?.customer_access);
  const customer = record(payload.Customer) ?? record(payload.customer);
  const product = record(payload.Product) ?? record(payload.product);
  const productId = string(product?.id) ?? string(payload.product_id);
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
    case "subscription_late":
      status = "late";
      break;
    case "subscription_canceled":
      status = paymentStatus === "refunded"
        || paymentStatus === "chargedback"
        || hasAccess === false
        ? "ended"
        : "canceled";
      break;
    case "order_refunded":
    case "chargeback":
      status = "ended";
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
    subscriptionId: string(payload.subscription_id),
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
    raw: payload,
  };
}
