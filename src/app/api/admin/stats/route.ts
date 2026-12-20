import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, badRequest } from "@/lib/http";
import { getAdminStats } from "@/lib/db/admin";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    const daysParam = Number(request.nextUrl.searchParams.get("days"));
    const days = Number.isFinite(daysParam) ? daysParam : 30;
    if (days !== 7 && days !== 30 && days !== 90) return badRequest("Período inválido. Use 7, 30 ou 90.");
    return jsonOk({ stats: await getAdminStats(days) });
  });
}
