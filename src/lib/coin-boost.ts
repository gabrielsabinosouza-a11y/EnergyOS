// ── Poção de Moedas em Dobro — shared config & metadata ─────────────────────
// Limited-event 2x coin booster. All tunables live here so they can be
// adjusted without hunting through the codebase. Keep this file pure.
//
// Rules (server-enforced in src/lib/db/coin-boost.ts):
// - Applies to coins earned from completed tasks, focus sessions and habits.
// - Premium users get a PERMANENT 2x while their subscription grants access;
//   they can never buy the potion and multipliers never stack past 2x.
// - Free users buy the potion only while a limited event (season) is active.
// - A purchased potion lasts a full hour even if the event ends meanwhile.

import { XP_BOOST_COST } from "@/lib/xp-boost";
import { XP_BOOST_SLOTS_FREE } from "@/config/premium";

export const COIN_BOOST_ITEM_TYPE = "coin_boost_2x";

/** Purchase price, in coins — same as the double XP potion (single source). */
export const COIN_BOOST_COST = XP_BOOST_COST;

/** Inventory cap for free users (Premium cannot buy the potion at all). */
export const COIN_BOOST_MAX_HELD = XP_BOOST_SLOTS_FREE;

/** Duration of a single boost once activated, in milliseconds (60 minutes). */
export const COIN_BOOST_DURATION_MS = 60 * 60 * 1000;

/** Potion multiplier while active. */
export const COIN_BOOST_MULTIPLIER = 2;

/** Permanent coin multiplier for active Premium subscribers. */
export const PREMIUM_COIN_MULTIPLIER = 2;

/** Hard ceiling — multipliers never stack beyond this. */
export const MAX_COIN_MULTIPLIER = 2;

// Item metadata for the store card.
export const COIN_BOOST_ITEM = {
  id: COIN_BOOST_ITEM_TYPE,
  name: "Poção de Moedas em Dobro",
  description:
    "Durante 60 minutos, todo moeda ganha em tarefas, foco e hábitos vale o dobro. Disponível apenas durante eventos sazonais.",
  price: COIN_BOOST_COST,
  iconPath: "/double_coins/poison.png",
  accent: "#ffd76b",
  glow: "rgba(255,215,107,0.4)",
} as const;

/**
 * Resolve the effective coin multiplier. Premium permanent 2x and the potion
 * 2x never stack — the result is capped at MAX_COIN_MULTIPLIER.
 */
export function resolveCoinMultiplier(isPremium: boolean, hasActiveBoost: boolean): number {
  const mult = Math.max(
    isPremium ? PREMIUM_COIN_MULTIPLIER : 1,
    hasActiveBoost ? COIN_BOOST_MULTIPLIER : 1,
  );
  return Math.min(mult, MAX_COIN_MULTIPLIER);
}

/** True when a boost exists and its expiresAt is still in the future. */
export function isCoinBoostActive(
  boost: { expiresAt: string } | null | undefined,
  now = Date.now(),
): boolean {
  if (!boost?.expiresAt) return false;
  return new Date(boost.expiresAt).getTime() > now;
}
