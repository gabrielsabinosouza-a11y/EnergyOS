import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { grantCourtesy, revokeCourtesy } from "@/lib/db/admin-premium";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);
    const accessUntil = typeof body.accessUntil === "string" && body.accessUntil
      ? new Date(body.accessUntil)
      : null;
    const result = await grantCourtesy({
      profileId: String(body.profileId ?? ""),
      adminId: admin.profileId,
      reason: String(body.reason ?? ""),
      accessUntil: accessUntil && !Number.isNaN(accessUntil.getTime()) ? accessUntil : null,
    });
    return jsonOk(result, 201);
  });
}

export async function DELETE(request: NextRequest) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);
    await revokeCourtesy({
      grantId: Number(body.grantId),
      adminId: admin.profileId,
      reason: String(body.reason ?? ""),
    });
    return jsonOk({ ok: true });
  });
}
