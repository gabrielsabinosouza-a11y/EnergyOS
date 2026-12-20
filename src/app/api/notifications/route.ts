import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { markAllNotificationsRead, listNotifications } from "@/lib/db/notifications";
import { BadRequestError } from "@/lib/errors";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const params = request.nextUrl.searchParams;
    const rawLimit = Number(params.get("limit") ?? 20);
    const rawOffset = Number(params.get("offset") ?? 0);
    if (!Number.isInteger(rawLimit) || !Number.isInteger(rawOffset) || rawOffset < 0) {
      throw new BadRequestError("Paginação inválida.");
    }
    const limit = Math.min(50, Math.max(1, rawLimit));
    const result = await listNotifications(profileId, limit, rawOffset);
    return jsonOk({ ...result, hasMore: rawOffset + result.notifications.length < result.total });
  }, { route: "/api/notifications", method: "GET" });
}

export async function PATCH(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    if (body.action !== "read-all") throw new BadRequestError("Ação inválida.");
    await markAllNotificationsRead(profileId);
    return jsonOk({ ok: true });
  }, { route: "/api/notifications", method: "PATCH" });
}
