import { NextRequest, NextResponse } from "next/server";
import { verifyKiwifySignature } from "@/lib/kiwify-webhook";
import { processKiwifyPayload } from "@/lib/kiwify-process";
import pool from "@/lib/db";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;

function errorResponse(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function minimalPayload(payload: unknown) {
  const p = (payload ?? {}) as Record<string, unknown>;
  const sub = (p.Subscription ?? {}) as Record<string, unknown>;
  const customer = (p.Customer ?? p.customer ?? {}) as Record<string, unknown>;
  return {
    webhook_event_type: p.webhook_event_type ?? null,
    order_id: p.order_id ?? null,
    subscription_id: p.subscription_id ?? sub.id ?? null,
    buyer_email: customer.email ?? p.email ?? p.buyer_email ?? null,
    order_status: p.order_status ?? null,
  };
}

/**
 * Rota canônica do webhook Kiwify. Diferença para a legada: cada evento
 * verificado é gravado na kiwify_webhook_inbox ANTES de processar — se o
 * processamento falhar, o evento fica 'failed' e pode ser reprocessado.
 * Retorna 2xx assim que o evento está salvo; erros de processamento não
 * geram retry infinito do provedor.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.KIWIFY_WEBHOOK_TOKEN;
  if (!secret) {
    console.error("[kiwify-webhook] KIWIFY_WEBHOOK_TOKEN is not configured");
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

  const minimal = minimalPayload(payload);
  let inboxId: number;
  try {
    const ins = await pool.query<{ id: string }>(
      `insert into kiwify_webhook_inbox
         (event_type, order_id, subscription_id, buyer_email, payload)
       values ($1, $2, $3, $4, $5) returning id`,
      [
        String(minimal.webhook_event_type ?? "unknown"),
        minimal.order_id ? String(minimal.order_id) : null,
        minimal.subscription_id ? String(minimal.subscription_id) : null,
        minimal.buyer_email ? String(minimal.buyer_email).toLowerCase() : null,
        JSON.stringify(minimal),
      ],
    );
    inboxId = Number(ins.rows[0].id);
  } catch (error) {
    console.error("[kiwify-webhook] Failed to persist inbox event", error);
    return errorResponse("inbox_write_failed", 500);
  }

  const result = await processKiwifyPayload(payload);
  try {
    await pool.query(
      `update kiwify_webhook_inbox
       set status = $2, error = $3, attempts = attempts + 1, processed_at = now()
       where id = $1`,
      [inboxId, result.ok ? "processed" : "failed", result.error ?? null],
    );
  } catch (error) {
    console.error("[kiwify-webhook] Failed to update inbox status", error);
  }

  // 2xx assim que o evento está salvo — falhas de processamento ficam
  // registradas como 'failed' para replay manual, sem retry do provedor.
  return NextResponse.json({
    ok: true,
    inboxId,
    duplicate: result.duplicate ?? false,
    stale: result.stale ?? false,
    processingError: result.ok ? undefined : result.error,
  });
}
