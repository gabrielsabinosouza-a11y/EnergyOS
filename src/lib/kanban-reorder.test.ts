import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KanbanTask } from "@/types";
import {
  applyOptimisticKanbanMove,
  computeKanbanDropTarget,
  getColumnTasks,
  isKanbanColumnDroppableId,
  kanbanColumnDroppableId,
} from "./kanban-reorder";

function makeTask(id: number, status: KanbanTask["status"], position: number): KanbanTask {
  return {
    id,
    profileId: "user-1",
    title: `Task ${id}`,
    status,
    position,
    categoryId: 1,
    category: {
      id: 1,
      userId: null,
      name: "Estudo",
      color: "#71d4ff",
      icon: null,
      isCustom: false,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    labels: [],
    priority: "medium",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("kanban-reorder", () => {
  it("identifies column droppable IDs", () => {
    assert.equal(kanbanColumnDroppableId("todo"), "column-todo");
    assert.equal(isKanbanColumnDroppableId("column-doing"), true);
    assert.equal(isKanbanColumnDroppableId("column-done"), true);
    assert.equal(isKanbanColumnDroppableId(42), false);
    assert.equal(isKanbanColumnDroppableId("42"), false);
  });

  it("moves a task into an empty column at position 0", () => {
    const tasks = [makeTask(1, "todo", 0)];
    const target = computeKanbanDropTarget({
      tasks,
      activeId: 1,
      overStatus: "doing",
      overTaskId: null,
      isColumnTarget: true,
    });
    assert.deepEqual(target, { status: "doing", index: 0 });

    const updated = applyOptimisticKanbanMove(tasks, 1, "doing", 0);
    assert.equal(getColumnTasks(updated, "todo").length, 0);
    assert.deepEqual(
      getColumnTasks(updated, "doing").map((t) => [t.id, t.position]),
      [[1, 0]],
    );
  });

  it("moves a task across columns before or after a hovered card based on midpoint", () => {
    const tasks = [
      makeTask(1, "todo", 0),
      makeTask(2, "doing", 0),
      makeTask(3, "doing", 1),
    ];

    // Above midpoint of card 2 (top=100, height=80 -> mid=140)
    const before = computeKanbanDropTarget({
      tasks,
      activeId: 1,
      overStatus: "doing",
      overTaskId: 2,
      isColumnTarget: false,
      activeCenterY: 120,
      overTop: 100,
      overHeight: 80,
    });
    assert.deepEqual(before, { status: "doing", index: 0 });

    // Below midpoint of card 3 (top=190, height=80 -> mid=230)
    const after = computeKanbanDropTarget({
      tasks,
      activeId: 1,
      overStatus: "doing",
      overTaskId: 3,
      isColumnTarget: false,
      activeCenterY: 250,
      overTop: 190,
      overHeight: 80,
    });
    assert.deepEqual(after, { status: "doing", index: 2 });

    const updatedAfter = applyOptimisticKanbanMove(tasks, 1, "doing", 2);
    assert.deepEqual(
      getColumnTasks(updatedAfter, "doing").map((t) => [t.id, t.position]),
      [
        [2, 0],
        [3, 1],
        [1, 2],
      ],
    );
  });

  it("reorders tasks within the same column and keeps positions contiguous", () => {
    const tasks = [
      makeTask(10, "todo", 0),
      makeTask(20, "todo", 1),
      makeTask(30, "todo", 2),
    ];

    // Move first to last
    const movedDown = applyOptimisticKanbanMove(tasks, 10, "todo", 2);
    assert.deepEqual(
      getColumnTasks(movedDown, "todo").map((t) => [t.id, t.position]),
      [
        [20, 0],
        [30, 1],
        [10, 2],
      ],
    );

    // Move last to first
    const movedUp = applyOptimisticKanbanMove(movedDown, 10, "todo", 0);
    assert.deepEqual(
      getColumnTasks(movedUp, "todo").map((t) => [t.id, t.position]),
      [
        [10, 0],
        [20, 1],
        [30, 2],
      ],
    );
  });

  it("re-indexes source column cleanly when moving a middle item out", () => {
    const tasks = [
      makeTask(1, "todo", 0),
      makeTask(2, "todo", 1),
      makeTask(3, "todo", 2),
      makeTask(4, "done", 0),
    ];

    const updated = applyOptimisticKanbanMove(tasks, 2, "done", 0);
    assert.deepEqual(
      getColumnTasks(updated, "todo").map((t) => [t.id, t.position]),
      [
        [1, 0],
        [3, 1],
      ],
    );
    assert.deepEqual(
      getColumnTasks(updated, "done").map((t) => [t.id, t.position]),
      [
        [2, 0],
        [4, 1],
      ],
    );
  });

  it("clamps out-of-range positions safely", () => {
    const tasks = [makeTask(1, "todo", 0), makeTask(2, "doing", 0)];
    const updated = applyOptimisticKanbanMove(tasks, 1, "doing", 999);
    assert.deepEqual(
      getColumnTasks(updated, "doing").map((t) => [t.id, t.position]),
      [
        [2, 0],
        [1, 1],
      ],
    );

    const neg = applyOptimisticKanbanMove(tasks, 1, "doing", -5);
    assert.deepEqual(
      getColumnTasks(neg, "doing").map((t) => [t.id, t.position]),
      [
        [1, 0],
        [2, 1],
      ],
    );
  });

  it("targets end of column when dropping on column background", () => {
    const tasks = [
      makeTask(1, "todo", 0),
      makeTask(2, "doing", 0),
      makeTask(3, "doing", 1),
    ];
    const target = computeKanbanDropTarget({
      tasks,
      activeId: 1,
      overStatus: "doing",
      overTaskId: null,
      isColumnTarget: true,
    });
    assert.deepEqual(target, { status: "doing", index: 2 });

    const sameColEnd = computeKanbanDropTarget({
      tasks,
      activeId: 2,
      overStatus: "doing",
      overTaskId: null,
      isColumnTarget: true,
    });
    assert.deepEqual(sameColEnd, { status: "doing", index: 1 });
  });
});
