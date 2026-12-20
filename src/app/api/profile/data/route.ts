import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getProfileData } from "@/lib/db/profile-data";
import { handleRoute, jsonOk } from "@/lib/http";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId, displayName, email } = await requireAuth(request);
    await ensureUserBootstrap(profileId, displayName === null ? undefined : displayName, email === null ? undefined : email);
    return jsonOk({ profile: await getProfileData(profileId) });
  });
}
