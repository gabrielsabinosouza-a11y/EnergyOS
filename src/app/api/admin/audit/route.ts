import type { NextRequest } from "next/server";
import { requireOwner } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { listAudit } from "@/lib/db/admin";

/** Log de auditoria — somente o Owner pode ler. Admins não podem editar
 *  (não existe rota de escrita; o log só é inserido pelo servidor). */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireOwner(request);
    const limit = Number(request.nextUrl.searchParams.get("limit")) || 200;
    return jsonOk({ audit: await listAudit(limit) });
  });
}
