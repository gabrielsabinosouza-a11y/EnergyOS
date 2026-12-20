import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { listAdminTeam, listAudit } from "@/lib/db/admin";

/** Equipe admin/owner. O log de auditoria completo só vai para o Owner. */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const team = await listAdminTeam();
    if (admin.role !== "owner") {
      return jsonOk({ team, audit: [] });
    }
    const audit = await listAudit(100);
    return jsonOk({ team, audit });
  });
}
