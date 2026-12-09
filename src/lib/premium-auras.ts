import { PREMIUM_AURA_TYPES } from "@/lib/energy-assets";

const PREMIUM_AURA_SET = new Set<string>(PREMIUM_AURA_TYPES);

export function resolveOwnedAuras(ownedAuras: string[], isPremium: boolean): string[] {
  const nonPremiumOwned = ownedAuras.filter((aura) => !PREMIUM_AURA_SET.has(aura));
  return isPremium
    ? [...new Set([...nonPremiumOwned, ...PREMIUM_AURA_TYPES])]
    : nonPremiumOwned;
}
