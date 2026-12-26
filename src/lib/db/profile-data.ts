import type { ProfileData } from "@/types";
import { getProfile } from "./profiles";
import { listAchievementProgress } from "./achievements";
import { getStreakInfo } from "./tasks";
import { getUserXP } from "./xp";
import { getLifetimeFocusMinutes } from "./focus";
import { getPremiumStreak } from "./subscriptions";
import { todayIso } from "./dates";
import { resolveFeaturedAchievementIds } from "@/lib/profile-highlights";

/** Tiers do achievement "Membro Premium desde" (dias de Premium contínuo). */
export const PREMIUM_SINCE_THRESHOLDS = [90, 180, 365] as const;
/** Plano anual concede o tier máximo imediatamente (ver achievements.computeValues). */
const PREMIUM_SINCE_ANNUAL_TIER = PREMIUM_SINCE_THRESHOLDS.length;

export function premiumSinceTierForDays(days: number): number {
  let tier = 0;
  for (const threshold of PREMIUM_SINCE_THRESHOLDS) {
    if (days >= threshold) tier += 1;
    else break;
  }
  return tier;
}

export async function getProfileData(profileId: string): Promise<ProfileData> {
  const [user, achievements, xp, streak, lifetimeFocusMinutes, premiumStreak] = await Promise.all([
    getProfile(profileId),
    listAchievementProgress(profileId),
    getUserXP(profileId),
    getStreakInfo(profileId, todayIso()),
    getLifetimeFocusMinutes(profileId),
    getPremiumStreak(profileId),
  ]);
  const featuredAchievementIds = resolveFeaturedAchievementIds(
    achievements,
    user.featuredAchievementIds,
  );
  const achievementsById = new Map(achievements.map((achievement) => [achievement.id, achievement]));
  const featuredAchievements = featuredAchievementIds
    .map((id) => achievementsById.get(id))
    .filter((achievement) => achievement !== undefined);

  // Tier do "Membro Premium desde": dias da sequência atual, com o plano
  // anual garantindo o tier máximo de imediato.
  const maxPremiumSinceTier = Math.max(
    premiumSinceTierForDays(premiumStreak.days),
    premiumStreak.hasActiveAnnual ? PREMIUM_SINCE_ANNUAL_TIER : 0,
  );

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
    // Bio é um benefício Premium: ao expirar, fica oculta sem apagar o dado.
    bio: user.isPremium ? user.bio : undefined,
    maxPremiumSinceTier,
    seenPremiumSinceTier: user.seenPremiumSinceTier ?? 0,
  };
}
