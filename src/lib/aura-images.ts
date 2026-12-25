import {
  ENERGY_CONFIGS,
  type EnergyConfig,
  type EnergyType,
} from "@energyos/energy-domain/energy-assets";
import {
  auraStageImageCandidates,
  type AuraStageName,
} from "@energyos/energy-domain/aura-images";

export {
  auraStageImageCandidates,
  energyStageToAuraStage,
  type AuraStageName,
} from "@energyos/energy-domain/aura-images";

export function preloadAuraStageImages(auraId: string, cfg?: EnergyConfig): void {
  if (typeof window === "undefined" || !auraId) return;
  const resolvedConfig = cfg ?? ENERGY_CONFIGS[auraId as EnergyType] ?? ENERGY_CONFIGS.flame;
  const seen = new Set<string>();

  for (const stage of ["begin", "mid", "full", "die"] as const satisfies readonly AuraStageName[]) {
    for (const url of auraStageImageCandidates(auraId, stage, resolvedConfig)) {
      if (seen.has(url)) continue;
      seen.add(url);
      const image = new Image();
      image.src = url;
    }
  }
}
