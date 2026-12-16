import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { AppError, BadRequestError } from "@/lib/errors";
import { getActiveBoost, getUserPotionInventory, purchaseXpBoost } from "@/lib/db/xp-boost";
import { XP_BOOST_ITEM_TYPE } from "@/lib/xp-boost";
import { getEntitlements } from "@/lib/db/subscriptions";
import { assertObject, parseNumber, ValidationError } from "@/lib/db/validation";
import { tryCreateNotification } from "@/lib/db/notifications";
import { XP_BOOST_SLOTS_PREMIUM } from "@/config/premium";

export async function GET(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const [inventory, boost, entitlements] = await Promise.all([
      getUserPotionInventory(profileId),
      getActiveBoost(profileId),
      getEntitlements(profileId),
    ]);
    return NextResponse.json({
      quantity: inventory?.quantity ?? 0,
      itemType: XP_BOOST_ITEM_TYPE,
      boost,
      maxSlots: entitlements.maxXpBoostSlots,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const err = error as Record<string, unknown> | null | undefined;
    console.error("[xp-boost GET] Unexpected error:", {
      message: error instanceof Error ? error.message : String(error),
      code: typeof err?.code === "string" || typeof err?.code === "number" ? err.code : undefined,
      detail: typeof err?.detail === "string" ? err.detail : undefined,
      hint: typeof err?.hint === "string" ? err.hint : undefined,
      constraint: typeof err?.constraint === "string" ? err.constraint : undefined,
      table: typeof err?.table === "string" ? err.table : undefined,
      where: typeof err?.where === "string" ? err.where : undefined,
      stack: error instanceof Error ? error.stack : undefined,
    });
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

// Purchase payloads are a few hundred bytes; anything larger is abusive.
const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: NextRequest) {
  try {
    // Authenticate before touching the body so unauthenticated callers
    // cannot make the server buffer/parse arbitrary payloads.
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);

    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Payload muito grande." }, { status: 413 });
    }
    const raw = Buffer.from(await request.arrayBuffer());
    if (raw.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Payload muito grande." }, { status: 413 });
    }

    let body: unknown;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch (error) {
      if (error instanceof SyntaxError) throw new ValidationError("Corpo da requisição inválido.");
      throw error;
    }
    const payload = assertObject(body);
    // Absolute range check (free + premium bound). The per-user cap is
    // enforced inside purchaseXpBoost from the user's entitlements.
    const quantity = parseNumber(payload.quantity, "Quantidade", {
      min: 1,
      max: XP_BOOST_SLOTS_PREMIUM,
      integer: true,
    });
    if (typeof payload.idempotencyKey !== "string") {
      throw new BadRequestError("Chave de compra inválida.");
    }

    const result = await purchaseXpBoost(profileId, quantity, payload.idempotencyKey);
    await tryCreateNotification({
      userId: profileId,
      type: "store_event",
      title: "Compra confirmada",
      body: `${quantity} poção${quantity === 1 ? "" : "s"} de XP adicionada${quantity === 1 ? "" : "s"} à sua mochila.`,
      data: { url: "/loja", itemType: "xp_boost", quantity },
      idempotencyKey: `store-xp-boost:${payload.idempotencyKey}`,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const err = error as Record<string, unknown> | null | undefined;
    console.error("[xp-boost purchase POST] Unexpected error:", {
      message: error instanceof Error ? error.message : String(error),
      code: typeof err?.code === "string" || typeof err?.code === "number" ? err.code : undefined,
      detail: typeof err?.detail === "string" ? err.detail : undefined,
      hint: typeof err?.hint === "string" ? err.hint : undefined,
      constraint: typeof err?.constraint === "string" ? err.constraint : undefined,
      table: typeof err?.table === "string" ? err.table : undefined,
      where: typeof err?.where === "string" ? err.where : undefined,
      stack: error instanceof Error ? error.stack : undefined,
    });
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
