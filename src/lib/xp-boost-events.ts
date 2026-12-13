import type { ActiveXPBoost } from "@/types";

export const XP_BOOST_INVENTORY_EVENT = "energyos:xp-boost-inventory";

export function publishXpBoostInventory(detail: {
  quantity: number;
  boost?: ActiveXPBoost | null;
}): void {
  window.dispatchEvent(new CustomEvent(XP_BOOST_INVENTORY_EVENT, { detail }));
}
