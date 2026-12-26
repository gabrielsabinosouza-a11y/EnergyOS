import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk, readJsonBody, routeContext } from "@/lib/http";
import {
  getProfile,
  upsertAndGetProfile,
  updatePhotoUrl,
  updateFeaturedAchievements,
  updateSeenRankTier,
  updateSeenPremiumSinceTier,
  updateProfileFields,
} from "@/lib/db/profiles";
import { assertObject, ValidationError } from "@/lib/db/validation";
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
    // Perfil (nome, username e/ou bio) é salvo em uma única instrução SQL:
    // ou tudo é atualizado, ou nada é. Campos não enviados não são tocados.
    const hasProfileFields =
      body.displayName !== undefined || body.username !== undefined || body.bio !== undefined;
    if (hasProfileFields) {
      if (body.displayName !== undefined && typeof body.displayName !== "string") {
        throw new ValidationError("Nome inválido.");
      }
      if (body.username !== undefined && typeof body.username !== "string") {
        throw new ValidationError("Username inválido.");
      }
      if (body.bio !== undefined && typeof body.bio !== "string") {
        throw new ValidationError("Bio inválida.");
      }
      // Mantém o bootstrap de perfil existente ao editar o nome.
      if (body.displayName !== undefined) {
        await upsertAndGetProfile(profileId, displayName === null ? undefined : displayName, email === null ? undefined : email);
      }
      return jsonOk({
        user: await updateProfileFields(profileId, {
          displayName: body.displayName as string | undefined,
          username: body.username as string | undefined,
          bio: body.bio as string | undefined,
        }),
      });
    }
    await upsertAndGetProfile(profileId, displayName === null ? undefined : displayName, email === null ? undefined : email);
    if (body.photoUrl !== undefined) {
      return jsonOk({ user: await updatePhotoUrl(profileId, String(body.photoUrl)) });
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
