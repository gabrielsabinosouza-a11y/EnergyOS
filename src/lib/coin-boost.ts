// ── Poção de Moedas em Dobro — shared config & metadata ─────────────────────
// Limited-event coin booster. All tunables live here so they can be
// adjusted without hunting through the codebase. Keep this file pure.
//
// Rules (server-enforced in src/lib/db/coin-boost.ts):
// - Applies to coins earned from completed tasks, focus sessions and habits.
// - Premium users get a PERMANENT 2x while their subscription grants access;
//   an active potion multiplies on top for a total of 4x. Free users get 2x
//   from the potion alone.
// - Free users buy the potion only while a limited event (season) is active;
//   Premium users can buy from 72h before the event starts until it ends.
// - A purchased potion lasts a full hour even if the event ends meanwhile.
// - Only one potion can be active at a time.

export const COIN_BOOST_ITEM_TYPE = "coin_boost_2x";

/** Purchase price, in coins. */
export const COIN_BOOST_COST = 225;

/** Inventory slots (unused potions) for free users. */
export const COIN_BOOST_SLOTS_FREE = 1;

/** Inventory slots for Premium users. */
export const COIN_BOOST_SLOTS_PREMIUM = 2;

/** Per-user inventory cap, resolved from entitlements. */
export function coinBoostMaxSlots(isPremium: boolean): number {
  return isPremium ? COIN_BOOST_SLOTS_PREMIUM : COIN_BOOST_SLOTS_FREE;
}

/** Duration of a single boost once activated, in milliseconds (60 minutes). */
export const COIN_BOOST_DURATION_MS = 60 * 60 * 1000;

/** Potion multiplier while active. */
export const COIN_BOOST_MULTIPLIER = 2;

/** Permanent coin multiplier for active Premium subscribers. */
export const PREMIUM_COIN_MULTIPLIER = 2;

/** Hard ceiling — premium 2x × potion 2x = 4x maximum. */
export const MAX_COIN_MULTIPLIER = 4;

// Item metadata for the store card.
export const COIN_BOOST_ITEM = {
  id: COIN_BOOST_ITEM_TYPE,
  name: "Poção de Moedas em Dobro",
  description:
    "Durante 60 minutos, toda moeda ganha em tarefas, foco e hábitos é multiplicada. Premium chega a 4x.",
  price: COIN_BOOST_COST,
  iconPath: "/double_coins/poison.png",
  accent: "#ffd76b",
  glow: "rgba(255,215,107,0.4)",
} as const;

/**
 * Resolve the effective coin multiplier. Premium permanent 2x and the potion
 * 2x multiply together, capped at MAX_COIN_MULTIPLIER (4x).
 */
export function resolveCoinMultiplier(isPremium: boolean, hasActiveBoost: boolean): number {
  const mult =
    (isPremium ? PREMIUM_COIN_MULTIPLIER : 1) *
    (hasActiveBoost ? COIN_BOOST_MULTIPLIER : 1);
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
