import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { getPremiumSubscriptionDetail, listCourtesyGrants } from "@/lib/db/admin-premium";
import { ValidationError } from "@/lib/db/validation";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    const id = Number(request.nextUrl.searchParams.get("id"));
    const profileId = request.nextUrl.searchParams.get("profileId");
    if (profileId) {
      return jsonOk({ grants: await listCourtesyGrants(profileId) });
    }
    if (!Number.isFinite(id) || id <= 0) throw new ValidationError("id inválido.");
    const detail = await getPremiumSubscriptionDetail(id);
    if (!detail) throw new ValidationError("Assinatura não encontrada.");
    return jsonOk(detail);
  });
}
