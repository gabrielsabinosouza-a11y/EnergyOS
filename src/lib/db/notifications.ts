import "server-only";

import { randomUUID } from "node:crypto";
import pool from "@/lib/db";
import type { PoolClient } from "pg";
import {
  CONVERSATION_OPEN_WINDOW_MS,
  MESSAGE_NOTIFICATION_DAILY_LIMIT,
  buildGroupedMessageNotification,
  buildMessagePreview,
} from "@/lib/message-notification-content";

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

/**
 * Server-built grouped notification for a saved DM/group message.
 *
 * Keeps ONE unread row per (recipient, conversation): while that row is
 * unread, new messages update it in place (count in `data.unreadCount`,
 * title becomes "N novas mensagens de …") and do not consume a daily slot.
 * When no unread row exists, creating one does consume a slot of the
 * 10/day message-notification cap; at the cap the message is still
 * delivered, only the bell notification is skipped.
 *
 * All fields are derived here from server-side values passed by the
 * (server-only) callers — never from client input. The partial unique
 * index on (user_id, conversation_key) for unread rows is the backstop;
 * a 23505 race retries as an update.
 */
export interface MessageNotificationInput {
  recipientId: string;
  senderId: string;
  conversationKey: string;
  senderName: string;
  groupName?: string;
  /** Raw saved message text (server-side), or null for media-only. */
  previewText: string | null;
  fallbackLabel: string;
  url: string;
}

const SA_DAY_START_SQL =
  "((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo'";

export async function upsertMessageNotification(input: MessageNotificationInput): Promise<void> {
  if (input.recipientId === input.senderId) return;
  const preview = buildMessagePreview(input.previewText, input.fallbackLabel);

  for (let attempt = 0; attempt < 3; attempt++) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const enabled = await client.query<{ enabled: boolean }>(
        `select notifications_enabled as enabled from user_settings where profile_id = $1`,
        [input.recipientId],
      );
      if (!enabled.rows[0]?.enabled) {
        await client.query("rollback");
        return;
      }

      const existing = await client.query<{ id: number; data: Record<string, unknown> | string }>(
        `select id, data from notifications
         where user_id = $1 and conversation_key = $2
           and read_at is null and dismissed_at is null
         order by id desc limit 1 for update`,
        [input.recipientId, input.conversationKey],
      );
      const existingRow = existing.rows[0];
      if (existingRow) {
        const prevData =
          typeof existingRow.data === "string" ? JSON.parse(existingRow.data) : existingRow.data ?? {};
        const count = (Number(prevData.unreadCount ?? 1) || 1) + 1;
        const { title, body } = buildGroupedMessageNotification({
          count,
          senderName: input.senderName,
          groupName: input.groupName,
          preview,
        });
        const data = {
          url: input.url,
          senderId: input.senderId,
          conversationKey: input.conversationKey,
          unreadCount: count,
          preview,
        };
        await client.query(
          `update notifications
           set title = $2, body = $3, data = $4::jsonb, created_at = now()
           where id = $1`,
          [existingRow.id, title, body, JSON.stringify(data)],
        );
        await client.query("commit");
        return;
      }

      const daily = await client.query<{ count: number }>(
        `select count(*)::int as count from notifications
         where user_id = $1 and type = 'message' and created_at >= ${SA_DAY_START_SQL}`,
        [input.recipientId],
      );
      if (Number(daily.rows[0]?.count ?? 0) >= MESSAGE_NOTIFICATION_DAILY_LIMIT) {
        await client.query("rollback");
        return;
      }

      const { title, body } = buildGroupedMessageNotification({
        count: 1,
        senderName: input.senderName,
        groupName: input.groupName,
        preview,
      });
      const data = {
        url: input.url,
        senderId: input.senderId,
        conversationKey: input.conversationKey,
        unreadCount: 1,
        preview,
      };
      await client.query(
        `insert into notifications (user_id, type, title, body, data, idempotency_key, conversation_key)
         values ($1, 'message', $2, $3, $4::jsonb, $5, $6)`,
        [
          input.recipientId,
          title,
          body,
          JSON.stringify(data),
          `${input.conversationKey}:${randomUUID()}`,
          input.conversationKey,
        ],
      );
      await client.query("commit");
      return;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      if ((error as { code?: string })?.code === "23505" && attempt < 2) continue;
      throw error;
    } finally {
      client.release();
    }
  }
}

/** Message notification failures must never fail the (already saved) send. */
export async function tryNotifyMessageNotification(input: MessageNotificationInput): Promise<void> {
  try {
    await upsertMessageNotification(input);
  } catch (error) {
    console.error("[notifications] Failed to notify message.", {
      conversationKey: input.conversationKey,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Mark the grouped unread notification for a conversation as read
 * (called when the recipient opens the conversation). */
export async function markConversationNotificationRead(
  userId: string,
  conversationKey: string,
): Promise<void> {
  await pool.query(
    `update notifications set read_at = now()
     where user_id = $1 and conversation_key = $2
       and read_at is null and dismissed_at is null`,
    [userId, conversationKey],
  );
}

/** True when the recipient's read marker for this conversation is fresh,
 * i.e. they very likely have the chat open (clients refresh it on poll
 * ticks while visible). Used to suppress bell notifications for messages
 * the recipient is actively looking at. */
export async function wasConversationRecentlyRead(
  userId: string,
  kind: "dm",
  otherId: string,
): Promise<boolean>;
export async function wasConversationRecentlyRead(
  userId: string,
  kind: "group",
  groupId: number,
): Promise<boolean>;
export async function wasConversationRecentlyRead(
  userId: string,
  kind: "dm" | "group",
  idOrOtherId: string | number,
): Promise<boolean> {
  const result =
    kind === "dm"
      ? await pool.query<{ read_at: Date | string | null }>(
          `select read_at from dm_reads where profile_id = $1 and other_id = $2`,
          [userId, idOrOtherId],
        )
      : await pool.query<{ read_at: Date | string | null }>(
          `select read_at from group_reads where profile_id = $1 and group_id = $2`,
          [userId, idOrOtherId],
        );
  const readAt = result.rows[0]?.read_at;
  if (!readAt) return false;
  return Date.now() - new Date(readAt).getTime() < CONVERSATION_OPEN_WINDOW_MS;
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
