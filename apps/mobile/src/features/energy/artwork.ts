import {
  ENERGY_CONFIGS,
  type EnergyType,
} from "@energyos/energy-domain";
import {
  auraStageImageCandidates,
  type AuraStageName,
} from "@energyos/energy-domain/aura-images";
import type { ImageSourcePropType } from "react-native";

import { CHARACTER_ASSETS } from "./asset-registry.generated";

const LEGACY_EVENT_ASSETS: Partial<Record<EnergyType, Record<AuraStageName, string>>> = {
  jack_o_lantern: {
    begin: "/energies/EVENTS/halloween/abobbra_1.png",
    mid: "/energies/EVENTS/halloween/abobbra_2.png",
    full: "/energies/EVENTS/halloween/abobbra_2.png",
    die: "/energies/EVENTS/halloween/abobbra_1.png",
  },
  xmas_tree: {
    begin: "/energies/EVENTS/chritmas/arvore_natal/arvore_1.png",
    mid: "/energies/EVENTS/chritmas/arvore_natal/arvore_2.png",
    full: "/energies/EVENTS/chritmas/arvore_natal/arvore_3.png",
    die: "/energies/EVENTS/chritmas/arvore_natal/arvore_dead.png",
  },
  xmas_wreath: {
    begin: "/energies/EVENTS/chritmas/coroa_natal/cora_1.png",
    mid: "/energies/EVENTS/chritmas/coroa_natal/cora_2.png",
    full: "/energies/EVENTS/chritmas/coroa_natal/cora_3.png",
    die: "/energies/EVENTS/chritmas/coroa_natal/died.png",
  },
  santa_hat: {
    begin: "/energies/EVENTS/chritmas/gorro_papai_noel/gorro_1.png",
    mid: "/energies/EVENTS/chritmas/gorro_papai_noel/gorro_2.png",
    full: "/energies/EVENTS/chritmas/gorro_papai_noel/gorro_3.png",
    die: "/energies/EVENTS/chritmas/gorro_papai_noel/gorro_dead.png",
  },
  fireworks: {
    begin: "/energies/EVENTS/new_year/fireworks/fireworks_1.png",
    mid: "/energies/EVENTS/new_year/fireworks/fireworks_2.png",
    full: "/energies/EVENTS/new_year/fireworks/fireworks_3.png",
    die: "/energies/EVENTS/new_year/fireworks/fireworks_dead.png",
  },
  champagne: {
    begin: "/energies/EVENTS/new_year/champanhe/champanhe_1.png",
    mid: "/energies/EVENTS/new_year/champanhe/champanhe_2.png",
    full: "/energies/EVENTS/new_year/champanhe/champanhe_3.png",
    die: "/energies/EVENTS/new_year/champanhe/champanhe_dead.png",
  },
  midnight_clock: {
    begin: "/energies/EVENTS/new_year/relogio_meia_noite/relogio_1.png",
    mid: "/energies/EVENTS/new_year/relogio_meia_noite/relogio_2.png",
    full: "/energies/EVENTS/new_year/relogio_meia_noite/relogio_3.png",
    die: "/energies/EVENTS/new_year/relogio_meia_noite/relogio_dead.png",
  },
  easter_egg: {
    begin: "/energies/EVENTS/easter/ovo_pascoa/ovo_1.png",
    mid: "/energies/EVENTS/easter/ovo_pascoa/ovo_2.png",
    full: "/energies/EVENTS/easter/ovo_pascoa/ovo_3.png",
    die: "/energies/EVENTS/easter/ovo_pascoa/ovo_dead.png",
  },
  bunny: {
    begin: "/energies/EVENTS/easter/coelho/rabbit_1.png",
    mid: "/energies/EVENTS/easter/coelho/rabbi_2.png",
    full: "/energies/EVENTS/easter/coelho/rabiit_3.png",
    die: "/energies/EVENTS/easter/coelho/dead_rabbit.png",
  },
  easter_basket: {
    begin: "/energies/EVENTS/easter/cesta/cesta_1.png",
    mid: "/energies/EVENTS/easter/cesta/cesta_2.png",
    full: "/energies/EVENTS/easter/cesta/cesta_3.png",
    die: "/energies/EVENTS/easter/cesta/dead_cesta.png",
  },
};

export function getEnergyArtworkSource(
  auraId: EnergyType,
  stage: AuraStageName,
): ImageSourcePropType | null {
  const candidates = [
    ...auraStageImageCandidates(auraId, stage),
    ...(LEGACY_EVENT_ASSETS[auraId] ? [LEGACY_EVENT_ASSETS[auraId][stage]] : []),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    const source = CHARACTER_ASSETS[candidate];
    if (source) return source;
  }

  return null;
}

export function getEnergyLabel(auraId: EnergyType): string {
  return ENERGY_CONFIGS[auraId].label;
}
