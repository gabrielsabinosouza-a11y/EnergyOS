import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { listAdminTeam, listAudit } from "@/lib/db/admin";

export async function GET(request: NextRequest) {
  return handleRoute(async () => {
    await requireAdmin(request);
    const limit = Number(request.nextUrl.searchParams.get("auditLimit")) || 50;
    const [team, audit] = await Promise.all([listAdminTeam(), listAudit(limit)]);
    return jsonOk({ team, audit });
  });
}
