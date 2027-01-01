import pool from "../db";
import type { WeeklyPlan } from "@/types";
import { NotFoundError } from "../errors";
import { ValidationError, parseOptionalDate, parseProfileId, parseTitle } from "./validation";
import { assertCategoryForProfile, resolveDefaultCategoryId } from "./categories";
import { PLAN_NAME_MAX } from "../daily-limits";
import { grantPlannerCompletionReward, updatePlannerLeagueXP, type PlannerRewardResult } from "./planner-rewards";
import { deleteTaskSharingForResource } from "./task-sharing-cleanup";

/** Colunas de weekly_plan + categoria resolvida (join com categories). */
const PLAN_SELECT = `
  select w.id, w.profile_id, w.plan_date::text, w.title, w.task_id, w.completed_at, w.created_at,
         w.start_time, w.end_time, w.all_day, w.reminder_offset_min, w.note,
         c.id as category_id, c.user_id as category_user_id, c.name as category_name,
         c.color as category_color, c.icon as category_icon, c.is_custom as category_is_custom,
         c.created_at as category_created_at
  from weekly_plans w
  join categories c on c.id = w.category_id`;

interface WeeklyPlanRow {
  id: string | number;
  profile_id: string;
  plan_date: Date | string | null;
  title: string;
  task_id: string | number | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  start_time: string | null;
  end_time: string | null;
  all_day: boolean;
  reminder_offset_min: number | null;
  note: string | null;
  category_id: string | number;
  category_user_id: string | null;
  category_name: string;
  category_color: string;
  category_icon: string | null;
  category_is_custom: boolean;
  category_created_at: Date | string;
}

function mapPlan(row: WeeklyPlanRow): WeeklyPlan {
  const normalizeTime = (time: string | null) => time ? time.slice(0, 5) : undefined;
  const normalizeDate = (date: Date | string | null) => {
    if (!date || date === "null" || date === null) return undefined;
    return typeof date === "string" ? date : date.toISOString().slice(0, 10);
  };
  return {
    id: Number(row.id),
    profileId: row.profile_id,
    planDate: normalizeDate(row.plan_date as Date | string | null),
    title: row.title,
    categoryId: Number(row.category_id),
    category: {
      id: Number(row.category_id),
      userId: row.category_user_id,
      name: row.category_name,
      color: row.category_color,
      icon: row.category_icon,
      isCustom: row.category_is_custom,
      createdAt: typeof row.category_created_at === "string"
        ? row.category_created_at
        : row.category_created_at.toISOString(),
    },
    taskId: row.task_id ? Number(row.task_id) : undefined,
    completedAt: row.completed_at ? (typeof row.completed_at === "string" ? row.completed_at : row.completed_at.toISOString()) : undefined,
    startTime: normalizeTime(row.start_time),
    endTime: normalizeTime(row.end_time),
    allDay: row.all_day ?? true,
    reminderOffsetMin: row.reminder_offset_min,
    note: row.note ?? null,
  };
}

export async function listWeeklyPlans(profileId: string, weekStart?: string): Promise<WeeklyPlan[]> {
  parseProfileId(profileId);
  const start = weekStart ?? "";
  if (start) {
    const result = await pool.query<WeeklyPlanRow>(
      `${PLAN_SELECT}
       where w.profile_id = $1 and w.plan_date >= $2::date and w.plan_date < ($2::date + interval '7 days')
       and w.plan_date is not null
       order by w.plan_date, w.id`,
      [profileId, start],
    );
    return result.rows.map(mapPlan);
  }
  const result = await pool.query<WeeklyPlanRow>(
    `${PLAN_SELECT}
     where w.profile_id = $1
     and w.plan_date is not null
     order by w.plan_date desc, w.id
     limit 50`,
    [profileId],
  );
  return result.rows.map(mapPlan);
}

export interface CreateWeeklyPlanInput {
  planDate?: string | null;
  title: string;
  categoryId?: number;
  taskId?: number;
  startTime?: string | null;
  endTime?: string | null;
  allDay?: boolean;
  reminderOffsetMin?: number | null;
  note?: string | null;
}

const NOTE_MAX = 1000;

function parseNote(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") throw new ValidationError("Nota inválida.");
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > NOTE_MAX) throw new ValidationError(`A nota deve ter no máximo ${NOTE_MAX} caracteres.`);
  return trimmed;
}

function parseReminderOffset(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (![0, 5, 10, 30, 60, 1440].includes(value as number)) {
    throw new ValidationError("Lembrete inválido.");
  }
  return value as number;
}

function parsePlanTime(value: unknown, label: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new ValidationError(`${label} inválido.`);
  }
  return value;
}

export async function createWeeklyPlan(profileId: string, input: CreateWeeklyPlanInput): Promise<WeeklyPlan> {
  parseProfileId(profileId);
  const title = parseTitle(input.title);

  // Plan names have a tighter soft limit than parseTitle's generic 200-char
  // maximum. Reject at PLAN_NAME_MAX (120) for consistency with the frontend.
  if (title.length > PLAN_NAME_MAX) {
    throw new ValidationError(`Use até ${PLAN_NAME_MAX} caracteres. Coloque os detalhes na nota.`);
  }

  const planDate = parseOptionalDate(input.planDate, "Data do plano");
  const startTime = parsePlanTime(input.startTime, "Horário de início");
  const endTime = parsePlanTime(input.endTime, "Horário de fim");
  if (startTime && endTime && endTime <= startTime) {
    throw new ValidationError("O horário de fim deve ser posterior ao início.");
  }
  const allDay = input.allDay ?? true;
  const reminderOffsetMin = parseReminderOffset(input.reminderOffsetMin) ?? null;
  const note = parseNote(input.note) ?? null;
  const categoryId = input.categoryId !== undefined
    ? await assertCategoryForProfile(profileId, input.categoryId)
    : await resolveDefaultCategoryId();

  // planDate can be null for unscheduled tasks (no calendar date)
  const inserted = await pool.query<{ id: string | number }>(
    `insert into weekly_plans (profile_id, plan_date, title, category_id, task_id, start_time, end_time, all_day, reminder_offset_min, note)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     returning id`,
    [profileId, planDate ?? null, title, categoryId, input.taskId ?? null, startTime ?? null, endTime ?? null, allDay, reminderOffsetMin, note],
  );
  const result = await pool.query<WeeklyPlanRow>(`${PLAN_SELECT} where w.id = $1`, [inserted.rows[0].id]);
  return mapPlan(result.rows[0]);
}

/** Atualiza a conclusão e concede a recompensa no mesmo commit. */
export async function setWeeklyPlanCompleted(
  profileId: string,
  planId: number,
  completed: boolean,
): Promise<{ plan: WeeklyPlan } & PlannerRewardResult> {
  parseProfileId(profileId);
  if (!Number.isInteger(planId) || planId <= 0) throw new ValidationError("Plano inválido.");
  const client = await pool.connect();
  let reward: PlannerRewardResult = { xpAwarded: 0, coinsAwarded: 0, coinMultiplier: 1 };
  let plan: WeeklyPlan;
  try {
    await client.query("begin");
    const planRow = await client.query<{ id: string | number }>(
      `select id from weekly_plans where id = $1 and profile_id = $2 for update`,
      [planId, profileId],
    );
    if (!planRow.rows[0]) throw new NotFoundError("Plano não encontrado.");

    await client.query(
      `update weekly_plans set completed_at = ${completed ? "now()" : "null"}
       where profile_id = $1 and id = $2`,
      [profileId, planId],
    );
    reward = await grantPlannerCompletionReward(profileId, "weekly_plan", planId, completed, client);
    const result = await client.query<WeeklyPlanRow>(
      `${PLAN_SELECT} where w.profile_id = $1 and w.id = $2`,
      [profileId, planId],
    );
    plan = mapPlan(result.rows[0]);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  await updatePlannerLeagueXP(profileId, reward.xpAwarded);
  return { plan, ...reward };
}

export interface UpdateWeeklyPlanInput {
  title?: string;
  categoryId?: number;
  planDate?: string | null | undefined;  // undefined = no change, null = clear date, string = set date
  startTime?: string | null;
  endTime?: string | null;
  reminderOffsetMin?: number | null;
  note?: string | null;
}

/** Edita os campos de um plano independente. */
export async function updateWeeklyPlan(profileId: string, planId: number, input: UpdateWeeklyPlanInput): Promise<WeeklyPlan> {
  parseProfileId(profileId);
  if (!Number.isInteger(planId) || planId <= 0) throw new ValidationError("Plano inválido.");
  const title = input.title !== undefined ? parseTitle(input.title) : undefined;
  // Plan names have a tighter soft limit than parseTitle's generic 200-char
  // maximum. Reject at PLAN_NAME_MAX (120) for consistency with the frontend.
  if (title !== undefined && title.length > PLAN_NAME_MAX) {
    throw new ValidationError(`Use até ${PLAN_NAME_MAX} caracteres. Coloque os detalhes na nota.`);
  }
  // planDate: undefined = não alterar · null = LIMPAR a data · string = definir.
  const planDate = input.planDate === undefined
    ? undefined
    : (parseOptionalDate(input.planDate, "Data do plano") ?? null);
  const categoryId = input.categoryId !== undefined
    ? await assertCategoryForProfile(profileId, input.categoryId)
    : undefined;
  const startTime = parsePlanTime(input.startTime, "Horário de início");
  const endTime = parsePlanTime(input.endTime, "Horário de fim");
  const reminderOffsetMin = parseReminderOffset(input.reminderOffsetMin);
  const note = parseNote(input.note);
  if (startTime && endTime && endTime <= startTime) {
    throw new ValidationError("O horário de fim deve ser posterior ao início.");
  }

  const sets: string[] = [];
  const colValues: unknown[] = [];
  let n = 0;
  const push = (sql: string, val: unknown) => {
    n += 1;
    sets.push(sql.replace("$N", `$${n}`));
    colValues.push(val);
  };
  if (title !== undefined) push("title = $N", title);
  if (planDate !== undefined) {
    // Handle null to clear the date (no cast), otherwise cast string to date
    if (planDate === null) {
      push("plan_date = $N", null);
    } else {
      push("plan_date = $N::date", planDate);
    }
  }
  if (categoryId !== undefined) push("category_id = $N", categoryId);
  if (startTime !== undefined) push("start_time = $N::time", startTime);
  if (endTime !== undefined) push("end_time = $N::time", endTime);
  if (reminderOffsetMin !== undefined) push("reminder_offset_min = $N", reminderOffsetMin);
  if (note !== undefined) push("note = $N", note);
  if (sets.length === 0) throw new ValidationError("Nada para atualizar.");

  colValues.push(profileId, planId);
  const updated = await pool.query<{ id: string | number }>(
    `update weekly_plans set ${sets.join(", ")}
     where profile_id = $${n + 1} and id = $${n + 2}
     returning id`,
    colValues,
  );
  if (!updated.rows[0]) throw new NotFoundError("Plano não encontrado.");
  const result = await pool.query<WeeklyPlanRow>(`${PLAN_SELECT} where w.id = $1`, [updated.rows[0].id]);
  return mapPlan(result.rows[0]);
}

export async function deleteWeeklyPlan(profileId: string, planId: number): Promise<void> {
  parseProfileId(profileId);
  if (!Number.isInteger(planId) || planId <= 0) throw new ValidationError("Plano inválido.");
  const result = await pool.query(`delete from weekly_plans where profile_id = $1 and id = $2`, [profileId, planId]);
  if ((result.rowCount ?? 0) === 0) throw new NotFoundError("Plano não encontrado.");
  await deleteTaskSharingForResource(profileId, "plan", planId);
}

/** Lista planos sem data (tarefas na "inbox" ou sem data específica). */
export async function listUnscheduledWeeklyPlans(profileId: string): Promise<WeeklyPlan[]> {
  parseProfileId(profileId);
  const result = await pool.query<WeeklyPlanRow>(
    `${PLAN_SELECT}
     where w.profile_id = $1
     and w.plan_date is null
     order by w.id`,
    [profileId],
  );
  return result.rows.map(mapPlan);
}
