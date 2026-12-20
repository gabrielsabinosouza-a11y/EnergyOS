import type { NextRequest } from "next/server";
import { requireOwner } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { listDeleteRequests } from "@/lib/db/admin";

/** Lista pedidos de exclusão pendentes (e decididos com ?all=1). Owner only. */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireOwner(request);
    const all = request.nextUrl.searchParams.get("all") === "1";
    return jsonOk({ requests: await listDeleteRequests(all) });
  });
}
