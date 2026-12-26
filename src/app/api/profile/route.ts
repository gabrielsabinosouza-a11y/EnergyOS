import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk, readJsonBody, routeContext } from "@/lib/http";
import { getProfile, upsertAndGetProfile, updateDisplayName, updatePhotoUrl, updateFeaturedAchievements, updateSeenRankTier, updateSeenPremiumSinceTier, updateBio } from "@/lib/db/profiles";
import { assertObject, parseTitle, ValidationError } from "@/lib/db/validation";
import type { UpdateFeaturedAchievementsInput } from "@/lib/profile-highlights";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId, displayName, email } = await requireAuth(request);
    await ensureUserBootstrap(profileId, displayName === null ? undefined : displayName, email === null ? undefined : email);
    return jsonOk({ user: await upsertAndGetProfile(profileId, displayName === null ? undefined : displayName, email === null ? undefined : email) });
  }, routeContext(request, "/api/profile"));
}

export async function PATCH(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId, displayName, email } = await requireAuth(request);
    const body = assertObject(await readJsonBody(request));
    // Bio é salva isoladamente: não passa pelo upsert para não tocar em
    // nenhum outro campo do perfil (displayName, email, foto etc.).
    if (body.bio !== undefined) {
      if (typeof body.bio !== "string") throw new ValidationError("Bio inválida.");
      return jsonOk({ user: await updateBio(profileId, body.bio) });
    }
    await upsertAndGetProfile(profileId, displayName === null ? undefined : displayName, email === null ? undefined : email);
    if (body.photoUrl !== undefined) {
      return jsonOk({ user: await updatePhotoUrl(profileId, String(body.photoUrl)) });
    }
    if (body.displayName !== undefined) {
      return jsonOk({ user: await updateDisplayName(profileId, parseTitle(body.displayName, "Nome")) });
    }
    if (body.featuredAchievements !== undefined) {
      if (!Array.isArray(body.featuredAchievements) || body.featuredAchievements.some((id) => typeof id !== "string")) {
        throw new ValidationError("Destaques inválidos.");
      }
      const input: UpdateFeaturedAchievementsInput = { achievementIds: body.featuredAchievements };
      return jsonOk({ ok: true, user: await updateFeaturedAchievements(profileId, input.achievementIds) });
    }
    if (typeof body.seenRankTier === "number") {
      return jsonOk({ user: await updateSeenRankTier(profileId, body.seenRankTier) });
    }
    if (typeof body.seenPremiumSinceTier === "number") {
      return jsonOk({ user: await updateSeenPremiumSinceTier(profileId, body.seenPremiumSinceTier) });
    }
    return jsonOk({ user: await getProfile(profileId) });
  }, routeContext(request, "/api/profile"));
}
