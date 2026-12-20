import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk } from "@/lib/http";
import { getGroupMemberContributions, type Period } from "@/lib/db/group-leaderboard";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const { id } = await params;
    const period = (request.nextUrl.searchParams.get("period") as Period) ?? "ALL_TIME";
    const result = await getGroupMemberContributions(profileId, Number(id), period);
    return jsonOk(result);
  });
}
