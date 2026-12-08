import type { ProfileData } from "@/types";
import { getProfile } from "./profiles";
import { listAchievementProgress } from "./achievements";
import { getStreakInfo } from "./tasks";
import { getUserXP } from "./xp";
import { getLifetimeFocusMinutes } from "./focus";
import { todayIso } from "./dates";
import { resolveFeaturedAchievementIds } from "@/lib/profile-highlights";

export async function getProfileData(profileId: string): Promise<ProfileData> {
  const [user, achievements, xp, streak, lifetimeFocusMinutes] = await Promise.all([
    getProfile(profileId),
    listAchievementProgress(profileId),
    getUserXP(profileId),
    getStreakInfo(profileId, todayIso()),
    getLifetimeFocusMinutes(profileId),
  ]);
  const featuredAchievementIds = resolveFeaturedAchievementIds(
    achievements,
    user.featuredAchievementIds,
  );
  const achievementsById = new Map(achievements.map((achievement) => [achievement.id, achievement]));
  const featuredAchievements = featuredAchievementIds
    .map((id) => achievementsById.get(id))
    .filter((achievement) => achievement !== undefined);

  return {
    id: user.id,
    displayName: user.displayName,
    username: user.username,
    photoUrl: user.photoUrl,
    role: user.role,
    createdAt: user.createdAt,
    lastActiveAt: user.lastActiveAt,
    currentStreak: streak.currentStreak,
    longestStreak: Math.max(streak.longestStreak, user.longestStreak ?? 0),
    lifetimeFocusMinutes,
    equippedDecorationId: user.equippedDecorationId,
    timesTop1Global: user.timesTop1Global ?? 0,
    hasCustomBanner: user.hasCustomBanner ?? false,
    bannerImageUrl: user.bannerImageUrl,
    achievements,
    featuredAchievementIds,
    featuredAchievements,
    xp,
    maxRankTier: user.maxRankTier ?? 1,
    seenRankTier: user.seenRankTier ?? 1,
    isPremium: user.isPremium ?? false,
  };
}
