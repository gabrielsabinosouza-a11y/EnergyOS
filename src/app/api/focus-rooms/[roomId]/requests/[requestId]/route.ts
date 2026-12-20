import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk, readJsonBody, badRequest } from "@/lib/http";
import { respondToJoinRequest } from "@/lib/db/focus-rooms";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ roomId: string; requestId: string }> }) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    const { requestId } = await params;
    if (body.action !== "accept" && body.action !== "reject") return badRequest("Ação inválida.");
    return jsonOk({ request: await respondToJoinRequest(Number(requestId), profileId, body.action === "accept") });
  });
}
