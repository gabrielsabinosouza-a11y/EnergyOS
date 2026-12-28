import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ApiError, api } from '@/shared/api';
import { Button, Card, ErrorState, Text } from '@/shared/components';
import { useTheme } from '@/hooks/use-theme';

type QuestMetric = string;

type DailyQuest = {
  id: number;
  title: string;
  description: string;
  type: string | null;
  metric?: QuestMetric | null;
  targetValue: number;
  coinReward: number;
};

type QuestProgress = {
  id: number;
  questId: number;
  currentValue: number;
  isCompleted: boolean;
  isClaimed: boolean;
  quest: DailyQuest;
};

type QuestsResponse = { quests: QuestProgress[]; date: string; resetAt?: string };

const QUEST_TITLES: Record<string, string> = {
  SESSIONS_COUNT: 'Complete sessões de foco',
  TOTAL_MINUTES: 'Acumule minutos de foco',
  ROOM_SESSION: 'Foque em uma sala',
};

const QUEST_DESCRIPTIONS: Record<string, string> = {
  SESSIONS_COUNT: 'Conclua sessões de foco hoje',
  TOTAL_MINUTES: 'Some o tempo de foco de hoje',
  ROOM_SESSION: 'Complete uma sessão em sala de foco',
};

function fmtHours(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

function progressText(quest: QuestProgress) {
  const target = quest.quest.metric === 'TOTAL_MINUTES'
    ? quest.quest.targetValue / 60
    : quest.quest.targetValue;
  const current = quest.quest.metric === 'TOTAL_MINUTES'
    ? quest.currentValue / 60
    : quest.currentValue;
  if (quest.quest.metric === 'TOTAL_MINUTES') {
    return `${fmtHours(Math.min(quest.currentValue, quest.quest.targetValue))}/${fmtHours(quest.quest.targetValue)}`;
  }
  return `${Math.min(Math.round(current), target)}/${target}`;
}

function progressPct(quest: QuestProgress) {
  if (quest.quest.targetValue <= 0) return 0;
  return Math.min(100, (quest.currentValue / quest.quest.targetValue) * 100);
}

export function DailyQuestsCard() {
  const theme = useTheme();
  const [quests, setQuests] = useState<QuestProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claimingId, setClaimingId] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api.get<QuestsResponse>('/api/daily-quests');
      setQuests(data.quests ?? []);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof ApiError ? loadError.message : 'Não foi possível carregar as missões.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.get<QuestsResponse>('/api/daily-quests')
      .then((data) => {
        if (!active) return;
        setQuests(data.quests ?? []);
        setError('');
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof ApiError ? loadError.message : 'Não foi possível carregar as missões.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function claim(quest: QuestProgress) {
    if (claimingId !== null || quest.isClaimed) return;
    if (quest.currentValue < quest.quest.targetValue) return;
    setClaimingId(quest.id);
    setNotice('');
    try {
      const result = await api.post<{ coinsAwarded: number; xpAwarded: number }>(
        `/api/daily-quests/${quest.id}`,
        {},
      );
      setQuests((current) =>
        current.map((item) =>
          item.id === quest.id ? { ...item, isClaimed: true, isCompleted: true } : item,
        ),
      );
      setNotice(`+${result.coinsAwarded} moedas · +${result.xpAwarded} XP`);
    } catch (claimError) {
      setError(claimError instanceof ApiError ? claimError.message : 'Não foi possível resgatar.');
    } finally {
      setClaimingId(null);
    }
  }

  if (loading) {
    return (
      <Card style={styles.section}>
        <Text variant="sectionTitle">Missões diárias</Text>
        <ActivityIndicator color={theme.accent} />
      </Card>
    );
  }

  if (error && quests.length === 0) {
    return (
      <Card style={styles.section}>
        <Text variant="sectionTitle">Missões diárias</Text>
        <ErrorState description={error} onRetry={() => { setLoading(true); void load(); }} title="Missões não carregaram" />
      </Card>
    );
  }

  return (
    <Card style={styles.section}>
      <View style={styles.header}>
        <Text variant="sectionTitle">Missões diárias</Text>
        <Text color={theme.textMuted} variant="caption">Renova à meia-noite</Text>
      </View>
      {quests.length === 0 ? (
        <Text color={theme.textSecondary}>Nenhuma missão disponível hoje.</Text>
      ) : (
        quests.map((quest) => {
          const completable = quest.currentValue >= quest.quest.targetValue && !quest.isClaimed;
          return (
            <View
              key={quest.id}
              style={[
                styles.quest,
                completable && { borderColor: 'rgba(251,191,36,0.5)', backgroundColor: 'rgba(251,191,36,0.05)' },
              ]}>
              <View style={styles.questBody}>
                <Text numberOfLines={1} variant="label">
                  {quest.quest.title || QUEST_TITLES[quest.quest.type ?? ''] || quest.quest.type || 'Missão'}
                </Text>
                <Text color={theme.textMuted} variant="caption">
                  {quest.quest.description || QUEST_DESCRIPTIONS[quest.quest.type ?? ''] || ''}
                </Text>
                <View style={styles.progressRow}>
                  <View style={[styles.progressTrack, { backgroundColor: theme.surfaceHover }]}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          backgroundColor: quest.isCompleted ? '#b69cff' : theme.accent,
                          width: `${progressPct(quest)}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text color={theme.textMuted} variant="caption">
                    {progressText(quest)}
                  </Text>
                </View>
              </View>
              {quest.isClaimed ? (
                <Text color={theme.green} variant="caption">Resgatado ✓</Text>
              ) : completable ? (
                <Button
                  loading={claimingId === quest.id}
                  onPress={() => void claim(quest)}
                  title={`Resgatar +${quest.quest.coinReward}`}
                  variant="secondary"
                />
              ) : (
                <Text color={theme.textMuted} variant="caption">+{quest.quest.coinReward} moedas</Text>
              )}
            </View>
          );
        })
      )}
      {notice ? (
        <Text accessibilityLiveRegion="polite" color={theme.green} variant="caption">
          {notice}
        </Text>
      ) : null}
      {error && quests.length > 0 ? (
        <Text accessibilityLiveRegion="polite" color={theme.red} variant="caption">
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  quest: {
    borderRadius: 14, borderWidth: 1, flexDirection: 'row',
    alignItems: 'center', gap: 12, padding: 14,
  },
  questBody: { flex: 1, gap: 4 },
  progressRow: { alignItems: 'center', flexDirection: 'row', gap: 8, marginTop: 6 },
  progressTrack: { borderRadius: 4, flex: 1, height: 6, overflow: 'hidden' },
  progressFill: { borderRadius: 4, height: '100%' },
});
