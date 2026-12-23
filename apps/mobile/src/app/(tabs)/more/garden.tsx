import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { ApiError, api } from '@/shared/api';
import { Card, EmptyState, ErrorState, Screen, Text } from '@/shared/components';
import { useTheme } from '@/hooks/use-theme';
import {
  ENERGY_CONFIGS,
  energyStageToAuraStage,
  isEnergyType,
  mapGrowthStageToEnergyStage,
  type EnergyType,
  type GardenGrowthStage,
  type GardenStatus,
} from '@energyos/energy-domain';
import { EnergyArtwork } from '@/features/energy/energy-artwork';

type GardenEntry = {
  id: number;
  energyType: EnergyType;
  durationMinutes: number;
  reward: number;
  plantedAt: string;
  growthStage: GardenGrowthStage;
  status: GardenStatus;
};
type GardenEntryResponse = Omit<GardenEntry, 'energyType' | 'growthStage' | 'status'> & {
  energyType: string;
  growthStage: string;
  status: string;
};

const GARDEN_GROWTH_STAGES = new Set<string>(['sprout', 'young', 'mature']);
const GARDEN_STATUSES = new Set<string>(['growing', 'completed', 'gave_up', 'alive', 'withered']);

function isGardenGrowthStage(value: string): value is GardenGrowthStage {
  return GARDEN_GROWTH_STAGES.has(value);
}

function isGardenStatus(value: string): value is GardenStatus {
  return GARDEN_STATUSES.has(value);
}

function parseGardenEntry(entry: GardenEntryResponse): GardenEntry {
  if (
    !isEnergyType(entry.energyType) ||
    !isGardenGrowthStage(entry.growthStage) ||
    !isGardenStatus(entry.status)
  ) {
    throw new Error('A API retornou dados inválidos para uma energia do jardim.');
  }
  return {
    ...entry,
    energyType: entry.energyType,
    growthStage: entry.growthStage,
    status: entry.status,
  };
}

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Não foi possível carregar seu jardim.';
}

export default function GardenScreen() {
  const theme = useTheme();
  const [entries, setEntries] = useState<GardenEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.get<{ entries: GardenEntryResponse[] }>('/api/garden');
      setEntries(result.entries.map(parseGardenEntry));
      setError('');
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <Screen
      refreshControl={
        <RefreshControl
          colors={[theme.accent]}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
          refreshing={refreshing}
          tintColor={theme.accent}
        />
      }>
      <View style={styles.heading}>
        <Text color={theme.green} variant="eyebrow">SEU PROGRESSO FLORESCE</Text>
        <Text variant="title">Jardim</Text>
        <Text color={theme.textSecondary}>Cada sessão concluída pode cultivar uma nova energia.</Text>
      </View>
      {error ? <ErrorState description={error} onRetry={() => void load()} title="Jardim indisponível" /> : null}
      {!loading && !error && entries.length === 0 ? (
        <EmptyState description="Complete sessões de foco para cultivar seu jardim." title="Seu jardim está esperando" />
      ) : null}
      <View style={styles.grid}>
        {entries.map((entry) => (
          <Card key={entry.id} style={styles.plant}>
            <EnergyArtwork
              accessibilityLabel={`${ENERGY_CONFIGS[entry.energyType].label}, ${entry.growthStage}, ${entry.status}`}
              auraId={entry.energyType}
              size={112}
              stage={energyStageToAuraStage(
                mapGrowthStageToEnergyStage(entry.growthStage, entry.status),
              )}
            />
            <Text variant="label">{ENERGY_CONFIGS[entry.energyType].label}</Text>
            <Text color={theme.textSecondary}>{entry.growthStage} · {entry.status}</Text>
            <Text color={theme.accent} variant="caption">{entry.durationMinutes} min · +{entry.reward} energia</Text>
            <Text color={theme.textMuted} variant="caption">{new Date(entry.plantedAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</Text>
          </Card>
        ))}
      </View>
      {loading ? <Text color={theme.textSecondary}>Carregando jardim…</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 10, paddingTop: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  plant: { alignItems: 'center', flexBasis: '47%', flexGrow: 1, gap: 8 },
});
