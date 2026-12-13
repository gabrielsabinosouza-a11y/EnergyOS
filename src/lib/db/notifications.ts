import pool from "@/lib/db";
import type { PoolClient } from "pg";

export type NotificationType =
  | "friend_request"
  | "message"
  | "group_invite"
  | "achievement"
  | "level_up"
  | "league_change"
  | "streak_warning"
  | "streak_shield"
  | "seasonal_event"
  | "daily_missions"
  | "store_event"
  | "habit"
  | "sleep_checkin"
  | "focus_session"
  | "premium"
  | "payment"
  | "admin";

export interface AppNotification {
  id: number;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

interface NotificationRow {
  id: number | string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  created_at: Date | string;
  read_at: Date | string | null;
}

function mapNotification(row: NotificationRow): AppNotification {
  return {
    id: Number(row.id),
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data ?? {},
    createdAt: typeof row.created_at === "string" ? row.created_at : row.created_at.toISOString(),
    readAt: row.read_at === null
      ? null
      : typeof row.read_at === "string"
        ? row.read_at
        : row.read_at.toISOString(),
  };
}

export async function createNotification(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  idempotencyKey: string;
}, client?: PoolClient): Promise<void> {
  await (client ?? pool).query(
    `insert into notifications (user_id, type, title, body, data, idempotency_key)
     select $1, $2, $3, $4, $5::jsonb, $6
     where exists (
       select 1 from user_settings where profile_id = $1 and notifications_enabled = true
     )
     on conflict (user_id, idempotency_key) do nothing`,
    [
      input.userId,
      input.type,
      input.title,
      input.body,
      JSON.stringify(input.data ?? {}),
      input.idempotencyKey,
    ],
  );
}

export async function upsertGroupedNotification(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  idempotencyKey: string;
}): Promise<void> {
  await pool.query(
    `insert into notifications (user_id, type, title, body, data, idempotency_key)
     select $1, $2, $3, $4, $5::jsonb, $6
     where exists (
       select 1 from user_settings where profile_id = $1 and notifications_enabled = true
     )
     on conflict (user_id, idempotency_key) do update set
       title = excluded.title,
       body = excluded.body,
       data = excluded.data,
       created_at = now(),
       read_at = null,
       dismissed_at = null`,
    [
      input.userId,
      input.type,
      input.title,
      input.body,
      JSON.stringify(input.data ?? {}),
      input.idempotencyKey,
    ],
  );
}

export async function tryCreateNotification(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  idempotencyKey: string;
}): Promise<void> {
  try {
    await createNotification(input);
  } catch (error) {
    console.error("[notifications] Failed to create notification.", {
      userId: input.userId,
      type: input.type,
      idempotencyKey: input.idempotencyKey,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function tryUpsertGroupedNotification(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  idempotencyKey: string;
}): Promise<void> {
  try {
    await upsertGroupedNotification(input);
  } catch (error) {
    console.error("[notifications] Failed to update grouped notification.", {
      userId: input.userId,
      type: input.type,
      idempotencyKey: input.idempotencyKey,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function listNotifications(
  userId: string,
  limit: number,
  offset: number,
): Promise<{ notifications: AppNotification[]; unreadCount: number; total: number }> {
  const [rows, counts] = await Promise.all([
    pool.query<NotificationRow>(
      `select id, type, title, body, data, created_at, read_at
       from notifications
       where user_id = $1 and dismissed_at is null
       order by created_at desc, id desc
       limit $2 offset $3`,
      [userId, limit, offset],
    ),
    pool.query<{ unread_count: number; total: number }>(
      `select
         count(*) filter (where read_at is null)::int as unread_count,
         count(*)::int as total
       from notifications
       where user_id = $1 and dismissed_at is null`,
      [userId],
    ),
  ]);
  return {
    notifications: rows.rows.map(mapNotification),
    unreadCount: Number(counts.rows[0]?.unread_count ?? 0),
    total: Number(counts.rows[0]?.total ?? 0),
  };
}

export async function markNotificationRead(userId: string, id: number): Promise<boolean> {
  const result = await pool.query(
    `update notifications set read_at = coalesce(read_at, now())
     where id = $1 and user_id = $2 and dismissed_at is null
     returning id`,
    [id, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await pool.query(
    `update notifications set read_at = now()
     where user_id = $1 and read_at is null and dismissed_at is null`,
    [userId],
  );
}

export async function dismissNotification(userId: string, id: number): Promise<boolean> {
  const result = await pool.query(
    `update notifications set dismissed_at = now()
     where id = $1 and user_id = $2 and dismissed_at is null
     returning id`,
    [id, userId],
  );
  return (result.rowCount ?? 0) > 0;
}
