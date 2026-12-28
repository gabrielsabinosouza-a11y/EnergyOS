import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { ApiError, api } from '@/shared/api';
import { Button, Card, EmptyState, ErrorState, Text } from '@/shared/components';
import { useTheme } from '@/hooks/use-theme';

type KanbanStatus = 'todo' | 'doing' | 'done';

const COLUMNS: { status: KanbanStatus; label: string; color: string }[] = [
  { status: 'todo', label: 'A fazer', color: '#7f91a5' },
  { status: 'doing', label: 'Fazendo', color: '#71d4ff' },
  { status: 'done', label: 'Feito', color: '#4ade80' },
];

const PRIORITY_COLOR: Record<string, string> = {
  high: '#f87171',
  medium: '#fbbf24',
  low: '#7f91a5',
};

type KanbanTask = {
  id: number;
  title: string;
  status: KanbanStatus;
  priority?: string;
  dueDate?: string;
  labels?: string[];
};

type KanbanResponse = { tasks: KanbanTask[]; labels: unknown[] };

function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Não foi possível concluir esta ação.';
}

export function KanbanCard() {
  const theme = useTheme();
  const [tasks, setTasks] = useState<KanbanTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<KanbanTask | null>(null);
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api.get<KanbanResponse>('/api/kanban');
      setTasks(data.tasks ?? []);
      setError('');
    } catch (loadError) {
      setError(message(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.get<KanbanResponse>('/api/kanban')
      .then((data) => {
        if (!active) return;
        setTasks(data.tasks ?? []);
        setError('');
      })
      .catch((loadError: unknown) => {
        if (active) setError(message(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function move(task: KanbanTask, status: KanbanStatus) {
    if (moving || task.status === status) {
      setSelected(null);
      return;
    }
    setMoving(true);
    setNotice('');
    try {
      await api.patch(`/api/kanban/${task.id}`, { status });
      setTasks((current) =>
        current.map((item) => (item.id === task.id ? { ...item, status } : item)),
      );
      setSelected(null);
    } catch (moveError) {
      setNotice(message(moveError));
    } finally {
      setMoving(false);
    }
  }

  if (loading) {
    return (
      <Card style={styles.section}>
        <Text variant="sectionTitle">Quadro</Text>
        <ActivityIndicator color={theme.accent} />
      </Card>
    );
  }

  if (error && tasks.length === 0) {
    return (
      <Card style={styles.section}>
        <Text variant="sectionTitle">Quadro</Text>
        <ErrorState description={error} onRetry={() => { setLoading(true); void load(); }} title="Quadro não carregou" />
      </Card>
    );
  }

  return (
    <Card style={styles.section}>
      <View style={styles.header}>
        <Text variant="sectionTitle">Quadro</Text>
        <Text color={theme.textMuted} variant="caption">{tasks.length} cartões</Text>
      </View>
      {tasks.length === 0 ? (
        <EmptyState
          description="Crie cartões no planner da web ou pelo app para organizá-los aqui."
          title="Nenhum cartão ainda"
        />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.columns}>
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((task) => task.status === col.status);
            return (
              <View key={col.status} style={[styles.column, { backgroundColor: theme.surfaceHover }]}>
                <View style={styles.columnHeader}>
                  <View style={[styles.columnDot, { backgroundColor: col.color }]} />
                  <Text variant="label">{col.label}</Text>
                  <Text color={theme.textMuted} variant="caption">{colTasks.length}</Text>
                </View>
                {colTasks.map((task) => (
                  <Pressable
                    key={task.id}
                    accessibilityLabel={`Cartão ${task.title}. Toque para mover.`}
                    onPress={() => setSelected(task)}
                    style={[styles.taskCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <View style={styles.taskTitleRow}>
                      {task.priority ? (
                        <View style={[styles.priorityDot, { backgroundColor: PRIORITY_COLOR[task.priority] ?? theme.textMuted }]} />
                      ) : null}
                      <Text numberOfLines={2} style={{ flex: 1 }} variant="label">
                        {task.title}
                      </Text>
                    </View>
                    {task.dueDate ? (
                      <Text color={theme.textMuted} variant="caption">{task.dueDate}</Text>
                    ) : null}
                  </Pressable>
                ))}
                {colTasks.length === 0 ? (
                  <Text color={theme.textMuted} variant="caption">Vazio</Text>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      )}
      {notice ? (
        <Text accessibilityLiveRegion="polite" color={theme.red} variant="caption">
          {notice}
        </Text>
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => setSelected(null)}
        transparent
        visible={selected !== null}>
        <Pressable style={styles.modalBackdrop} onPress={() => setSelected(null)}>
          <Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text variant="sectionTitle" numberOfLines={2}>
              {selected?.title}
            </Text>
            <Text color={theme.textMuted} variant="caption">Mover para:</Text>
            {COLUMNS.map((col) => (
              <Button
                key={col.status}
                disabled={moving || selected?.status === col.status}
                loading={moving && selected?.status !== col.status}
                onPress={() => selected && void move(selected, col.status)}
                title={col.label}
                variant={selected?.status === col.status ? 'quiet' : 'secondary'}
              />
            ))}
            <Button onPress={() => setSelected(null)} title="Cancelar" variant="quiet" />
          </Pressable>
        </Pressable>
      </Modal>
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  columns: { gap: 12, paddingVertical: 4 },
  column: { borderRadius: 14, minHeight: 120, padding: 10, width: 220 },
  columnHeader: { alignItems: 'center', flexDirection: 'row', gap: 6, marginBottom: 8 },
  columnDot: { borderRadius: 4, height: 8, width: 8 },
  taskCard: {
    borderRadius: 10, borderWidth: 1, gap: 4, marginBottom: 8, padding: 10,
  },
  taskTitleRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 6 },
  priorityDot: { borderRadius: 4, height: 8, marginTop: 4, width: 8 },
  modalBackdrop: {
    alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.6)',
    flex: 1, justifyContent: 'center', padding: 24,
  },
  modalCard: { borderRadius: 20, borderWidth: 1, gap: 10, padding: 20, width: '100%' },
});
