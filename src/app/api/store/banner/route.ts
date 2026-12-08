import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { AppError } from "@/lib/errors";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { readJsonBody } from "@/lib/http";
import { getBannerStatus, unlockBanner, updateBannerImage } from "@/lib/db/store";
import { tryCreateNotification } from "@/lib/db/notifications";

export async function GET(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const status = await getBannerStatus(profileId);
    return NextResponse.json(status);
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
    const body = await readJsonBody(request);
    if (body.action === "unlock") {
      const result = await unlockBanner(profileId);
      await tryCreateNotification({
        userId: profileId,
        type: "store_event",
        title: "Compra confirmada",
        body: "O recurso de banner personalizado foi desbloqueado.",
        data: { url: "/loja", itemType: "banner" },
        idempotencyKey: "store-banner:unlock",
      });
      return NextResponse.json(result);
    }
    if (body.action === "update" && body.imageUrl) {
      await updateBannerImage(profileId, body.imageUrl as string);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
