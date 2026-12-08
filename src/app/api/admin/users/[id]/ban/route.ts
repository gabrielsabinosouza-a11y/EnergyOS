import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import { adminBanUser, adminUnbanUser, getAdminUserDetail } from "@/lib/db/admin";

/** Bane por X dias com motivo. DELETE desbane. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    const body = await readJsonBody(request);
    const days = Number(body.days);
    const reason = typeof body.reason === "string" ? body.reason : "";
    if (!Number.isFinite(days) || !reason) {
      throw new ValidationError("Informe a quantidade de dias e o motivo do banimento.");
    }
    await adminBanUser(admin.profileId, id, days, reason);
    return jsonOk({ ok: true, user: await getAdminUserDetail(id) });
  });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    await adminUnbanUser(admin.profileId, id);
    return jsonOk({ ok: true, user: await getAdminUserDetail(id) });
  });
}
