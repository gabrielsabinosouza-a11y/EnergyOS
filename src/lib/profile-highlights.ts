import type { AchievementProgress } from "@/types";

export const MAX_FEATURED_ACHIEVEMENTS = 6;

export interface UpdateFeaturedAchievementsInput {
  achievementIds: string[];
}

export type UpdateFeaturedAchievementsResult =
  | { ok: true; featuredAchievementIds: string[] }
  | { ok: false; error: string };

export type ToggleFeaturedAchievementResult =
  | { ok: true; achievementIds: string[] }
  | { ok: false; error: string };

export function resolveFeaturedAchievementIds(
  achievements: AchievementProgress[],
  storedIds: readonly string[] | null | undefined,
): string[] {
  const unlockedIds = new Set(
    achievements.filter((achievement) => achievement.unlockedTier > 0).map((achievement) => achievement.id),
  );
  const orderedIds = storedIds?.length
    ? storedIds
    : achievements
        .filter((achievement) => achievement.isFeatured && achievement.unlockedTier > 0)
        .sort((a, b) => (a.featuredOrder ?? 99) - (b.featuredOrder ?? 99))
        .map((achievement) => achievement.id);

  return [...new Set(orderedIds)]
    .filter((id) => unlockedIds.has(id))
    .slice(0, MAX_FEATURED_ACHIEVEMENTS);
}

export function toggleFeaturedAchievement(
  currentIds: readonly string[],
  achievementId: string,
  unlockedIds: ReadonlySet<string>,
): ToggleFeaturedAchievementResult {
  if (!unlockedIds.has(achievementId)) {
    return { ok: false, error: "Só é possível destacar conquistas desbloqueadas." };
  }

  const current = [...new Set(currentIds)];
  if (current.includes(achievementId)) {
    return { ok: true, achievementIds: current.filter((id) => id !== achievementId) };
  }
  if (current.length >= MAX_FEATURED_ACHIEVEMENTS) {
    return { ok: false, error: `Você já destacou ${MAX_FEATURED_ACHIEVEMENTS} conquistas.` };
  }
  return { ok: true, achievementIds: [...current, achievementId] };
}
