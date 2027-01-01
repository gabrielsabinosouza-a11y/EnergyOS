import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { AppError, BadRequestError } from "@/lib/errors";
import {
  getCoinBoostStoreStatus,
  purchaseCoinBoost,
} from "@/lib/db/coin-boost";
import { COIN_BOOST_ITEM_TYPE, COIN_BOOST_SLOTS_PREMIUM } from "@/lib/coin-boost";
import { tryCreateNotification } from "@/lib/db/notifications";
import { assertObject, parseNumber, ValidationError } from "@/lib/db/validation";

export async function GET(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const status = await getCoinBoostStoreStatus(profileId);
    return NextResponse.json(status);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[coin-boost GET] Unexpected error:", error);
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
    const quantity = parseNumber(payload.quantity, "Quantidade", {
      min: 1,
      max: COIN_BOOST_SLOTS_PREMIUM,
      integer: true,
    });
    if (typeof payload.idempotencyKey !== "string") {
      throw new BadRequestError("Chave de compra inválida.");
    }

    const result = await purchaseCoinBoost(profileId, quantity, payload.idempotencyKey);
    await tryCreateNotification({
      userId: profileId,
      type: "store_event",
      title: "Compra confirmada",
      body: `${quantity} poção${quantity === 1 ? "" : "ões"} de moedas em dobro adicionada${quantity === 1 ? "" : "s"} à sua mochila.`,
      data: { url: "/loja", itemType: COIN_BOOST_ITEM_TYPE, quantity },
      idempotencyKey: `store-coin-boost:${payload.idempotencyKey}`,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[coin-boost purchase POST] Unexpected error:", error);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
