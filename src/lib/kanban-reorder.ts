import type { KanbanStatus, KanbanTask } from "@/types";

export const KANBAN_COLUMN_PREFIX = "column-";

export function kanbanColumnDroppableId(status: KanbanStatus): string {
  return `${KANBAN_COLUMN_PREFIX}${status}`;
}

export function isKanbanColumnDroppableId(id: string | number): boolean {
  return typeof id === "string" && id.startsWith(KANBAN_COLUMN_PREFIX);
}

export function sortKanbanTasks(tasks: KanbanTask[]): KanbanTask[] {
  return [...tasks].sort((a, b) => a.position - b.position || a.id - b.id);
}

export function getColumnTasks(tasks: KanbanTask[], status: KanbanStatus): KanbanTask[] {
  return sortKanbanTasks(tasks.filter((task) => task.status === status));
}

export interface DropTarget {
  status: KanbanStatus;
  /** Insertion index within the target column (excluding the dragged task when reordering within the same column). */
  index: number;
}

export interface ComputeDropTargetInput {
  tasks: KanbanTask[];
  activeId: number;
  overStatus: KanbanStatus;
  overTaskId: number | null;
  isColumnTarget: boolean;
  /** Midpoint Y (or top Y) of the active dragged card */
  activeCenterY?: number;
  /** Top Y of the hovered card */
  overTop?: number;
  /** Height of the hovered card */
  overHeight?: number;
}

/**
 * Single source of truth for both the visual drop placeholder (onDragOver)
 * and the committed move position (onDragEnd), so the card always lands
 * exactly where the gap is shown.
 */
export function computeKanbanDropTarget(input: ComputeDropTargetInput): DropTarget | null {
  const {
    tasks,
    activeId,
    overStatus,
    overTaskId,
    isColumnTarget,
    activeCenterY,
    overTop,
    overHeight,
  } = input;

  const activeTask = tasks.find((task) => task.id === activeId);
  if (!activeTask) return null;

  const targetTasks = getColumnTasks(tasks, overStatus);

  // Same-column reorder
  if (activeTask.status === overStatus) {
    if (isColumnTarget) {
      // Dropping onto the column container below cards moves it to the end.
      const lastIndex = Math.max(0, targetTasks.length - 1);
      return { status: overStatus, index: lastIndex };
    }
    if (overTaskId === null || overTaskId === activeId) {
      const currentIndex = targetTasks.findIndex((task) => task.id === activeId);
      return currentIndex >= 0 ? { status: overStatus, index: currentIndex } : null;
    }
    const overIndex = targetTasks.findIndex((task) => task.id === overTaskId);
    if (overIndex < 0) return null;
    return { status: overStatus, index: overIndex };
  }

  // Cross-column move
  if (isColumnTarget || overTaskId === null) {
    return { status: overStatus, index: targetTasks.length };
  }

  const overIndex = targetTasks.findIndex((task) => task.id === overTaskId);
  if (overIndex < 0) {
    return { status: overStatus, index: targetTasks.length };
  }

  const insertAfter =
    activeCenterY !== undefined &&
    overTop !== undefined &&
    overHeight !== undefined &&
    overHeight > 0 &&
    activeCenterY > overTop + overHeight / 2;

  const rawIndex = insertAfter ? overIndex + 1 : overIndex;
  const clampedIndex = Math.max(0, Math.min(rawIndex, targetTasks.length));
  return { status: overStatus, index: clampedIndex };
}

/**
 * Optimistically moves a task to `newStatus` at `newPosition` and re-indexes
 * contiguous `position` values (0..n-1) for the affected column(s).
 */
export function applyOptimisticKanbanMove(
  tasks: KanbanTask[],
  taskId: number,
  newStatus: KanbanStatus,
  newPosition: number,
): KanbanTask[] {
  const moving = tasks.find((task) => task.id === taskId);
  if (!moving) return tasks;

  const oldStatus = moving.status;
  const updatedById = new Map<number, KanbanTask>();

  const reindexColumn = (status: KanbanStatus, list: KanbanTask[]) => {
    list.forEach((task, index) => {
      updatedById.set(task.id, {
        ...task,
        status,
        position: index,
      });
    });
  };

  if (oldStatus === newStatus) {
    const col = getColumnTasks(tasks, oldStatus).filter((task) => task.id !== taskId);
    const clampedPos = Math.max(0, Math.min(Math.floor(newPosition), col.length));
    col.splice(clampedPos, 0, moving);
    reindexColumn(oldStatus, col);
  } else {
    const sourceCol = getColumnTasks(tasks, oldStatus).filter((task) => task.id !== taskId);
    const targetCol = getColumnTasks(tasks, newStatus).filter((task) => task.id !== taskId);
    const clampedPos = Math.max(0, Math.min(Math.floor(newPosition), targetCol.length));
    targetCol.splice(clampedPos, 0, { ...moving, status: newStatus });
    reindexColumn(oldStatus, sourceCol);
    reindexColumn(newStatus, targetCol);
  }

  return tasks.map((task) => updatedById.get(task.id) ?? task);
}
