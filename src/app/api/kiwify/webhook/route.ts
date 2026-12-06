import { NextRequest, NextResponse } from "next/server";
import {
  getPurchaseEmailLinkOwner,
  parkPendingSubscription,
  recordSubscriptionEvent,
} from "@/lib/db/subscriptions";
import { normalizeKiwifyEvent, verifyKiwifySignature } from "@/lib/kiwify-webhook";
import pool from "@/lib/db";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;

function errorResponse(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(request: NextRequest) {
  const secret = process.env.KIWIFY_WEBHOOK_TOKEN;
  if (!secret) {
    console.error("[kiwify-webhook] KIWIFY_WEBHOOK_TOKEN is not configured");
    return errorResponse("webhook_not_configured", 503);
  }
  if (!process.env.KIWIFY_MONTHLY_PRODUCT_ID || !process.env.KIWIFY_ANNUAL_PRODUCT_ID) {
    console.error("[kiwify-webhook] Premium Kiwify product IDs are not configured");
    return errorResponse("webhook_not_configured", 503);
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return errorResponse("payload_too_large", 413);
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("unsupported_content_type", 415);
  }

  const body = Buffer.from(await request.arrayBuffer());
  if (body.length > MAX_BODY_BYTES) return errorResponse("payload_too_large", 413);
  if (!verifyKiwifySignature(body, request.nextUrl.searchParams.get("signature"), secret)) {
    return errorResponse("unauthorized", 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body.toString("utf8"));
  } catch {
    return errorResponse("invalid_json", 400);
  }

  const event = normalizeKiwifyEvent(payload, {
    monthly: process.env.KIWIFY_MONTHLY_PRODUCT_ID,
    annual: process.env.KIWIFY_ANNUAL_PRODUCT_ID,
  });
  if (!event) {
    console.warn("[kiwify-webhook] Invalid event or product not in Premium allowlist");
    return errorResponse("invalid_or_unsupported_event", 400);
  }
  if (event.status === "active" && (!event.subscriptionId || !event.accessUntil)) {
    console.warn("[kiwify-webhook] Approved event missing subscription ID or paid-through date");
    return errorResponse("incomplete_approved_event", 400);
  }

  try {
    // Vínculo do pedido ao usuário, em ordem de confiança:
    // 1) tracking param (s1 = profileId enviado no checkout);
    // 2) assinatura já conhecida (renovações/cancelamentos);
    // 3) e-mail da conta EnergyOS;
    // 4) e-mail de compra verificado via código (purchase_email_links);
    // 5) sem vínculo → pending_subscriptions.
    let profileId: string | undefined;
    if (event.trackingProfileId) {
      const found = await pool.query<{ id: string }>(
        `select id from profiles where id = $1 limit 1`,
        [event.trackingProfileId],
      );
      profileId = found.rows[0]?.id;
    }
    if (!profileId && event.subscriptionId) {
      const found = await pool.query<{ profile_id: string }>(
        `select profile_id from subscriptions
         where provider = 'kiwify' and provider_subscription_id = $1
         limit 1`,
        [event.subscriptionId],
      );
      profileId = found.rows[0]?.profile_id;
    }
    if (!profileId && event.buyerEmail) {
      const found = await pool.query<{ id: string }>(
        `select id from profiles where lower(email) = $1 limit 1`,
        [event.buyerEmail],
      );
      profileId = found.rows[0]?.id;
    }
    if (!profileId && event.buyerEmail) {
      profileId = (await getPurchaseEmailLinkOwner(event.buyerEmail)) ?? undefined;
    }
    const subscriptionEvent = {
      ...event,
      subscriptionId: event.subscriptionId ?? undefined,
      profileId,
      buyerEmail: event.buyerEmail ?? undefined,
    };

    const result = await recordSubscriptionEvent(subscriptionEvent);
    if (!profileId && event.buyerEmail) {
      await parkPendingSubscription({
        ...subscriptionEvent,
        buyerEmail: event.buyerEmail,
      });
    }

    console.info(
      `[kiwify-webhook] ${result} type=${event.eventType} order=${event.orderId} linked=${Boolean(profileId)}`,
    );
    return NextResponse.json({ ok: true, duplicate: result === "duplicate" });
  } catch (error) {
    console.error("[kiwify-webhook] Failed to process verified event", error);
    return errorResponse("processing_failed", 500);
  }
}
