import pool from "../db";
import type { StreakDayStatus, Task } from "@/types";
import { NotFoundError } from "../errors";
import { ValidationError, parseDate, parseProfileId, parseTitle } from "./validation";
import { APP_TIMEZONE, addDaysIso, todayIso } from "./dates";
import { consumeShield, isDayProtected, logStreakDay, getEquippedShieldDesignId, getStreakShieldDesignById } from "./store";
import { calculateStreak } from "@/lib/streak";
import { reconcileStreak, SHIELD_POLICY } from "@/lib/streak-reconcile";
import { getDateKey, getVacationStreakDays } from "@/lib/vacation";
import { getVacationPeriodsForStreak } from "./vacation";
import { STREAK_COMPLETION_THRESHOLD } from "@/lib/daily-limits";
import { assertCategoryForProfile, resolveDefaultCategoryId } from "./categories";
import { recordMissionProgress } from "./daily-quests";
import { createNotification } from "./notifications";
import {
  computeMonthStreakCounts,
  computeStreakDayStates,
  type StreakCalendarDayState,
} from "@/lib/streak-day-states";

function assertTaskId(taskId: number): void {
  if (!Number.isInteger(taskId) || taskId <= 0) throw new ValidationError("Tarefa inválida.");
}

function vacationDateKey(value: Date | string | null): string {
  if (!value) throw new Error("Vacation dates must be present.");
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

/** Colunas de task + categoria resolvida (join com categories). */
const TASK_SELECT = `
  select t.id, t.profile_id, t.title, t.due_date, t.completed_at,
         c.id as category_id, c.user_id as category_user_id, c.name as category_name,
         c.color as category_color, c.icon as category_icon, c.is_custom as category_is_custom,
         c.created_at as category_created_at
  from tasks t
  join categories c on c.id = t.category_id`;

interface TaskRow {
  id: string | number;
  profile_id: string;
  title: string;
  due_date: Date | string;
  completed_at: Date | string | null;
  category_id: string | number;
  category_user_id: string | null;
  category_name: string;
  category_color: string;
  category_icon: string | null;
  category_is_custom: boolean;
  category_created_at: Date | string;
}

function mapTask(row: TaskRow): Task {
  return {
    id: Number(row.id),
    profileId: row.profile_id,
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
    dueDate: typeof row.due_date === "string" ? row.due_date : row.due_date.toISOString().slice(0, 10),
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : undefined,
  };
}

export interface TaskProgress {
  completed: number;
  total: number;
  percentage: number;
  streakQualified: boolean;
}

/** Percentual de conclusão do dia — calculado SEMPRE no backend (regra de 50% do streak). */
export function computeProgress(tasks: Task[]): TaskProgress {
  const total = tasks.length;
  if (total === 0) return { completed: 0, total: 0, percentage: 0, streakQualified: false };
  const completed = tasks.filter((task) => Boolean(task.completedAt)).length;
  const percentage = Math.round((completed / total) * 100);
  return { completed, total, percentage, streakQualified: percentage >= 50 };
}

export async function listTasksByDate(profileId: string, date: string): Promise<Task[]> {
  parseProfileId(profileId);
  const result = await pool.query<TaskRow>(
    `${TASK_SELECT}
     where t.profile_id = $1 and t.due_date = $2::date
     order by t.completed_at asc nulls last, t.id asc`,
    [profileId, date],
  );
  return result.rows.map(mapTask);
}

export async function createTask(
  profileId: string,
  input: { title: string; categoryId?: number; dueDate?: string },
  today: string,
): Promise<Task> {
  parseProfileId(profileId);
  const title = parseTitle(input.title);
  const dueDate = parseDate(input.dueDate, "Data da tarefa", today);
  const categoryId = input.categoryId !== undefined
    ? await assertCategoryForProfile(profileId, input.categoryId)
    : await resolveDefaultCategoryId();

  const inserted = await pool.query<{ id: string | number }>(
    `insert into tasks (profile_id, title, category_id, due_date)
     values ($1, $2, $3, $4::date)
     returning id`,
    [profileId, title, categoryId, dueDate],
  );
  const result = await pool.query<TaskRow>(`${TASK_SELECT} where t.id = $1`, [inserted.rows[0].id]);
  return mapTask(result.rows[0]);
}

export interface UpdateTaskPatch {
  title?: string;
  categoryId?: number;
  dueDate?: string;
}

export async function updateTask(profileId: string, taskId: number, patch: UpdateTaskPatch): Promise<Task> {
  parseProfileId(profileId);
  assertTaskId(taskId);

  const updates: string[] = [];
  const values: (string | number)[] = [profileId, taskId];

  if (patch.title !== undefined) {
    values.push(parseTitle(patch.title));
    updates.push(`title = $${values.length}`);
  }
  if (patch.categoryId !== undefined) {
    const categoryId = await assertCategoryForProfile(profileId, patch.categoryId);
    values.push(categoryId);
    updates.push(`category_id = $${values.length}`);
  }
  if (patch.dueDate !== undefined) {
    values.push(parseDate(patch.dueDate, "Data da tarefa"));
    updates.push(`due_date = $${values.length}::date`);
  }
  if (updates.length === 0) throw new ValidationError("Nenhum campo para atualizar.");

  const updated = await pool.query<{ id: string | number }>(
    `update tasks set ${updates.join(", ")}
     where profile_id = $1 and id = $2
     returning id`,
    values,
  );
  if (!updated.rows[0]) throw new NotFoundError("Tarefa não encontrada.");
  const result = await pool.query<TaskRow>(`${TASK_SELECT} where t.id = $1`, [updated.rows[0].id]);
  return mapTask(result.rows[0]);
}

export async function setTaskCompleted(profileId: string, taskId: number, completed: boolean): Promise<Task> {
  parseProfileId(profileId);
  assertTaskId(taskId);
  const updated = await pool.query<{ id: string | number }>(
    `update tasks set completed_at = case when $3 then now() else null end
     where profile_id = $1 and id = $2
     returning id`,
    [profileId, taskId, completed],
  );
  if (!updated.rows[0]) throw new NotFoundError("Tarefa não encontrada.");
  if (completed) {
    await recordMissionProgress(profileId, "TASKS_COMPLETED", { incrementBy: 1 });
  }
  const result = await pool.query<TaskRow>(`${TASK_SELECT} where t.id = $1`, [updated.rows[0].id]);
  return mapTask(result.rows[0]);
}

export async function deleteTask(profileId: string, taskId: number): Promise<void> {
  parseProfileId(profileId);
  assertTaskId(taskId);
  const result = await pool.query(`delete from tasks where profile_id = $1 and id = $2`, [profileId, taskId]);
  if ((result.rowCount ?? 0) === 0) throw new NotFoundError("Tarefa não encontrada.");
}

export interface DailyCompletion {
  date: string;
  total: number;
  completed: number;
}

export async function dailyCompletions(profileId: string, fromDate: string, toDate: string): Promise<DailyCompletion[]> {
  const result = await pool.query<{ due_date: Date | string; total: string; completed: string }>(
    `select due_date,
            count(*)::int as total,
            count(completed_at)::int as completed
     from tasks
     where profile_id = $1 and due_date between $2::date and $3::date
     group by due_date
     order by due_date desc`,
    [profileId, fromDate, toDate],
  );
  return result.rows.map((row) => ({
    date: typeof row.due_date === "string" ? row.due_date : row.due_date.toISOString().slice(0, 10),
    total: Number(row.total),
    completed: Number(row.completed),
  }));
}

/**
 * Regra ÚNICA de "dia com foco" (usada pelo contador de streak e pelo
 * calendário circular): sessão finalizada (ended_at) com duração ≥ 1 min.
 */
const FOCUS_SESSION_WHERE = `ended_at is not null and duration_minutes >= 1`;

export interface StreakInfo {
  currentStreak: number;
  longestStreak: number;
  todayQualified: boolean;
  todayTotal: number;
  todayStatus?: StreakDayStatus | null;
  yesterdayStatus?: StreakDayStatus | null;
  shieldCount: number;
  equippedShieldIconUrl?: string;
}
/**
 * Regra do streak (fonte única de verdade): um dia conta quando o usuário
 * concluiu pelo menos UMA sessão de foco naquele dia — de QUALQUER duração
 * (até 1 minuto). Check-ins, tarefas, missões e metas NÃO têm efeito.
 *
 * A matemática mora em `reconcileStreak` (src/lib/streak-reconcile.ts). Esta
 * função só: lê os dias reais, chama o recálculo e persiste tudo em UMA
 * transação (shields, protectedDays e campos de streak juntos), de forma
 * idempotente — abrir o app 10 vezes não gasta escudo extra.
 */
export async function computeStreak(profileId: string, today: string): Promise<StreakInfo> {
  parseProfileId(profileId);

  const client = await pool.connect();
  let reconciliation: ReturnType<typeof reconcileStreak> | null = null;
  let todayQualified = false;
  let todaySessions = 0;
  let currentStreakResult = 0;
  let longestStreakResult = 0;
  let shieldCountResult = 0;
  let vacationSet = new Set<string>();
  try {
    await client.query("begin");

    // Serialize reconciliation with shield purchases and other rollovers.
    const profile = await client.query<{
      streak_shield_count: number;
      current_streak: number;
      longest_streak: number;
    }>(
      `select streak_shield_count, current_streak, longest_streak from profiles where id = $1 for update`,
      [profileId],
    );
    if (!profile.rows[0]) throw new NotFoundError("Perfil não encontrado.");
    const baseShields = profile.rows[0].streak_shield_count;
    const vacationRows = await getVacationPeriodsForStreak(profileId, client);
    const now = new Date();
    const settingsTimezone = await client.query<{ timezone: string | null }>(
      `select timezone from user_settings where profile_id = $1`,
      [profileId],
    );
    let streakTimezone = vacationRows.find((row) => row.status === "active")?.timezone
      ?? settingsTimezone.rows[0]?.timezone
      ?? APP_TIMEZONE;
    try {
      today = getDateKey(now, streakTimezone);
    } catch {
      streakTimezone = APP_TIMEZONE;
      today = getDateKey(now, APP_TIMEZONE);
    }
    const vacationDays = getVacationStreakDays(
      vacationRows.map((row) => ({
        startAt: row.start_at,
        startDate: vacationDateKey(row.start_date),
        plannedEndDate: vacationDateKey(row.planned_end_date),
        daysUsed: row.days_used,
        status: row.status,
        timezone: row.timezone,
      })),
      now,
      streakTimezone,
    );
    vacationSet = new Set(vacationDays);
    const activeVacation = vacationRows.find((row) => row.status === "active");

    // Dias com pelo menos uma sessão de foco completada (qualquer duração ≥ 1min).
    // `ended_at is not null` marca sessões finalizadas; duração 0 (abandono
    // imediato) não conta. Mesma regra usada pelo calendário circular
    // (FOCUS_SESSION_WHERE).
    const sessions = await client.query<{ day: string; n: string | number }>(
      `select to_char((ended_at at time zone $1)::date, 'YYYY-MM-DD') as day, count(*)::int as n
         from focus_sessions
        where profile_id = $2
          and ${FOCUS_SESSION_WHERE}
          and (ended_at at time zone $1)::date > ($3::date - interval '400 days')
          and (ended_at at time zone $1)::date <= $3::date
        group by day`,
      [streakTimezone, profileId, today],
    );
    const sessionsByDay = new Map<string, number>(
      sessions.rows.map((r) => [r.day, Number(r.n)]),
    );
    todaySessions = sessionsByDay.get(today) ?? 0;

    const vacationFocusSessions = await client.query<{ day: string }>(
      `select to_char((ended_at at time zone $1)::date, 'YYYY-MM-DD') as day
         from focus_sessions
        where profile_id = $2
          and ended_at is not null
          and duration_minutes between 10 and 120
          and (ended_at at time zone $1)::date > ($3::date - interval '400 days')
          and (ended_at at time zone $1)::date <= $3::date
        group by day`,
      [streakTimezone, profileId, today],
    );
    const qualifyingVacationFocusDays = vacationFocusSessions.rows
      .map((row) => row.day)
      .filter((day) => vacationSet.has(day));

    const protectedRes = await client.query<{ day: string }>(
      `select to_char(used_on_date, 'YYYY-MM-DD') as day
         from streak_shield_usage
        where profile_id = $1
          and used_on_date > ($2::date - interval '400 days')
          and used_on_date <= $2::date`,
      [profileId, today],
    );
    const protectedDays = protectedRes.rows.map((r) => r.day);
    const focusDays = [...sessionsByDay.keys()];
    reconciliation = reconcileStreak({
      focusDays,
      protectedDays,
      vacationDays,
      qualifyingVacationFocusDays,
      shields: activeVacation ? 0 : baseShields,
      today,
    });
    const { currentStreak, bestStreak, shields, newProtectedDays, lostDays } = reconciliation;
    todayQualified = vacationSet.has(today)
      ? qualifyingVacationFocusDays.includes(today)
      : calculateStreak(focusDays, today).todayQualified;

    // Escudos gastos nos dias recém-protegidos (uma linha por dia, idempotente).
    for (const day of newProtectedDays) {
      const marker = await client.query(
        `insert into streak_shield_usage (profile_id, used_on_date, streak_value_at_use)
         values ($1, $2, $3) on conflict do nothing`,
        [profileId, day, currentStreak],
      );
      if ((marker.rowCount ?? 0) > 0) {
        const updated = await client.query<{ streak_shield_count: number }>(
          `update profiles set streak_shield_count = streak_shield_count - 1
           where id = $1 and streak_shield_count > 0 returning streak_shield_count`,
          [profileId],
        );
        if (!updated.rows[0]) {
          throw new Error("shield mismatch");
        }
        await createNotification({
          userId: profileId,
          type: "streak_shield",
          title: "Escudo de streak usado",
          body: `Seu escudo protegeu sua sequência em ${day}.`,
          data: { url: "/dashboard", date: day, remainingShields: updated.rows[0].streak_shield_count },
          idempotencyKey: `streak-shield:${day}`,
        }, client);
      }
    }
// Only write 'protected' when the day has no focus session (never downgrade success → protected).
for (const day of [...protectedDays, ...newProtectedDays]) {
  await client.query(
    `insert into streak_day_log (profile_id, log_date, status)
     values ($1, $2, 'protected'::streak_day_status)
     on conflict (profile_id, log_date)
     do update set status = case
       when streak_day_log.status = 'success'::streak_day_status
       then 'success'::streak_day_status
       else 'protected'::streak_day_status
     end`,
    [profileId, day],
  );
}
    for (const day of activeVacation ? [] : lostDays) {
      await client.query(
        `insert into streak_day_log (profile_id, log_date, status)
 values ($1, $2, 'lost'::streak_day_status)
 on conflict (profile_id, log_date)
 do update set status = case
   when streak_day_log.status in (
     'success'::streak_day_status,
     'protected'::streak_day_status
   )
   then streak_day_log.status
   else 'lost'::streak_day_status
 end`,
        [profileId, day],
      );
    }

    // Nunca confiar no número antigo: regravar a partir do histórico real.
    const currentStreakToPersist = currentStreak;
    currentStreakResult = currentStreakToPersist;
    longestStreakResult = bestStreak;
    shieldCountResult = activeVacation ? baseShields : shields;
    await client.query(
      `update profiles
          set current_streak = $2,
              longest_streak = greatest(coalesce(longest_streak, 0), $3),
              streak_shield_count = $4
        where id = $1`,
      [profileId, currentStreakToPersist, bestStreak, activeVacation ? baseShields : shields],
    );

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  if (!reconciliation) throw new Error("Não foi possível reconciliar a sequência.");

    // Debug log removed — exposes PII (profileId, streak details).
    // Use structured logger in production if needed.

  // Missão "1 dia de sequência" (idempotente: set, não incrementa).
  await recordMissionProgress(profileId, "STREAK_DAY", { setTo: todayQualified ? 1 : 0, questDate: today });

  // Status dos dias exibidos no popup.
  const yesterday = addDaysIso(today, -1);
  const logRes = await pool.query<{ log_date: string; status: string }>(
    `select to_char(log_date, 'YYYY-MM-DD') as log_date, status
       from streak_day_log
      where profile_id = $1 and log_date in ($2::date, $3::date)`,
    [profileId, yesterday, today],
  );
  const logByDate = new Map(logRes.rows.map((r) => [r.log_date, r.status]));

  // Ícone do escudo equipado.
  let equippedShieldIconUrl: string | undefined;
  try {
    const equippedShieldId = await getEquippedShieldDesignId(profileId);
    if (equippedShieldId) {
      const design = await getStreakShieldDesignById(equippedShieldId);
      if (design) {
        equippedShieldIconUrl = design.iconUrl;
      }
    }
  } catch (error) {
    console.error("[streak] Failed to fetch equipped shield design:", error);
  }

  return {
    currentStreak: currentStreakResult,
    longestStreak: longestStreakResult,
    todayQualified,
    todayTotal: todaySessions,
    todayStatus: todayQualified
      ? "success"
      : vacationSet.has(today)
        ? "protected"
        : (logByDate.get(today) as StreakDayStatus | undefined) ?? null,
    yesterdayStatus: vacationSet.has(yesterday)
      ? "protected"
      : (logByDate.get(yesterday) as StreakDayStatus | undefined) ?? null,
    shieldCount: shieldCountResult,
    equippedShieldIconUrl,
  };
}

/**
 * Estado de cada dia do calendario de sequencia para o mes informado.
 * Le a MESMA fonte que o contador de streak (focus_sessions, mesma regra de
 * "dia com foco") e o registro real de escudos consumidos
 * (streak_shield_usage) — nunca o log derivado, que pode estar incompleto.
 * Dias calculados no fuso do produto (America/Sao_Paulo), com chave local
 * "yyyy-MM-dd".
 */
export async function getStreakCalendar(
  profileId: string,
  year: number,
  month: number,
): Promise<Record<string, StreakCalendarDayState>> {
  parseProfileId(profileId);

  const monthStart = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;
  const monthEndExclusive = `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}-01`;

  const [focusDays, protectedDays] = await Promise.all([
    getFocusDaysBetween(profileId, monthStart, monthEndExclusive),
    getProtectedDaysBetween(profileId, monthStart, monthEndExclusive),
  ]);
  const vacationRows = await getVacationPeriodsForStreak(profileId);
  const vacationDays = getVacationStreakDays(
    vacationRows.map((row) => ({
      startAt: row.start_at,
      startDate: vacationDateKey(row.start_date),
      plannedEndDate: vacationDateKey(row.planned_end_date),
      daysUsed: row.days_used,
      status: row.status,
      timezone: row.timezone,
    })),
    new Date(),
    APP_TIMEZONE,
  );

  return computeStreakDayStates({
    today: todayIso(),
    monthStart,
    monthEndExclusive,
    focusDays,
    protectedDays,
    vacationDays,
  });
}

/**
 * Dias que contam para a sequência em cada mês do ano (anel de meses do
 * calendário circular): foco completo ∪ escudo consumido, distintos —
 * mesma fonte de verdade do contador de streak e do calendário de dias.
 */
export async function getStreakMonthCounts(
  profileId: string,
  year: number,
): Promise<number[]> {
  parseProfileId(profileId);

  const [focusDays, protectedDays, vacationRows] = await Promise.all([
    getFocusDaysBetween(profileId, `${year}-01-01`, `${year + 1}-01-01`),
    getProtectedDaysBetween(profileId, `${year}-01-01`, `${year + 1}-01-01`),
    getVacationPeriodsForStreak(profileId),
  ]);
  const vacationDays = new Set(getVacationStreakDays(
    vacationRows.map((row) => ({
      startAt: row.start_at,
      startDate: vacationDateKey(row.start_date),
      plannedEndDate: vacationDateKey(row.planned_end_date),
      daysUsed: row.days_used,
      status: row.status,
      timezone: row.timezone,
    })),
    new Date(),
    APP_TIMEZONE,
  ));
  return computeMonthStreakCounts(
    focusDays,
    protectedDays.filter((day) => !vacationDays.has(day)),
  );
}

/** Dias com foco (regra única do streak) no intervalo [from, toExclusive). */
async function getFocusDaysBetween(
  profileId: string,
  fromDate: string,
  toDateExclusive: string,
): Promise<string[]> {
  const result = await pool.query<{ day: string }>(
    `select distinct to_char((ended_at at time zone $1)::date, 'YYYY-MM-DD') as day
       from focus_sessions
      where profile_id = $2
        and ${FOCUS_SESSION_WHERE}
        and (ended_at at time zone $1)::date >= $3::date
        and (ended_at at time zone $1)::date < $4::date`,
    [APP_TIMEZONE, profileId, fromDate, toDateExclusive],
  );
  return result.rows.map((row) => row.day);
}

/** Dias em que um escudo foi realmente consumido no intervalo [from, to). */
async function getProtectedDaysBetween(
  profileId: string,
  fromDate: string,
  toDateExclusive: string,
): Promise<string[]> {
  const result = await pool.query<{ day: string }>(
    `select to_char(used_on_date, 'YYYY-MM-DD') as day
       from streak_shield_usage
      where profile_id = $1
        and used_on_date >= $2::date
        and used_on_date < $3::date`,
    [profileId, fromDate, toDateExclusive],
  );
  return result.rows.map((row) => row.day);
}

/**
 * Lightweight function to get streak info from cached database values.
 * This does NOT recompute the streak - it reads from the already-persisted
 * streak_day_log table and profile streaks. Use this for read-only operations
 * to avoid the expensive computeStreak() which locks rows and scans 400+ days.
 *
 * Use computeStreak() only when you need to reconcile after a state change
 * (new focus session, shield usage, etc.).
 */
export async function getStreakInfo(
  profileId: string,
  today: string,
  computeIfMissing = false,
): Promise<StreakInfo> {
  parseProfileId(profileId);

  // Get basic streak info from profile
  const profileRes = await pool.query<{
    current_streak: number | null;
    longest_streak: number | null;
    streak_shield_count: number | null;
  }>(
    `select current_streak, longest_streak, streak_shield_count from profiles where id = $1`,
    [profileId],
  );

  if (!profileRes.rows[0]) {
    throw new NotFoundError("Perfil não encontrado.");
  }

  const currentStreak = profileRes.rows[0].current_streak ?? 0;
  const longestStreak = profileRes.rows[0].longest_streak ?? 0;
  const shieldCount = profileRes.rows[0].streak_shield_count ?? 0;
  const vacationRows = await getVacationPeriodsForStreak(profileId);
  const vacationDays = new Set(getVacationStreakDays(
    vacationRows.map((row) => ({
      startAt: row.start_at,
      startDate: vacationDateKey(row.start_date),
      plannedEndDate: vacationDateKey(row.planned_end_date),
      daysUsed: row.days_used,
      status: row.status,
      timezone: row.timezone,
    })),
    new Date(),
    APP_TIMEZONE,
  ));

  // Get today's focus sessions to check if today is qualified
  const sessionsRes = await pool.query<{ n: string | number }>(
    `select count(*)::int as n
       from focus_sessions
      where profile_id = $1
        and ended_at is not null
        and duration_minutes >= 1
        and (ended_at at time zone $2)::date = $3::date`,
    [profileId, APP_TIMEZONE, today],
  );
  const todaySessions = Number(sessionsRes.rows[0]?.n ?? 0);
  const todayQualified = todaySessions > 0;

  // Get status for today and yesterday from streak_day_log
  const yesterday = addDaysIso(today, -1);
  const logRes = await pool.query<{ log_date: string; status: string }>(
    `select to_char(log_date, 'YYYY-MM-DD') as log_date, status
       from streak_day_log
      where profile_id = $1 and log_date in ($2::date, $3::date)`,
    [profileId, yesterday, today],
  );
  const logByDate = new Map(logRes.rows.map((r) => [r.log_date, r.status]));

  // Get equipped shield icon
  let equippedShieldIconUrl: string | undefined;
  try {
    const equippedShieldId = await getEquippedShieldDesignId(profileId);
    if (equippedShieldId) {
      const design = await getStreakShieldDesignById(equippedShieldId);
      if (design) {
        equippedShieldIconUrl = design.iconUrl;
      }
    }
  } catch {
    // Ignore errors fetching shield icon
  }

  return {
    currentStreak,
    longestStreak,
    todayQualified,
    todayTotal: todaySessions,
    todayStatus: todayQualified
      ? "success"
      : vacationDays.has(today)
        ? "protected"
        : (logByDate.get(today) as StreakDayStatus | undefined) ?? null,
    yesterdayStatus: vacationDays.has(yesterday)
      ? "protected"
      : (logByDate.get(yesterday) as StreakDayStatus | undefined) ?? null,
    shieldCount,
    equippedShieldIconUrl,
  };
}

/**
 * Real-time streak hook, fired by focus.ts right after a session completes with
 * its full target duration reached. On the FIRST qualifying session of the day
 * it re-runs the streak evaluation so the current streak (profile row, day log
 * and the STREAK_DAY mission) updates immediately — the UI reflects it on the
 * next snapshot fetch instead of waiting for the next lazy evaluation.
 */
export async function onFocusSessionCompleted(profileId: string, day: string = todayIso()): Promise<{ previousStreak: number; currentStreak: number } | null> {
  const today = day;
  const prior = await pool.query<{ n: number }>(
    `select count(*)::int as n
       from focus_sessions
      where profile_id = $1
        and ended_at is not null
        and duration_minutes >= 1
        and (ended_at at time zone $2)::date = $3::date`,
    [profileId, APP_TIMEZONE, today],
  );
  // `prior` já inclui a sessão que acabou de completar: n === 1 significa
  // primeira sessão do dia — o momento de reavaliar o streak.
  if ((prior.rows[0]?.n ?? 0) === 1) {
    const before = await pool.query<{ current_streak: number }>(
      `select current_streak from profiles where id = $1`,
      [profileId],
    );
    const previousStreak = before.rows[0]?.current_streak ?? 0;
    const info = await computeStreak(profileId, today);
    return { previousStreak, currentStreak: info.currentStreak };
  }
  return null;
}

async function persistStreak(profileId: string, current: number, longest: number): Promise<void> {
  await pool.query(
    `update profiles
     set current_streak = $2,
         longest_streak = greatest(coalesce(longest_streak, 0), $3)
     where id = $1`,
     [profileId, current, longest],
  );
}
