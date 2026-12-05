import { NextRequest, NextResponse } from "next/server";
import { recordSubscriptionEvent, parkPendingSubscription } from "@/lib/db/subscriptions";
import { ValidationError } from "@/lib/db/validation";
import type { PremiumPlan, SubscriptionStatus } from "@/config/premium";
import pool from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * POST /api/kiwify/webhook — mantém `subscriptions` em sincronia com o
 * Kiwify. Auth: token configurado na URL do webhook (?token=...) ou no header
 * `x-kiwify-token`, comparado a KIWIFY_WEBHOOK_TOKEN. Sem o env, rejeita tudo.
 *
 * Idempotente: dedup por (provider, order_id, event_type) — retries do
 * Kiwify não duplicam efeito. Responde 200 rápido; o processamento é leve
 * (poucas queries indexadas).
 */

function unauthorized() {
  return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
}

function firstString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

function parseAccessUntil(...values: unknown[]): Date | null {
  for (const v of values) {
    if (v == null || v === "") continue;
    const d = new Date(String(v));
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

function inferPlan(payload: Record<string, unknown>): PremiumPlan {
  const explicit = firstString(payload.plan, payload.plano, payload.offer_plan);
  if (explicit === "annual" || explicit === "anual" || (explicit ? /anual|annual/i.test(explicit) : false)) return "annual";
  if (explicit === "monthly" || explicit === "mensal" || (explicit ? /mensal|monthly/i.test(explicit) : false)) return "monthly";
  const haystack = [payload.product, payload.product_name, payload.offer, payload.offer_name, payload.iframe_name]
    .filter((v): v is string => typeof v === "string")
    .join(" ");
  return /anual|annual/i.test(haystack) ? "annual" : "monthly";
}

/** Mapeia o tipo de evento do Kiwify para o status interno. */
function mapStatus(eventName: string, paid: boolean): SubscriptionStatus {
  const e = eventName.toLowerCase();
  if (/cancel/.test(e)) return "canceled";
  if (/end|expir|finished/.test(e)) return "ended";
  if (/late|fail|refus|overdue/.test(e)) return "late";
  // approved / purchase / renewed / subscription_* pago
  return paid ? "active" : "ended";
}

async function parseBody(req: NextRequest): Promise<Record<string, unknown>> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const json = await req.json().catch(() => null);
    return json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  }
  // Kiwify normalmente envia application/x-www-form-urlencoded.
  const text = await req.text();
  const out: Record<string, unknown> = {};
  for (const [k, v] of new URLSearchParams(text)) out[k] = v;
  return out;
}

export async function POST(req: NextRequest) {
  const secret = process.env.KIWIFY_WEBHOOK_TOKEN;
  if (!secret) {
    console.error("[kiwify-webhook] KIWIFY_WEBHOOK_TOKEN não configurado — rejeitando");
    return unauthorized();
  }
  const url = new URL(req.url);
  const provided =
    url.searchParams.get("token") ??
    req.headers.get("x-kiwify-token") ??
    req.headers.get("x-webhook-token");
  if (provided !== secret) return unauthorized();

  const payload = await parseBody(req);

  // Tipo do evento: Kiwify usa campos como `event`, `type`, `status` (da
  // assinatura) ou a URL pode carregar ?event=. Também aceitamos o status do
  // pedido (paid/refused) como fallback.
  const eventName =
    firstString(payload.event, payload.event_type, payload.type, payload.webhook_event) ??
    url.searchParams.get("event") ??
    "";
  const orderStatus = (firstString(payload.order_status, payload.status) ?? "").toLowerCase();
  const paid = /paid|approved|complete|success/.test(orderStatus) || /renew|approved|purchase|paid|subscription/i.test(eventName);

  const subscriptionId = firstString(
    payload.subscription_id, payload.subscriptionId, payload.subscription,
    payload.recurring_id, payload.order_bump_id,
  );
  const orderId =
    firstString(payload.order_id, payload.orderId, payload.invoice_id, payload.invoiceId, payload.sale_id, payload.saleId) ??
    subscriptionId ??
    "";
  const asRecord = (v: unknown): Record<string, unknown> | undefined =>
    v && typeof v === "object" ? (v as Record<string, unknown>) : undefined;
  const buyerEmail = firstString(
    payload.email, payload.buyer_email, payload.customer_email, payload.customerEmail,
    asRecord(payload.buyer)?.email, asRecord(payload.customer)?.email,
  )?.toLowerCase();

  if (!orderId && !subscriptionId) {
    // Payload irreconhecível — loga e responde 200 para não gerar retry infinito.
    console.warn("[kiwify-webhook] payload sem order_id/subscription_id", JSON.stringify(payload).slice(0, 500));
    return NextResponse.json({ ok: true, ignored: true });
  }

  const status = mapStatus(eventName || orderStatus, paid);
  if (status === "ended" && !/end|expir|cancel|fail|refus|overdue|late/i.test(`${eventName} ${orderStatus}`)) {
    // Sem sinal claro de encerramento e sem pagamento confirmado: ignora.
    return NextResponse.json({ ok: true, ignored: true });
  }

  let accessUntil = parseAccessUntil(
    payload.access_until, payload.accessUntil, payload.date_next_charge, payload.next_billing_date,
    payload.expires_at, payload.expire_at, payload.valid_until, payload.recurrence_end_at,
  );
  if (!accessUntil) {
    // Sem data no payload: estima um ciclo a partir de agora.
    const plan = inferPlan(payload);
    accessUntil = new Date(Date.now() + (plan === "annual" ? 365 : 30) * 24 * 60 * 60 * 1000);
  }

  const plan = inferPlan(payload);
  const raw = payload;

  // 1) Vínculo por tracking param: Kiwify permite params custom na URL de
  //    checkout (?sck= / ?src= / utm_content / custom1). Procuramos um id de
  //    profile válido.
  let profileId: string | undefined;
  const candidateIds = [
    payload.profile_id, payload.profileId, payload.user_id, payload.userId,
    payload.custom1, payload.custom2, payload.sck, payload.src, payload.utm_content,
  ].map((v) => firstString(v)).filter(Boolean) as string[];
  if (candidateIds.length > 0) {
    const found = await pool.query<{ id: string }>(
      `select id from profiles where id = any($1::text[]) limit 1`,
      [candidateIds],
    );
    profileId = found.rows[0]?.id;
  }

  // 2) Fallback: e-mail do comprador.
  if (!profileId && buyerEmail) {
    const found = await pool.query<{ id: string }>(
      `select id from profiles where lower(email) = $1 limit 1`,
      [buyerEmail],
    );
    profileId = found.rows[0]?.id;
  }

  const event = {
    eventType: eventName || `order_${orderStatus || "unknown"}`,
    subscriptionId: subscriptionId || undefined,
    orderId: orderId || undefined,
    plan,
    status,
    accessUntil,
    buyerEmail,
    profileId,
    raw,
  };

  try {
    if (profileId) {
      const result = await recordSubscriptionEvent(event);
      console.log(`[kiwify-webhook] ${result} event=${event.eventType} sub=${subscriptionId ?? "-"} order=${orderId} profile=${profileId}`);
    } else {
      // Sem usuário correspondente: registra o evento (dedup) e estaciona a
      // compra para claim posterior por e-mail.
      await recordSubscriptionEvent({ ...event, profileId: undefined });
      if (buyerEmail) {
        await parkPendingSubscription({ ...event, buyerEmail });
      }
      console.log(`[kiwify-webhook] pending event=${event.eventType} order=${orderId} email=${buyerEmail ?? "-"}`);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
    console.error("[kiwify-webhook] erro ao processar:", error);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
