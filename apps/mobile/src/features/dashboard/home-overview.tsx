import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { getProductDate } from '@/shared/date';
import { Card, Text } from '@/shared/components';
import type { DashboardSnapshot } from './types';

function getWeekDays(checkins: DashboardSnapshot['checkins']) {
  const today = getProductDate();
  const [year, month, day] = today.split('-').map(Number);
  const monday = new Date(Date.UTC(year, month - 1, day, 12));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const values = new Map(checkins.map((item) => [item.checkinDate, item.energyScore]));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    return {
      key,
      label: new Intl.DateTimeFormat('pt-BR', { weekday: 'narrow', timeZone: 'UTC' }).format(date),
      score: values.get(key) ?? null,
      isToday: key === today,
    };
  });
}

export function HomeOverview({ snapshot }: { snapshot: DashboardSnapshot }) {
  const theme = useTheme();
  const today = getProductDate();
  const todayCheckin = snapshot.checkins.find((item) => item.checkinDate === today);
  const week = getWeekDays(snapshot.checkins);
  const hasTrend = week.some((day) => day.score !== undefined && day.score !== null);
  const completed = snapshot.taskProgress.completed;
  const total = snapshot.taskProgress.total;
  const taskRatio = total > 0 ? Math.max(0, Math.min(1, completed / total)) : 0;

  return (
    <>
      <View style={styles.topBar}>
        <View style={styles.brand}>
          <View style={[styles.brandMark, { backgroundColor: theme.accentBg }]}>
            <Text color={theme.accent} style={styles.brandGlyph}>E</Text>
          </View>
          <Text variant="sectionTitle">EnergyOS</Text>
        </View>
        <Link href="/profile" asChild>
          <Pressable
            accessibilityLabel="Abrir perfil e conta"
            accessibilityRole="button"
            hitSlop={8}
            style={[styles.accountButton, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text color={theme.accent} variant="label">Conta</Text>
          </Pressable>
        </Link>
      </View>

      <View style={styles.heading}>
        <Text color={theme.textSecondary} variant="eyebrow">SEU RESUMO DE HOJE</Text>
        <Text accessibilityRole="header" variant="title">Cuide da sua energia.</Text>
        <Text color={theme.textSecondary}>Pequenos passos também contam.</Text>
      </View>

      <Card style={[styles.hero, { backgroundColor: theme.backgroundElevated }]}>
        <View style={styles.heroTop}>
          <View style={{ flex: 1, gap: 5 }}>
            <Text color={theme.textSecondary} variant="label">ENERGIA DE HOJE</Text>
            <Text accessibilityLiveRegion="polite" style={styles.score} variant="title">
              {todayCheckin?.energyScore != null ? `${todayCheckin.energyScore} de 5` : 'Ainda sem check-in'}
            </Text>
            <Text color={theme.textSecondary} variant="caption">
              {todayCheckin?.energyScore != null
                ? 'Seu registro de energia está salvo.'
                : 'Registre como você está se sentindo.'}
            </Text>
          </View>
          <View accessible={false} style={[styles.energyMark, { backgroundColor: theme.accentBg }]}>
            <Text color={theme.accent} style={styles.energyGlyph}>✦</Text>
          </View>
        </View>
        <View style={[styles.heroDivider, { backgroundColor: theme.border }]} />
        <View style={styles.heroStats}>
          <View style={styles.heroStat}>
            <Text color={theme.textSecondary} variant="caption">SEQUÊNCIA</Text>
            <Text color={theme.orange} variant="label">{snapshot.streak.currentStreak} dias</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: theme.border }]} />
          <View style={styles.heroStat}>
            <Text color={theme.textSecondary} variant="caption">FOCO NESTA SEMANA</Text>
            <Text color={theme.accent} variant="label">{snapshot.weeklyFocusMinutes} min</Text>
          </View>
        </View>
      </Card>

      <Card style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={{ gap: 3 }}>
            <Text accessibilityRole="header" variant="sectionTitle">Sua semana</Text>
            <Text color={theme.textSecondary} variant="caption">Check-ins de energia · escala de 1 a 5</Text>
          </View>
          <Text color={theme.accent} variant="label">7 dias</Text>
        </View>
        {hasTrend ? (
          <>
            <View
              accessibilityLabel={`Check-ins desta semana: ${week.filter((day) => day.score != null).map((day) => `${day.label}, ${day.score} de 5`).join('; ')}`}
              accessible
              style={styles.chart}>
              {week.map((day) => {
                const score = day.score ?? 0;
                return (
                  <View key={day.key} style={styles.chartDay}>
                    <View style={styles.barTrack}>
                      {score > 0 ? (
                        <View style={[styles.bar, {
                          backgroundColor: day.isToday ? theme.accent : theme.accentBg,
                          height: `${Math.max(15, score * 20)}%`,
                        }]} />
                      ) : (
                        <View style={[styles.noDataDot, { backgroundColor: theme.borderStrong }]} />
                      )}
                    </View>
                    <Text color={day.isToday ? theme.accent : theme.textMuted} variant="caption">{day.label}</Text>
                  </View>
                );
              })}
            </View>
            <Text color={theme.textSecondary} variant="caption">
              {week.filter((day) => day.score != null).length} de 7 dias com registro nesta semana.
            </Text>
          </>
        ) : (
          <View style={[styles.emptyTrend, { backgroundColor: theme.surfaceHover }]}>
            <Text color={theme.textSecondary}>Seus check-ins vão aparecer aqui ao longo da semana.</Text>
          </View>
        )}
      </Card>

      <Card style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={{ gap: 3 }}>
            <Text accessibilityRole="header" variant="sectionTitle">Ritmo de hoje</Text>
            <Text color={theme.textSecondary} variant="caption">
              {total > 0 ? `${completed} de ${total} tarefas concluídas` : 'Nenhuma tarefa programada'}
            </Text>
          </View>
          <Text color={theme.green} variant="label">{total > 0 ? `${Math.round(taskRatio * 100)}%` : '—'}</Text>
        </View>
        <View
          accessibilityLabel={total > 0 ? `Progresso das tarefas: ${completed} de ${total}` : 'Sem tarefas programadas hoje'}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(taskRatio * 100) }}
          style={[styles.progressTrack, { backgroundColor: theme.surfaceHover }]}>
          {total > 0 ? <View style={[styles.progressFill, { backgroundColor: theme.accent, width: `${taskRatio * 100}%` }]} /> : null}
        </View>
        <Text color={theme.textSecondary} variant="caption">
          {snapshot.streak.todayQualified ? 'Meta diária concluída. Boa consistência!' : 'Um passo de cada vez, no seu ritmo.'}
        </Text>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  topBar: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 48 },
  brand: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  brandMark: { alignItems: 'center', borderRadius: 13, height: 36, justifyContent: 'center', width: 36 },
  brandGlyph: { fontSize: 21, fontWeight: '800', lineHeight: 25 },
  accountButton: { alignItems: 'center', borderRadius: 14, borderWidth: 1, justifyContent: 'center', minHeight: 44, minWidth: 68, paddingHorizontal: 12 },
  heading: { gap: 7, paddingTop: 4 },
  hero: { gap: 16, padding: 20 },
  heroTop: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  score: { fontSize: 27, lineHeight: 34 },
  energyMark: { alignItems: 'center', borderRadius: 20, height: 58, justifyContent: 'center', width: 58 },
  energyGlyph: { fontSize: 31, lineHeight: 38 },
  heroDivider: { height: StyleSheet.hairlineWidth },
  heroStats: { alignItems: 'center', flexDirection: 'row', gap: 16 },
  heroStat: { flex: 1, gap: 6 },
  statDivider: { height: 34, width: StyleSheet.hairlineWidth },
  sectionCard: { gap: 16 },
  sectionHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  chart: { flexDirection: 'row', gap: 8, height: 105, justifyContent: 'space-between' },
  chartDay: { alignItems: 'center', flex: 1, gap: 8 },
  barTrack: { alignItems: 'center', flex: 1, justifyContent: 'flex-end', width: '100%' },
  bar: { borderRadius: 8, minHeight: 10, width: 20 },
  noDataDot: { borderRadius: 5, height: 8, marginBottom: 1, width: 8 },
  emptyTrend: { borderRadius: 14, padding: 15 },
  progressTrack: { borderRadius: 99, height: 10, overflow: 'hidden', width: '100%' },
  progressFill: { borderRadius: 99, height: '100%' },
});
