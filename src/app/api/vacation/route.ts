import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, routeContext } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getVacationStatus } from "@/lib/db/vacation";

export async function GET(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    return jsonOk(await getVacationStatus(profileId));
  }, routeContext(request, "/api/vacation"));
}
