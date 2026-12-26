import { NextRequest, NextResponse } from "next/server";
import { verifyKiwifySignature } from "@/lib/kiwify-webhook";
import { processKiwifyPayload } from "@/lib/kiwify-process";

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

  const result = await processKiwifyPayload(payload);
  if (!result.ok) {
    return errorResponse(result.error ?? "processing_failed", result.status ?? 500);
  }
  return NextResponse.json({
    ok: true,
    duplicate: result.duplicate ?? false,
    stale: result.stale ?? false,
  });
}
