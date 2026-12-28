import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';

import { router } from 'expo-router';

import { useAuth } from '@/auth/context';
import { ApiError, api } from '@/shared/api';
import {
  Button,
  Card,
  ErrorState,
  Screen,
  Skeleton,
  StatCard,
  Text,
} from '@/shared/components';
import { DailyQuestsCard } from '@/features/dashboard/daily-quests-card';
import { KanbanCard } from '@/features/dashboard/kanban-card';
import { HabitItem } from '@/features/dashboard/habit-item';
import type {
  CheckinResponse,
  DailyHabit,
  DailyHabitCreateResponse,
  DailyHabitProgressResponse,
  DailyHabitsResponse,
  DashboardSnapshot,
  DashboardTask,
} from '@/features/dashboard/types';
import { useTheme } from '@/hooks/use-theme';

const streakIcon = require('../../../assets/energyos/streak/alive.png');
const focusIcon = require('../../../assets/energyos/stats/focus.png');

// Same options as the website dashboard check-in (src/app/dashboard/page.tsx).
const SLEEP_OPTIONS = [
  { label: 'Menos de 6h', sublabel: 'Descanso insuficiente', hours: 5, image: require('../../../assets/landing/bad_sleep.png'), color: '#f87171' },
  { label: '6 a 7 horas', sublabel: 'Pode melhorar', hours: 6.5, image: require('../../../assets/landing/quite_sleep.png'), color: '#fbbf24' },
  { label: '7 a 8 horas', sublabel: 'Ideal para foco', hours: 7.5, image: require('../../../assets/landing/good_sleep.png'), color: '#71d4ff' },
  { label: 'Mais de 8h', sublabel: 'Descanso completo', hours: 8.5, image: require('../../../assets/landing/very_good_sleep.png'), color: '#b69cff' },
] as const;

function todayIso() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function todayLabel() {
  return new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
}

function greeting(name: string | null | undefined) {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const first = (name ?? '').trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

function getErrorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Ocorreu um erro inesperado. Tente novamente.';
}

export default function TodayScreen() {
  const theme = useTheme();
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [sleepHours, setSleepHours] = useState<number | null>(null);
  const [checkinSaved, setCheckinSaved] = useState(false);
  const [streakModalOpen, setStreakModalOpen] = useState(false);
  const [savingCheckin, setSavingCheckin] = useState(false);
  const [checkinMessage, setCheckinMessage] = useState('');
  const [taskPendingId, setTaskPendingId] = useState<number | null>(null);
  const [taskError, setTaskError] = useState('');
  const [dailyHabits, setDailyHabits] = useState<DailyHabit[]>([]);
  const [dailyHabitsLoading, setDailyHabitsLoading] = useState(true);
  const [dailyHabitsError, setDailyHabitsError] = useState('');
  const [dailyHabitPendingId, setDailyHabitPendingId] = useState<number | null>(null);
  const [dailyHabitNotice, setDailyHabitNotice] = useState('');
  const [habitDraft, setHabitDraft] = useState('');
  const [savingHabit, setSavingHabit] = useState(false);

  const requestSnapshot = useCallback(() => api.get<DashboardSnapshot>('/api/dashboard'), []);
  const requestDailyHabits = useCallback(
    () => api.get<DailyHabitsResponse>('/api/daily-tasks'),
    [],
  );

  const loadSnapshot = useCallback(async () => {
    try {
      const data = await requestSnapshot();
      setError('');
      setSnapshot(data);
      const today = data.checkins.find((c) => c.checkinDate === todayIso());
      if (today?.sleepHours != null) {
        const opt = SLEEP_OPTIONS.find((o) => Math.abs(o.hours - today.sleepHours!) < 0.75);
        if (opt) setSleepHours(opt.hours);
        setCheckinSaved(true);
      }
    } catch (loadError) {
      setError(getErrorMessage(loadError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [requestSnapshot]);

  const loadDailyHabits = useCallback(async () => {
    setDailyHabitsLoading(true);
    try {
      const result = await requestDailyHabits();
      setDailyHabits(result.tasks);
      setDailyHabitsError('');
    } catch (loadError) {
      setDailyHabitsError(getErrorMessage(loadError));
    } finally {
      setDailyHabitsLoading(false);
    }
  }, [requestDailyHabits]);

  useEffect(() => {
    let active = true;
    requestSnapshot()
      .then((data) => {
        if (!active) return;
        setError('');
        setSnapshot(data);
      })
      .catch((loadError: unknown) => {
        if (active) setError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        setRefreshing(false);
      });

    return () => {
      active = false;
    };
  }, [requestSnapshot]);

  useEffect(() => {
    let active = true;
    requestDailyHabits()
      .then((result) => {
        if (!active) return;
        setDailyHabits(result.tasks);
        setDailyHabitsError('');
      })
      .catch((loadError: unknown) => {
        if (active) setDailyHabitsError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (active) setDailyHabitsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [requestDailyHabits]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setError('');
    void Promise.all([loadSnapshot(), loadDailyHabits()]).finally(() => setRefreshing(false));
  }, [loadDailyHabits, loadSnapshot]);

  async function saveCheckin() {
    if (sleepHours === null || savingCheckin || checkinSaved) return;
    setSavingCheckin(true);
    setCheckinMessage('');
    setError('');
    try {
      const result = await api.post<CheckinResponse>('/api/checkins', { sleepHours });
      setCheckinSaved(true);
      setCheckinMessage(
        `Check-in salvo! +${result.xpAwarded} XP · +${result.coinsAwarded} moedas.`,
      );
      await loadSnapshot();
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setSavingCheckin(false);
    }
  }

  async function completeTask(task: DashboardTask) {
    if (taskPendingId !== null || task.completedAt) return;
    setTaskPendingId(task.id);
    setTaskError('');
    try {
      await api.post<{ task: DashboardTask }>(`/api/tasks/${task.id}/complete`, {
        completed: true,
      });
      await loadSnapshot();
    } catch (completeError) {
      setTaskError(getErrorMessage(completeError));
    } finally {
      setTaskPendingId(null);
    }
  }

  async function updateDailyHabit(habit: DailyHabit, completedCount: number) {
    if (dailyHabitPendingId !== null || completedCount === habit.completedCount) return;
    setDailyHabitPendingId(habit.id);
    setDailyHabitsError('');
    setDailyHabitNotice('');
    try {
      const result = await api.patch<DailyHabitProgressResponse>(
        `/api/daily-tasks/${habit.id}`,
        { completedCount },
      );
      setDailyHabits((current) =>
        current.map((item) => (item.id === habit.id ? result.task : item)),
      );
      const rewards = [
        result.xpAwarded > 0 ? `+${result.xpAwarded} XP` : '',
        result.coinsAwarded > 0 ? `+${result.coinsAwarded} moedas` : '',
      ].filter(Boolean);
      setDailyHabitNotice(
        rewards.length > 0 ? `Progresso salvo · ${rewards.join(' · ')}` : 'Progresso salvo.',
      );
    } catch (updateError) {
      setDailyHabitsError(getErrorMessage(updateError));
    } finally {
      setDailyHabitPendingId(null);
    }
  }

  async function createDailyHabit() {
    const title = habitDraft.trim();
    if (!title || savingHabit) return;
    setSavingHabit(true);
    setDailyHabitsError('');
    setDailyHabitNotice('');
    try {
      const result = await api.post<DailyHabitCreateResponse>('/api/daily-tasks', { title });
      setDailyHabits((current) => [...current, result.task]);
      setHabitDraft('');
      setDailyHabitNotice('Hábito criado.');
    } catch (createError) {
      setDailyHabitsError(getErrorMessage(createError));
    } finally {
      setSavingHabit(false);
    }
  }

  if (loading && !snapshot) {
    return (
      <Screen>
        <View style={styles.heading}>
          <Skeleton style={styles.eyebrowSkeleton} />
          <Skeleton style={styles.titleSkeleton} />
          <Skeleton style={styles.copySkeleton} />
        </View>
        <Skeleton style={styles.summarySkeleton} />
        <Skeleton style={styles.cardSkeleton} />
        <Skeleton style={styles.cardSkeleton} />
      </Screen>
    );
  }

  if (!snapshot) {
    return (
      <Screen>
        <ErrorState
          description={error || 'Não foi possível carregar seu painel.'}
          onRetry={() => {
            setLoading(true);
            void loadSnapshot();
          }}
          title="Seu painel não carregou"
        />
      </Screen>
    );
  }

  return (
    <Screen
      refreshControl={
        <RefreshControl
          colors={[theme.accent]}
          onRefresh={refresh}
          refreshing={refreshing}
          tintColor={theme.accent}
        />
      }>
      <View style={styles.heading}>
        <Text color={theme.accent} variant="eyebrow">
          {todayLabel().toUpperCase()}
        </Text>
        <Text variant="title">
          {greeting(user?.displayName)}
          <Text color={theme.orange}>.</Text>
        </Text>
      </View>

      <View style={styles.stats}>
        <StatCard
          color={theme.orange}
          icon={streakIcon}
          label="SEQUÊNCIA"
          value={`${snapshot.streak.currentStreak} dias`}
        />
        <StatCard
          color={theme.purple}
          icon={focusIcon}
          label="FOCO NA SEMANA"
          value={`${snapshot.weeklyFocusMinutes} min`}
        />
      </View>

      <Card style={styles.section}>
        <View style={styles.checkinHeader}>
          <View style={{ flex: 1 }}>
            <Text color={theme.accent} variant="eyebrow">
              CHECK-IN DIÁRIO
            </Text>
            <Text color={theme.textSecondary} variant="caption">
              Isso nos ajuda a ajustar suas metas de foco hoje
            </Text>
          </View>
          <Pressable
            accessibilityLabel={`Sequência de ${snapshot.streak.currentStreak} dias. Toque para detalhes.`}
            accessibilityRole="button"
            onPress={() => setStreakModalOpen(true)}
            style={[styles.streakBadge, { borderColor: theme.border }]}>
            <Image source={streakIcon} style={styles.streakIcon} contentFit="contain" />
            <Text color={theme.orange} variant="label">
              {snapshot.streak.currentStreak}
            </Text>
            <Text color={theme.textMuted} variant="caption">
              {snapshot.streak.todayQualified ? 'salvo' : 'dias'}
            </Text>
          </Pressable>
        </View>

        <Text variant="sectionTitle">Como você dormiu na noite passada?</Text>
        <View accessibilityRole="radiogroup" style={styles.sleepGrid}>
          {SLEEP_OPTIONS.map((opt) => {
            const selected = sleepHours === opt.hours;
            return (
              <Pressable
                accessibilityLabel={`${opt.label}. ${opt.sublabel}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled: savingCheckin || checkinSaved }}
                disabled={savingCheckin || checkinSaved}
                key={opt.label}
                onPress={() => setSleepHours(opt.hours)}
                style={[
                  styles.sleepOption,
                  {
                    borderColor: selected ? opt.color : theme.border,
                    backgroundColor: selected ? `${opt.color}14` : theme.surfaceHover,
                  },
                ]}>
                <Image source={opt.image} style={styles.sleepImage} contentFit="contain" />
                <Text color={selected ? opt.color : theme.text} variant="label">
                  {opt.label}
                </Text>
                <Text color={theme.textMuted} variant="caption">
                  {opt.sublabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Button
          disabled={sleepHours === null}
          loading={savingCheckin}
          onPress={saveCheckin}
          title={checkinSaved ? 'Check-in salvo' : 'Salvar check-in'}
          variant={checkinSaved ? 'secondary' : 'primary'}
        />
        {checkinMessage ? (
          <Text accessibilityLiveRegion="polite" color={theme.green}>
            {checkinMessage}
          </Text>
        ) : null}
      </Card>

      <DailyQuestsCard />

      <KanbanCard />

      <Card style={styles.section}>
        <View style={styles.row}>
          <Text variant="sectionTitle">Tarefas de hoje</Text>
          <Text color={theme.textSecondary} variant="caption">
            {snapshot.taskProgress.completed}/{snapshot.taskProgress.total}
          </Text>
        </View>
        {snapshot.tasks.length === 0 ? (
          <Text color={theme.textSecondary}>Você ainda não tem tarefas para hoje.</Text>
        ) : (
          snapshot.tasks.map((task) => {
            const completed = Boolean(task.completedAt);
            const pending = taskPendingId === task.id;
            return (
              <View key={task.id} style={[styles.task, { borderTopColor: theme.border }]}>
                <View style={styles.taskCopy}>
                  <Text color={completed ? theme.textMuted : theme.text} variant="label">
                    {task.title}
                  </Text>
                  {task.startTime ? (
                    <Text color={theme.textMuted} variant="caption">
                      {task.startTime}
                      {task.endTime ? ` – ${task.endTime}` : ''}
                    </Text>
                  ) : null}
                </View>
                {completed ? (
                  <Text color={theme.green} variant="caption">
                    Concluída
                  </Text>
                ) : (
                  <Pressable
                    accessibilityLabel={`Concluir tarefa: ${task.title}`}
                    accessibilityRole="button"
                    accessibilityState={{ busy: pending, disabled: taskPendingId !== null }}
                    disabled={taskPendingId !== null}
                    onPress={() => void completeTask(task)}
                    style={[styles.complete, { borderColor: theme.accent }]}>
                    {pending ? (
                      <ActivityIndicator color={theme.accent} size="small" />
                    ) : (
                      <Text color={theme.accent} variant="caption">
                        Concluir
                      </Text>
                    )}
                  </Pressable>
                )}
              </View>
            );
          })
        )}
        {taskError ? (
          <Text accessibilityLiveRegion="polite" color={theme.red}>
            {taskError}
          </Text>
        ) : null}
      </Card>

      <View style={styles.duoRow}>
        <Pressable
          accessibilityLabel="Abrir timer de foco"
          onPress={() => router.push('/(tabs)/focus')}
          style={[styles.duoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Image source={focusIcon} style={styles.duoIcon} contentFit="contain" />
          <Text variant="label">Foco</Text>
          <Text color={theme.textMuted} variant="caption">{snapshot.weeklyFocusMinutes} min esta semana</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Abrir metas"
          onPress={() => router.push('/more/goals')}
          style={[styles.duoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Image source={require('../../../assets/landing/target.png')} style={styles.duoIcon} contentFit="contain" />
          <Text variant="label">Metas</Text>
          <Text color={theme.textMuted} variant="caption">Acompanhe seu progresso</Text>
        </Pressable>
      </View>

      <Card style={styles.section}>
        <Text variant="sectionTitle">Hábitos de hoje</Text>
        <Text color={theme.textSecondary}>
          Seus check-ins e recompensas são registrados pela sua conta.
        </Text>
        {dailyHabitsLoading ? (
          <Skeleton style={styles.habitsSkeleton} />
        ) : dailyHabitsError && dailyHabits.length === 0 ? (
          <ErrorState
            description={dailyHabitsError}
            onRetry={() => void loadDailyHabits()}
            title="Não foi possível carregar seus hábitos"
          />
        ) : dailyHabits.length === 0 ? (
          <Text color={theme.textSecondary}>Nenhum hábito está programado para hoje.</Text>
        ) : (
          dailyHabits.map((habit) => {
            const pending = dailyHabitPendingId === habit.id;
            return (
              <HabitItem
                busy={pending}
                disabled={dailyHabitPendingId !== null}
                habit={habit}
                key={habit.id}
                onDecrement={() => void updateDailyHabit(habit, habit.completedCount - 1)}
                onIncrement={() => void updateDailyHabit(habit, habit.completedCount + 1)}
              />
            );
          })
        )}
        <View style={styles.createHabit}>
          <TextInput
            accessibilityLabel="Nome do novo hábito"
            editable={!savingHabit}
            maxLength={40}
            onChangeText={setHabitDraft}
            onSubmitEditing={() => void createDailyHabit()}
            placeholder="Criar um hábito"
            placeholderTextColor={theme.textMuted}
            returnKeyType="done"
            style={[
              styles.habitInput,
              {
                backgroundColor: theme.surfaceHover,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
            value={habitDraft}
          />
          <Button
            disabled={!habitDraft.trim()}
            loading={savingHabit}
            onPress={createDailyHabit}
            title="Adicionar"
            variant="secondary"
          />
        </View>
        {dailyHabitsError && dailyHabits.length > 0 ? (
          <Text accessibilityLiveRegion="polite" color={theme.red}>
            {dailyHabitsError}
          </Text>
        ) : null}
        {dailyHabitNotice ? (
          <Text accessibilityLiveRegion="polite" color={theme.green}>
            {dailyHabitNotice}
          </Text>
        ) : null}
      </Card>

      {error ? (
        <Card style={styles.errorCard}>
          <Text accessibilityLiveRegion="polite" color={theme.red}>
            {error}
          </Text>
        </Card>
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => setStreakModalOpen(false)}
        transparent
        visible={streakModalOpen}>
        <Pressable style={styles.modalBackdrop} onPress={() => setStreakModalOpen(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text variant="sectionTitle">Sua sequência</Text>
            <View style={styles.streakStats}>
              <View style={styles.streakStat}>
                <Image source={streakIcon} style={styles.streakStatIcon} contentFit="contain" />
                <Text variant="title">{snapshot.streak.currentStreak}</Text>
                <Text color={theme.textMuted} variant="caption">dias atuais</Text>
              </View>
              <View style={styles.streakStat}>
                <Text color={theme.accent} variant="title">{snapshot.streak.longestStreak}</Text>
                <Text color={theme.textMuted} variant="caption">recorde</Text>
              </View>
              <View style={styles.streakStat}>
                <Text color={theme.purple} variant="title">{snapshot.streak.shieldCount}</Text>
                <Text color={theme.textMuted} variant="caption">escudos</Text>
              </View>
            </View>
            <Text color={theme.textSecondary} variant="caption">
              {snapshot.streak.todayQualified
                ? 'Hoje já conta para sua sequência.'
                : 'Complete um check-in ou tarefa hoje para manter a sequência.'}
            </Text>
            <Button onPress={() => setStreakModalOpen(false)} title="Fechar" variant="secondary" />
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 10, paddingTop: 8 },
  checkinHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  streakBadge: {
    alignItems: 'center', borderRadius: 14, borderWidth: 1,
    flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingVertical: 8,
  },
  streakIcon: { height: 20, width: 20 },
  sleepGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  sleepOption: {
    alignItems: 'center', borderRadius: 14, borderWidth: 1,
    flexBasis: '47%', flexGrow: 1, gap: 4, padding: 12,
  },
  sleepImage: { height: 44, width: 44 },
  modalBackdrop: {
    alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.6)',
    flex: 1, justifyContent: 'center', padding: 24,
  },
  modalCard: {
    borderRadius: 20, borderWidth: 1, gap: 14, padding: 20, width: '100%',
  },
  streakStats: { flexDirection: 'row', gap: 16, justifyContent: 'space-around' },
  streakStat: { alignItems: 'center', gap: 4 },
  streakStatIcon: { height: 26, width: 26 },
  stats: { flexDirection: 'row', gap: 12 },
  duoRow: { flexDirection: 'row', gap: 12 },
  duoCard: {
    alignItems: 'center', borderRadius: 18, borderWidth: 1,
    flex: 1, gap: 8, padding: 18,
  },
  duoIcon: { height: 30, width: 30 },
  section: { gap: 14 },
  energyOptions: { flexDirection: 'row', gap: 10 },
  energyOption: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    height: 48,
    justifyContent: 'center',
  },
  row: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  task: { alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 10, paddingTop: 12 },
  taskCopy: { flex: 1, gap: 4 },
  createHabit: { gap: 10 },
  habitInput: { borderRadius: 10, borderWidth: 1, minHeight: 48, paddingHorizontal: 14 },
  complete: { alignItems: 'center', borderRadius: 10, borderWidth: 1, justifyContent: 'center', minHeight: 44, minWidth: 80, paddingHorizontal: 10 },
  errorCard: { borderColor: '#f87171' },
  eyebrowSkeleton: { height: 12, width: 130 },
  titleSkeleton: { height: 35, width: '85%' },
  copySkeleton: { height: 20, width: '94%' },
  summarySkeleton: { height: 94 },
  cardSkeleton: { height: 208 },
  habitsSkeleton: { height: 72 },
});
