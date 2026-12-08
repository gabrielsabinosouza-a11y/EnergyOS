import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { AppError } from "@/lib/errors";
import { purchaseShield, getShieldCount } from "@/lib/db/store";
import { tryCreateNotification } from "@/lib/db/notifications";

export async function GET(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const count = await getShieldCount(profileId);
    return NextResponse.json({ shieldCount: count });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const result = await purchaseShield(profileId);
    await tryCreateNotification({
      userId: profileId,
      type: "store_event",
      title: "Compra confirmada",
      body: "Um escudo de streak foi adicionado à sua coleção.",
      data: { url: "/loja", itemType: "streak_shield", shieldCount: result.shieldCount },
      idempotencyKey: `store-shield:${result.shieldCount}:${result.balance}`,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
