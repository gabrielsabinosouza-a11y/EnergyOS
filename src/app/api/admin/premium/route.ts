import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { getPremiumStats, listPremiumAdmin } from "@/lib/db/admin-premium";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    const sp = request.nextUrl.searchParams;
    if (sp.get("stats") === "1") {
      return jsonOk(await getPremiumStats());
    }
    return jsonOk(
      await listPremiumAdmin({
        search: sp.get("search") ?? undefined,
        status: sp.get("status") ?? undefined,
        plan: sp.get("plan") ?? undefined,
        sort: sp.get("sort") ?? undefined,
        dir: sp.get("dir") === "asc" ? "asc" : "desc",
        page: Number(sp.get("page")) || 1,
        pageSize: Number(sp.get("pageSize")) || 25,
      }),
    );
  });
}
