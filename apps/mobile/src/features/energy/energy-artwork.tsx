import { Image } from "expo-image";
import { StyleSheet, View, type ImageStyle, type StyleProp } from "react-native";

import type { EnergyType } from "@energyos/energy-domain";
import type { AuraStageName } from "@energyos/energy-domain/aura-images";

import { useTheme } from "@/hooks/use-theme";
import { Text } from "@/shared/components";

import { getEnergyArtworkSource, getEnergyLabel } from "./artwork";

type EnergyArtworkProps = {
  auraId: EnergyType;
  stage: AuraStageName;
  size: number;
  accessibilityLabel?: string;
  style?: StyleProp<ImageStyle>;
};

const STAGE_LABELS: Record<AuraStageName, string> = {
  begin: "inicial",
  mid: "em crescimento",
  full: "completa",
  die: "interrompida",
};

export function EnergyArtwork({
  accessibilityLabel,
  auraId,
  size,
  stage,
  style,
}: EnergyArtworkProps) {
  const theme = useTheme();
  const source = getEnergyArtworkSource(auraId, stage);
  const label = accessibilityLabel ?? `${getEnergyLabel(auraId)}, fase ${STAGE_LABELS[stage]}`;
  if (!source) {
    return (
      <View
        accessibilityLabel={`${label}; imagem indisponível`}
        accessible
        style={[
          styles.placeholder,
          { borderColor: theme.border, height: size, width: size },
        ]}>
        <Text color={theme.textMuted} variant="caption">
          {getEnergyLabel(auraId).slice(0, 1)}
        </Text>
      </View>
    );
  }

  return (
    <Image
      accessibilityLabel={label}
      accessible
      contentFit="contain"
      source={source}
      style={[
        { height: size, opacity: stage === "die" ? 0.62 : 1, width: size },
        style,
      ]}
      transition={180}
    />
  );
}

const styles = StyleSheet.create({
  placeholder: {
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
  },
});
