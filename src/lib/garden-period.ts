import type { GardenEntry } from "@/lib/db/focus";
import { isWithinPeriod, type IsoPeriod } from "@/lib/month-period";

/**
 * The single definition of "energies planted in a period". Both the garden
 * page and the recap must use this so their numbers can never disagree.
 */
export function selectPlantedEnergies(entries: GardenEntry[], period: IsoPeriod): GardenEntry[] {
  return entries.filter((entry) => isWithinPeriod(entry.plantedAt, period));
}

export function countPlantedEnergies(entries: GardenEntry[], period: IsoPeriod): number {
  return selectPlantedEnergies(entries, period).length;
}
