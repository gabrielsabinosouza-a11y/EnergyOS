import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk, readJsonBody, routeContext } from "@/lib/http";
import { awardKanbanCompletion, moveKanbanTask } from "@/lib/db/kanban";
import { ValidationError } from "@/lib/db/validation";
import type { KanbanStatus } from "@/types";
import pool from "@/lib/db";

const VALID_STATUSES: readonly KanbanStatus[] = ["todo", "doing", "done"];

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    const taskId = Number(body.taskId);
    const newStatus = body.newStatus as KanbanStatus;
    const newPosition = Number(body.newPosition);

    if (!Number.isInteger(taskId) || taskId <= 0) {
      throw new ValidationError("Tarefa inválida.");
    }
    if (!VALID_STATUSES.includes(newStatus)) {
      throw new ValidationError("Status inválido.");
    }
    if (!Number.isFinite(newPosition) || newPosition < 0) {
      throw new ValidationError("Posição inválida.");
    }

    // Check ownership and whether this is a transition to "done" to trigger reward.
    const currentTask = await pool.query<{ status: string }>(
      `select status from kanban_tasks where profile_id = $1 and id = $2`,
      [profileId, taskId],
    );
    const wasDone = currentTask.rows[0]?.status === "done";
    const becomingDone = newStatus === "done" && Boolean(currentTask.rows[0]) && !wasDone;

    const task = await moveKanbanTask(profileId, {
      taskId,
      newStatus,
      newPosition,
    });

    let xpAwarded = 0;
    let coinsAwarded = 0;

    if (becomingDone) {
      const rewards = await awardKanbanCompletion(profileId, taskId);
      xpAwarded = rewards.xpAwarded;
      coinsAwarded = rewards.coinsAwarded;
    }

    return jsonOk({ task, xpAwarded, coinsAwarded });
  }, routeContext(request, "/api/kanban/move"));
}
