import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import {
  AURA_DEFS,
  AURA_RARITY_COLORS,
  AURA_RARITY_LABELS,
  ENERGY_CONFIGS,
  ENERGY_TYPES,
  type AuraRarity,
  type EnergyType,
} from "@energyos/energy-domain";

import { useTheme } from "@/hooks/use-theme";
import { Button, Text } from "@/shared/components";

import { EnergyArtwork } from "./energy-artwork";

type AuraPickerModalProps = {
  visible: boolean;
  current: EnergyType;
  ownedAuras: readonly EnergyType[];
  seasonalAuraIds: readonly string[];
  onClose: () => void;
  onSelect: (auraId: EnergyType) => void;
  onOpenStore: () => void;
};

const RARITY_ORDER: AuraRarity[] = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "premium",
];

function isSeasonal(auraId: EnergyType) {
  return ENERGY_CONFIGS[auraId].assets.full.startsWith("/assets/seasons/");
}

export function AuraPickerModal({
  current,
  onClose,
  onOpenStore,
  onSelect,
  ownedAuras,
  seasonalAuraIds,
  visible,
}: AuraPickerModalProps) {
  const theme = useTheme();
  const visibleAuras = ENERGY_TYPES.filter((auraId) =>
    !isSeasonal(auraId) ||
    seasonalAuraIds.includes(auraId) ||
    ownedAuras.includes(auraId),
  );

  const groups = RARITY_ORDER.map((rarity) => ({
    rarity,
    auras: visibleAuras.filter((auraId) => AURA_DEFS[auraId].rarity === rarity),
  })).filter((group) => group.auras.length > 0);

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={visible}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="Fechar seleção de energia"
          accessibilityRole="button"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          style={[styles.panel, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text color={theme.textMuted} variant="eyebrow">PERSONALIZE SEU FOCO</Text>
              <Text variant="sectionTitle">Escolher energia</Text>
            </View>
            <Pressable
              accessibilityLabel="Fechar"
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.closeButton, { backgroundColor: theme.surfaceHover }]}>
              <Text color={theme.text} variant="label">×</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}>
            {groups.map(({ auras, rarity }) => {
              const rarityColor = AURA_RARITY_COLORS[rarity];
              return (
                <View key={rarity} style={styles.group}>
                  <View style={styles.groupHeading}>
                    <View style={[
                      styles.rarityChip,
                      { backgroundColor: rarityColor.bg, borderColor: rarityColor.border },
                    ]}>
                      <Text color={rarityColor.border} variant="caption">
                        {AURA_RARITY_LABELS[rarity]}
                      </Text>
                    </View>
                    <View style={[styles.divider, { backgroundColor: theme.border }]} />
                  </View>
                  {auras.map((auraId) => {
                    const config = ENERGY_CONFIGS[auraId];
                    const owned = ownedAuras.includes(auraId);
                    const selected = current === auraId;
                    return (
                      <Pressable
                        key={auraId}
                        accessibilityLabel={owned
                          ? `Selecionar ${config.label}${selected ? ", selecionada" : ""}`
                          : `${config.label} bloqueada. Abrir loja`}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => owned ? onSelect(auraId) : onOpenStore()}
                        style={({ pressed }) => [
                          styles.auraRow,
                          {
                            backgroundColor: selected ? config.glow : theme.surfaceHover,
                            borderColor: selected ? config.accent : theme.border,
                          },
                          pressed && styles.pressed,
                        ]}>
                        <EnergyArtwork auraId={auraId} size={56} stage="full" />
                        <View style={styles.auraCopy}>
                          <Text variant="label">{config.label}</Text>
                          <Text color={theme.textSecondary} variant="caption">
                            {owned
                              ? selected ? "Selecionada" : AURA_RARITY_LABELS[AURA_DEFS[auraId].rarity]
                              : `${AURA_RARITY_LABELS[AURA_DEFS[auraId].rarity]} · Loja`}
                          </Text>
                        </View>
                        <Text color={selected ? config.accent : theme.textMuted} variant="label">
                          {owned ? selected ? "✓" : "›" : "›"}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
          </ScrollView>

          <Button onPress={onOpenStore} title="Ver energias na loja" variant="secondary" />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.64)",
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: 10,
    paddingTop: 32,
  },
  panel: {
    borderRadius: 22,
    borderWidth: 1,
    gap: 16,
    maxHeight: "88%",
    padding: 18,
    width: "100%",
  },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  headerCopy: { gap: 5 },
  closeButton: { alignItems: "center", borderRadius: 24, height: 48, justifyContent: "center", width: 48 },
  list: { gap: 20, paddingBottom: 8 },
  group: { gap: 10 },
  groupHeading: { alignItems: "center", flexDirection: "row", gap: 10 },
  rarityChip: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
  divider: { flex: 1, height: 1 },
  auraRow: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    minHeight: 76,
    paddingHorizontal: 12,
  },
  auraCopy: { flex: 1, gap: 5 },
  pressed: { opacity: 0.78 },
});
