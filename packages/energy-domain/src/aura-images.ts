import {
  ENERGY_CONFIGS,
  PREMIUM_AURA_TYPES,
  type EnergyConfig,
  type EnergyStage,
  type EnergyType,
} from "./energy-assets";

export type AuraStageName = "begin" | "mid" | "full" | "die";

export function energyStageToAuraStage(stage: EnergyStage): AuraStageName {
  switch (stage) {
    case "spark": return "begin";
    case "forming": return "mid";
    case "full": return "full";
    case "extinguished": return "die";
  }
}

interface StageAssetNames {
  newName: string;
  legacyKey: keyof EnergyConfig["assets"];
}

const STAGE_ASSET_NAMES: Record<AuraStageName, StageAssetNames> = {
  begin: { newName: "begin", legacyKey: "spark" },
  mid: { newName: "mid", legacyKey: "forming" },
  full: { newName: "full", legacyKey: "full" },
  die: { newName: "die", legacyKey: "extinguished" },
};

export function auraStageImageCandidates(
  auraId: string,
  stage: AuraStageName,
  cfg?: EnergyConfig,
): string[] {
  const config = cfg ?? (ENERGY_CONFIGS[auraId as EnergyType] ?? ENERGY_CONFIGS.flame);
  const { newName, legacyKey } = STAGE_ASSET_NAMES[stage];
  const first = `/energies/${auraId}/${auraId}_${newName}.png`;
  const fallback = config.assets[legacyKey] || config.assets.full;

  if ((PREMIUM_AURA_TYPES as readonly string[]).includes(auraId)) {
    return fallback ? [fallback] : [];
  }

  const fullAsset = config.assets.full;
  const variant = fullAsset
    ? `${fullAsset.slice(0, fullAsset.lastIndexOf("/") + 1)}${auraId}_${newName}.png`
    : null;
  const genericIsReal = fullAsset?.startsWith(`/energies/${auraId}/`) ?? false;
  const candidates: string[] = [];

  if (genericIsReal) candidates.push(first);
  if (variant && variant !== first) candidates.push(variant);
  if (!genericIsReal) candidates.push(first);
  if (fallback && !candidates.includes(fallback)) candidates.push(fallback);

  return candidates;
}
