import {
  SHIELD_SLOTS_FREE,
  SHIELD_SLOTS_PREMIUM,
  VACATION_MAX_DAYS_PER_YEAR,
  STREAK_REPAIR_WINDOW_HOURS,
  STREAK_REPAIR_LIMIT_PER_PERIOD,
  XP_BOOST_SLOTS_FREE,
  XP_BOOST_SLOTS_PREMIUM,
  type SubscriptionStatus,
} from "@/config/premium";

/**
 * Entitlements do EnergyOS Premium — helpers ISOMÓRFICOS (sem acesso a banco):
 * podem ser usados no servidor e no cliente. O servidor é quem APLICA as regras;
 * a UI apenas reflete os valores retornados por /api/premium.
 */

export interface PremiumEntitlements {
  isPremium: boolean;
  /** Máximo de escudos de streak que o usuário pode possuir/comprar. */
  maxShieldSlots: number;
  /** Máximo de poções de XP em dobro que o usuário pode guardar. */
  maxXpBoostSlots: number;
  canUseVacationMode: boolean;
  canRepairStreak: boolean;
  canSyncGoogleCalendar: boolean;
  canUsePremiumThemes: boolean;
  showPremiumBadge: boolean;
}

export interface SubscriptionInfo {
  plan: "monthly" | "annual";
  status: SubscriptionStatus;
  accessUntil: string;
  startedAt: string | null;
  nextBillingAt: string | null;
  paymentStatus: string | null;
  provider: string;
}

export interface PremiumStatus {
  entitlements: PremiumEntitlements;
  subscription: SubscriptionInfo | null;
}

const FREE_ENTITLEMENTS: PremiumEntitlements = {
  isPremium: false,
  maxShieldSlots: SHIELD_SLOTS_FREE,
  maxXpBoostSlots: XP_BOOST_SLOTS_FREE,
  canUseVacationMode: false,
  canRepairStreak: false,
  canSyncGoogleCalendar: false,
  canUsePremiumThemes: false,
  showPremiumBadge: true,
};

const PREMIUM_ENTITLEMENTS: PremiumEntitlements = {
  isPremium: true,
  maxShieldSlots: SHIELD_SLOTS_PREMIUM,
  maxXpBoostSlots: XP_BOOST_SLOTS_PREMIUM,
  canUseVacationMode: true,
  canRepairStreak: false,
  canSyncGoogleCalendar: true,
  canUsePremiumThemes: true,
  showPremiumBadge: true,
};

export function entitlementsFor(isPremium: boolean): PremiumEntitlements {
  return isPremium ? { ...PREMIUM_ENTITLEMENTS } : { ...FREE_ENTITLEMENTS };
}

export function freeEntitlements(): PremiumEntitlements {
  return { ...FREE_ENTITLEMENTS };
}

/** Re-exporta os limites para consumidores que preferem um único import. */
export const PREMIUM_LIMITS = {
  SHIELD_SLOTS_FREE,
  SHIELD_SLOTS_PREMIUM,
  XP_BOOST_SLOTS_FREE,
  XP_BOOST_SLOTS_PREMIUM,
  VACATION_MAX_DAYS_PER_YEAR,
  STREAK_REPAIR_WINDOW_HOURS,
  STREAK_REPAIR_LIMIT_PER_PERIOD,
} as const;
