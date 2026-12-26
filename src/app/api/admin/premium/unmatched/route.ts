import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { linkUnmatchedPayment, listUnmatchedPayments } from "@/lib/db/admin-premium";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    return jsonOk({ payments: await listUnmatchedPayments() });
  });
}

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);
    await linkUnmatchedPayment({
      pendingId: Number(body.pendingId),
      profileId: String(body.profileId ?? ""),
      adminId: admin.profileId,
    });
    return jsonOk({ ok: true });
  });
}
