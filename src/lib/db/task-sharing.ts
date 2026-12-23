import pool from "../db";
import type {
  Category,
  PlanEndType,
  PlanRepeatType,
  SharedTaskAccessRole,
  SharedTaskComment,
  SharedTaskDetail,
  SharedTaskSource,
  SharedTaskSummary,
  SharedTasksResponse,
  TaskSharePermissions,
  TaskShareRecord,
  TaskShareResourceType,
  TaskShareRole,
  TaskShareTargetType,
  TaskSharingUser,
} from "@/types";
import { ForbiddenError, NotFoundError } from "../errors";
import { parseProfileId, ValidationError } from "./validation";
import { deleteWeeklyPlan, updateWeeklyPlan, type UpdateWeeklyPlanInput } from "./weekly-plans";
import {
  deleteWeeklyPlanSeries,
  updateWeeklyPlanSeries,
  type UpdateWeeklyPlanSeriesInput,
} from "./weekly-plans-series";

export const TASK_SHARE_ROLES: readonly TaskShareRole[] = ["VIEWER", "COMMENTER", "EDITOR"];
export const TASK_SHARE_RESOURCE_TYPES: readonly TaskShareResourceType[] = ["plan", "series"];
export const TASK_SHARE_TARGET_TYPES: readonly TaskShareTargetType[] = ["friend", "group"];

const ROLE_RANK: Record<SharedTaskAccessRole, number> = {
  VIEWER: 1,
  COMMENTER: 2,
  EDITOR: 3,
  OWNER: 4,
};

const NOTE_MAX = 1000;
const COMMENT_MAX = 2000;

const FRIEND_FALLBACK_LABEL = "Amigo";
const GROUP_FALLBACK_LABEL = "Grupo";

/** Shared SQL predicate: the share currently grants access to viewer $1. */
const ACTIVE_SHARE_CONDITION = `
  (
    (
      s.target_type = 'friend'
      and s.target_id = $1
      and exists (
        select 1 from friendships f
        where f.status = 'accepted'
          and least(f.requester_id, f.addressee_id) = least($1::text, s.owner_id)
          and greatest(f.requester_id, f.addressee_id) = greatest($1::text, s.owner_id)
      )
    )
    or
    (
      s.target_type = 'group'
      and exists (
        select 1 from group_members viewer_gm
        where viewer_gm.group_id::text = s.target_id
          and viewer_gm.profile_id = $1
          and coalesce(viewer_gm.is_banned, false) = false
      )
      and exists (
        select 1 from group_members owner_gm
        where owner_gm.group_id::text = s.target_id
          and owner_gm.profile_id = s.owner_id
          and coalesce(owner_gm.is_banned, false) = false
      )
    )
  )
`;

export function parseTaskShareResourceType(value: unknown): TaskShareResourceType {
  if (typeof value !== "string") throw new ValidationError("Tipo de tarefa inválido.");
  const normalized = value.trim().toLowerCase();
  if (normalized === "plan" || normalized === "series") return normalized;
  throw new ValidationError("Tipo de tarefa inválido.");
}

export function parseTaskShareTargetType(value: unknown): TaskShareTargetType {
  if (typeof value !== "string") throw new ValidationError("Tipo de destinatário inválido.");
  const normalized = value.trim().toLowerCase();
  if (normalized === "friend" || normalized === "group") return normalized;
  throw new ValidationError("Tipo de destinatário inválido.");
}

export function parseTaskShareRole(value: unknown): TaskShareRole {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (raw === "VIEWER" || raw === "COMMENTER" || raw === "EDITOR") return raw;
  throw new ValidationError("Função de compartilhamento inválida.");
}

export function parseSharedResourceId(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new ValidationError("Tarefa inválida.");
  }
  return numeric;
}

export function parseTaskShareId(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new ValidationError("Compartilhamento inválido.");
  }
  return numeric;
}

export function parseTaskCommentId(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new ValidationError("Comentário inválido.");
  }
  return numeric;
}

/**
 * Resolves the owner segment of `/api/shared-tasks/[ownerId]/...`.
 * "me" lets the planner manage the signed-in user's own tasks without
 * exposing a profile id in the UI; other segments are normalized profile ids.
 */
export function resolveSharedTaskOwnerId(rawOwner: string, authProfileId: string): string {
  const authenticated = parseProfileId(authProfileId);
  if (rawOwner.trim() === "me") return authenticated;
  return parseProfileId(rawOwner.trim());
}

export function getTaskSharePermissions(role: SharedTaskAccessRole): TaskSharePermissions {
  return {
    canView: true,
    canComment: role === "COMMENTER" || role === "EDITOR" || role === "OWNER",
    canEdit: role === "EDITOR" || role === "OWNER",
    canManageShares: role === "OWNER",
    canDelete: role === "OWNER",
  };
}

export function pickHighestTaskShareRole(roles: readonly TaskShareRole[]): TaskShareRole | null {
  let best: TaskShareRole | null = null;
  for (const role of roles) {
    if (!best || ROLE_RANK[role] > ROLE_RANK[best]) best = role;
  }
  return best;
}

export function canDeleteSharedTaskComment(
  role: SharedTaskAccessRole,
  actorId: string,
  commentAuthorId: string,
): boolean {
  return role === "OWNER" || actorId === commentAuthorId;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

function normalizeTime(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.slice(0, 5);
}

function normalizeDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value.slice(0, 10);
}

function storedRole(value: string): TaskShareRole | null {
  const raw = value.trim().toUpperCase();
  return raw === "VIEWER" || raw === "COMMENTER" || raw === "EDITOR" ? raw : null;
}

function storedResourceType(value: string): TaskShareResourceType {
  return value === "series" ? "series" : "plan";
}

function parseStoredTargetType(value: string): TaskShareTargetType {
  return value === "group" ? "group" : "friend";
}

interface SharedResourceRow {
  id: string | number;
  profile_id: string;
  title: string;
  note: string | null;
  plan_date: string | null;
  start_time: string | null;
  end_time: string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  duration_minutes: number | null;
  repeat_type: string | null;
  repeat_days: number[] | string[] | null;
  repeat_interval: number | null;
  repeat_end_type: string | null;
  repeat_end_date: string | null;
  repeat_end_count: number | null;
  category_id: string | number;
  category_user_id: string | null;
  category_name: string;
  category_color: string;
  category_icon: string | null;
  category_is_custom: boolean;
  category_created_at: Date | string;
  owner_display_name: string;
  owner_username: string | null;
  owner_photo_url: string | null;
  owner_equipped_decoration_id: string | null;
}

interface LoadedSharedTask {
  resourceId: number;
  owner: TaskSharingUser;
  title: string;
  note: string | null;
  category: Category;
  planDate: string | null;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  isRecurring: boolean;
  repeatType: PlanRepeatType | null;
  repeatDays: number[] | null;
  repeatInterval: number | null;
  repeatEndType: PlanEndType | null;
  repeatEndDate: string | null;
  repeatEndCount: number | null;
  completedAt: string | null;
  createdAt: string;
}

const PLAN_RESOURCE_SELECT = `
  select w.id, w.profile_id, w.title, w.note,
         w.plan_date::text as plan_date,
         w.start_time::text as start_time,
         w.end_time::text as end_time,
         w.completed_at, w.created_at,
         null::int as duration_minutes,
         null::text as repeat_type,
         null::int[] as repeat_days,
         null::int as repeat_interval,
         null::text as repeat_end_type,
         null::text as repeat_end_date,
         null::int as repeat_end_count,
         c.id as category_id, c.user_id as category_user_id, c.name as category_name,
         c.color as category_color, c.icon as category_icon, c.is_custom as category_is_custom,
         c.created_at as category_created_at,
         p.display_name as owner_display_name,
         p.username as owner_username,
         p.photo_url as owner_photo_url,
         p.equipped_decoration_id as owner_equipped_decoration_id
  from weekly_plans w
  join categories c on c.id = w.category_id
  join profiles p on p.id = w.profile_id
  where w.profile_id = $1 and w.id = $2
`;

const SERIES_RESOURCE_SELECT = `
  select s.id, s.profile_id, s.title, s.note,
         s.start_date::text as plan_date,
         s.start_time::text as start_time,
         null::text as end_time,
         null::timestamptz as completed_at,
         s.created_at,
         s.duration_minutes,
         s.repeat_type,
         s.repeat_days,
         s.repeat_interval,
         s.end_type as repeat_end_type,
         s.end_date::text as repeat_end_date,
         s.end_count as repeat_end_count,
         c.id as category_id, c.user_id as category_user_id, c.name as category_name,
         c.color as category_color, c.icon as category_icon, c.is_custom as category_is_custom,
         c.created_at as category_created_at,
         p.display_name as owner_display_name,
         p.username as owner_username,
         p.photo_url as owner_photo_url,
         p.equipped_decoration_id as owner_equipped_decoration_id
  from weekly_plan_series s
  join categories c on c.id = s.category_id
  join profiles p on p.id = s.profile_id
  where s.profile_id = $1 and s.id = $2 and s.archived = false
`;

function mapLoadedResource(row: SharedResourceRow, resourceType: TaskShareResourceType): LoadedSharedTask {
  const category: Category = {
    id: Number(row.category_id),
    userId: row.category_user_id,
    name: row.category_name,
    color: row.category_color,
    icon: row.category_icon,
    isCustom: row.category_is_custom,
    createdAt: toIso(row.category_created_at),
  };

  const repeatType: PlanRepeatType | null =
    row.repeat_type === "once" || row.repeat_type === "weekly" || row.repeat_type === "interval"
      ? row.repeat_type
      : null;
  const repeatEndType: PlanEndType | null =
    row.repeat_end_type === "never" || row.repeat_end_type === "date" || row.repeat_end_type === "count"
      ? row.repeat_end_type
      : null;
  const repeatDays = resourceType === "series" && Array.isArray(row.repeat_days)
    ? row.repeat_days.map((day) => Number(day)).filter((day) => Number.isInteger(day))
    : null;

  return {
    resourceId: Number(row.id),
    owner: {
      id: row.profile_id,
      displayName: row.owner_display_name,
      username: row.owner_username,
      photoUrl: row.owner_photo_url,
      equippedDecorationId: row.owner_equipped_decoration_id,
    },
    title: row.title,
    note: row.note,
    category,
    planDate: normalizeDate(row.plan_date),
    startTime: normalizeTime(row.start_time),
    endTime: normalizeTime(row.end_time),
    durationMinutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
    isRecurring: resourceType === "series",
    repeatType: resourceType === "series" ? repeatType : null,
    repeatDays,
    repeatInterval: resourceType === "series" && row.repeat_interval !== null
      ? Number(row.repeat_interval)
      : null,
    repeatEndType: resourceType === "series" ? repeatEndType : null,
    repeatEndDate: resourceType === "series" ? normalizeDate(row.repeat_end_date) : null,
    repeatEndCount: resourceType === "series" && row.repeat_end_count !== null
      ? Number(row.repeat_end_count)
      : null,
    completedAt: toIsoOrNull(row.completed_at),
    createdAt: toIso(row.created_at),
  };
}

async function loadSharedResource(
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<LoadedSharedTask | null> {
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const owner = parseProfileId(ownerId);
  const result = type === "plan"
    ? await pool.query<SharedResourceRow>(PLAN_RESOURCE_SELECT, [owner, id])
    : await pool.query<SharedResourceRow>(SERIES_RESOURCE_SELECT, [owner, id]);
  const row = result.rows[0];
  return row ? mapLoadedResource(row, type) : null;
}

function decorateSharedTask(
  loaded: LoadedSharedTask,
  resourceType: TaskShareResourceType,
  role: SharedTaskAccessRole,
  sources: SharedTaskSource[],
  commentsCount: number,
  sharesCount: number,
): SharedTaskSummary {
  return {
    owner: loaded.owner,
    resourceType,
    resourceId: loaded.resourceId,
    title: loaded.title,
    note: loaded.note,
    category: loaded.category,
    planDate: loaded.planDate,
    startTime: loaded.startTime,
    endTime: loaded.endTime,
    durationMinutes: loaded.durationMinutes,
    isRecurring: loaded.isRecurring,
    repeatType: loaded.repeatType,
    repeatDays: loaded.repeatDays,
    repeatInterval: loaded.repeatInterval,
    repeatEndType: loaded.repeatEndType,
    repeatEndDate: loaded.repeatEndDate,
    repeatEndCount: loaded.repeatEndCount,
    completedAt: loaded.completedAt,
    createdAt: loaded.createdAt,
    role,
    sources,
    commentsCount,
    sharesCount,
    permissions: getTaskSharePermissions(role),
  };
}

/**
 * Resolves the highest active role granting viewer access to a task.
 * - Owner always gets full access.
 * - Friend shares require an accepted friendship with the owner.
 * - Group shares require both viewer and owner to be active (non-banned) members.
 */
export async function resolveSharedTaskRole(
  viewerId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<SharedTaskAccessRole | null> {
  const viewer = parseProfileId(viewerId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  if (viewer === owner) return "OWNER";

  const result = await pool.query<{ role: string }>(
    `select s.role
      from task_shares s
      where s.owner_id = $2
        and s.resource_type = $3
        and s.resource_id = $4
        and ${ACTIVE_SHARE_CONDITION}`,
    [viewer, owner, type, id],
  );

  const roles: TaskShareRole[] = [];
  for (const row of result.rows) {
    const role = storedRole(row.role);
    if (role) roles.push(role);
  }
  return pickHighestTaskShareRole(roles);
}

async function countTaskComments(
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<number> {
  const result = await pool.query<{ count: string | number }>(
    `select count(*)::int as count
      from task_comments
      where owner_id = $1 and resource_type = $2 and resource_id = $3`,
    [ownerId, resourceType, resourceId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function countTaskShares(
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<number> {
  const result = await pool.query<{ count: string | number }>(
    `select count(*)::int as count
      from task_shares
      where owner_id = $1 and resource_type = $2 and resource_id = $3`,
    [ownerId, resourceType, resourceId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function listActiveTaskSources(
  viewerId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<SharedTaskSource[]> {
  const result = await pool.query<{
    target_type: string;
    target_id: string;
    target_name: string | null;
  }>(
    `select s.target_type, s.target_id,
            case when s.target_type = 'friend' then p.display_name else g.name end as target_name
       from task_shares s
       left join profiles p on s.target_type = 'friend' and p.id = s.target_id
       left join groups g on s.target_type = 'group' and g.id::text = s.target_id
      where s.owner_id = $2
        and s.resource_type = $3
        and s.resource_id = $4
        and ${ACTIVE_SHARE_CONDITION}
      order by s.created_at asc, s.id asc`,
    [viewerId, ownerId, resourceType, resourceId],
  );

  const seen = new Set<string>();
  const sources: SharedTaskSource[] = [];
  for (const row of result.rows) {
    const targetType = parseStoredTargetType(row.target_type);
    const key = `${targetType}:${row.target_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push({
      targetType,
      targetId: row.target_id,
      targetName: row.target_name ?? (targetType === "friend" ? FRIEND_FALLBACK_LABEL : GROUP_FALLBACK_LABEL),
    });
  }
  return sources;
}

interface TaskShareRow {
  id: string | number;
  owner_id: string;
  resource_type: string;
  resource_id: string | number;
  target_type: string;
  target_id: string;
  role: string;
  created_at: Date | string;
  updated_at: Date | string;
  target_name: string | null;
  target_username: string | null;
  target_photo_url: string | null;
  target_avatar_emoji: string | null;
  target_avatar_url: string | null;
}

function mapTaskShare(row: TaskShareRow): TaskShareRecord {
  const targetType = parseStoredTargetType(row.target_type);
  return {
    id: Number(row.id),
    ownerId: row.owner_id,
    resourceType: storedResourceType(row.resource_type),
    resourceId: Number(row.resource_id),
    targetType,
    targetId: row.target_id,
    targetName: row.target_name ?? (targetType === "group" ? `${GROUP_FALLBACK_LABEL} #${row.target_id}` : FRIEND_FALLBACK_LABEL),
    targetUsername: row.target_username,
    targetPhotoUrl: row.target_photo_url,
    targetAvatarEmoji: row.target_avatar_emoji,
    targetAvatarUrl: row.target_avatar_url,
    role: storedRole(row.role) ?? "VIEWER",
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

async function queryTaskShares(
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<TaskShareRecord[]> {
  const result = await pool.query<TaskShareRow>(
    `select s.id, s.owner_id, s.resource_type, s.resource_id, s.target_type, s.target_id,
            s.role, s.created_at, s.updated_at,
            p.display_name as target_name,
            p.username as target_username,
            p.photo_url as target_photo_url,
            g.avatar_emoji as target_avatar_emoji,
            g.avatar_url as target_avatar_url
       from task_shares s
       left join profiles p on s.target_type = 'friend' and p.id = s.target_id
       left join groups g on s.target_type = 'group' and g.id::text = s.target_id
      where s.owner_id = $1 and s.resource_type = $2 and s.resource_id = $3
      order by s.created_at asc, s.id asc`,
    [ownerId, resourceType, resourceId],
  );
  return result.rows.map(mapTaskShare);
}

interface CommentRow {
  id: string | number;
  owner_id: string;
  resource_type: string;
  resource_id: string | number;
  author_id: string;
  body: string;
  created_at: Date | string;
  author_display_name: string;
  author_username: string | null;
  author_photo_url: string | null;
  author_equipped_decoration_id: string | null;
}

function mapTaskComment(
  row: CommentRow,
  role: SharedTaskAccessRole,
  actorId: string,
): SharedTaskComment {
  return {
    id: Number(row.id),
    ownerId: row.owner_id,
    resourceType: storedResourceType(row.resource_type),
    resourceId: Number(row.resource_id),
    author: {
      id: row.author_id,
      displayName: row.author_display_name,
      username: row.author_username,
      photoUrl: row.author_photo_url,
      equippedDecorationId: row.author_equipped_decoration_id,
    },
    body: row.body,
    createdAt: toIso(row.created_at),
    canDelete: canDeleteSharedTaskComment(role, actorId, row.author_id),
  };
}

const COMMENT_SELECT = `
  select c.id, c.owner_id, c.resource_type, c.resource_id, c.author_id, c.body, c.created_at,
         p.display_name as author_display_name,
         p.username as author_username,
         p.photo_url as author_photo_url,
         p.equipped_decoration_id as author_equipped_decoration_id
    from task_comments c
    join profiles p on p.id = c.author_id
`;

async function queryTaskComments(
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  role: SharedTaskAccessRole,
  actorId: string,
): Promise<SharedTaskComment[]> {
  const result = await pool.query<CommentRow>(
    `${COMMENT_SELECT}
     where c.owner_id = $1 and c.resource_type = $2 and c.resource_id = $3
     order by c.created_at asc, c.id asc`,
    [ownerId, resourceType, resourceId],
  );
  return result.rows.map((row) => mapTaskComment(row, role, actorId));
}

function parseCommentBody(value: unknown): string {
  if (typeof value !== "string") throw new ValidationError("Comentário não pode ficar vazio.");
  const trimmed = value.trim();
  if (!trimmed) throw new ValidationError("Comentário não pode ficar vazio.");
  if (trimmed.length > COMMENT_MAX) {
    throw new ValidationError(`O comentário deve ter no máximo ${COMMENT_MAX} caracteres.`);
  }
  return trimmed;
}

function parseSharedNote(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new ValidationError("Nota inválida.");
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > NOTE_MAX) {
    throw new ValidationError(`A nota deve ter no máximo ${NOTE_MAX} caracteres.`);
  }
  return trimmed;
}

/**
 * Lists tasks shared with the viewer (incoming) and tasks the viewer has
 * shared (outgoing). Resources deleted/archived after a stale share are
 * skipped rather than surfaced as broken cards.
 */
export async function listSharedTasks(viewerId: string): Promise<SharedTasksResponse> {
  const viewer = parseProfileId(viewerId);

  const [activeRows, outgoingRows] = await Promise.all([
    pool.query<{
      id: string | number;
      owner_id: string;
      resource_type: string;
      resource_id: string | number;
      role: string;
      target_type: string;
      target_id: string;
      target_name: string | null;
    }>(
      `select s.id, s.owner_id, s.resource_type, s.resource_id, s.role,
              s.target_type, s.target_id,
              case when s.target_type = 'friend' then p.display_name else g.name end as target_name
         from task_shares s
         left join profiles p on s.target_type = 'friend' and p.id = s.target_id
         left join groups g on s.target_type = 'group' and g.id::text = s.target_id
        where s.owner_id <> $1::text
          and ${ACTIVE_SHARE_CONDITION}
        order by s.created_at desc, s.id desc
        limit 300`,
      [viewer],
    ),
    pool.query<{
      resource_type: string;
      resource_id: string | number;
      shares_count: string | number;
      comments_count: string | number;
    }>(
      `select s.resource_type, s.resource_id,
              count(*)::int as shares_count,
              (select count(*)::int
                 from task_comments c
                where c.owner_id = $1
                  and c.resource_type = s.resource_type
                  and c.resource_id = s.resource_id) as comments_count
         from task_shares s
        where s.owner_id = $1
        group by s.resource_type, s.resource_id
        order by max(s.updated_at) desc, s.resource_id desc
        limit 100`,
      [viewer],
    ),
  ]);

  interface IncomingGroup {
    ownerId: string;
    resourceType: TaskShareResourceType;
    resourceId: number;
    roles: TaskShareRole[];
    sources: Map<string, SharedTaskSource>;
  }
  const groups = new Map<string, IncomingGroup>();
  for (const row of activeRows.rows) {
    const resourceType = storedResourceType(row.resource_type);
    const resourceId = Number(row.resource_id);
    const key = `${row.owner_id}|${resourceType}|${resourceId}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        ownerId: row.owner_id,
        resourceType,
        resourceId,
        roles: [],
        sources: new Map<string, SharedTaskSource>(),
      };
      groups.set(key, group);
    }
    const role = storedRole(row.role);
    if (role) group.roles.push(role);
    const targetType = parseStoredTargetType(row.target_type);
    const sourceKey = `${targetType}:${row.target_id}`;
    if (!group.sources.has(sourceKey)) {
      group.sources.set(sourceKey, {
        targetType,
        targetId: row.target_id,
        targetName: row.target_name ?? (targetType === "friend" ? FRIEND_FALLBACK_LABEL : GROUP_FALLBACK_LABEL),
      });
    }
  }

  const incoming = (await Promise.all(
    [...groups.values()].map(async (group) => {
      const role = pickHighestTaskShareRole(group.roles);
      if (!role) return null;
      const [loaded, commentsCount, sharesCount] = await Promise.all([
        loadSharedResource(group.ownerId, group.resourceType, group.resourceId),
        countTaskComments(group.ownerId, group.resourceType, group.resourceId),
        countTaskShares(group.ownerId, group.resourceType, group.resourceId),
      ]);
      if (!loaded) return null;
      return decorateSharedTask(
        loaded,
        group.resourceType,
        role,
        [...group.sources.values()],
        commentsCount,
        sharesCount,
      );
    }),
  )).filter((task): task is SharedTaskSummary => task !== null);

  const outgoing = (await Promise.all(
    outgoingRows.rows.map(async (row) => {
      const resourceType = storedResourceType(row.resource_type);
      const resourceId = Number(row.resource_id);
      const loaded = await loadSharedResource(viewer, resourceType, resourceId);
      if (!loaded) return null;
      return decorateSharedTask(
        loaded,
        resourceType,
        "OWNER",
        [],
        Number(row.comments_count ?? 0),
        Number(row.shares_count ?? 0),
      );
    }),
  )).filter((task): task is SharedTaskSummary => task !== null);

  const sortTasks = (tasks: SharedTaskSummary[]) =>
    tasks.sort((a, b) => {
      const aDate = a.planDate ?? "9999-12-31";
      const bDate = b.planDate ?? "9999-12-31";
      return aDate.localeCompare(bDate)
        || a.title.localeCompare(b.title)
        || a.owner.displayName.localeCompare(b.owner.displayName);
    });

  return { incoming: sortTasks(incoming), outgoing: sortTasks(outgoing) };
}

/** Owner-only list of current shares for a task. */
export async function listTaskShares(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<TaskShareRecord[]> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  if (actor !== owner) throw new ForbiddenError("Somente o dono pode gerenciar compartilhamentos.");
  const loaded = await loadSharedResource(owner, type, id);
  if (!loaded) throw new NotFoundError("Tarefa não encontrada.");
  return queryTaskShares(owner, type, id);
}

export async function shareTask(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  input: Record<string, unknown>,
): Promise<TaskShareRecord> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  if (actor !== owner) throw new ForbiddenError("Somente o dono pode compartilhar esta tarefa.");
  const loaded = await loadSharedResource(owner, type, id);
  if (!loaded) throw new NotFoundError("Tarefa não encontrada.");

  const targetType = parseTaskShareTargetType(input.targetType);
  const role = parseTaskShareRole(input.role);
  const rawTargetId = input.targetId;
  if (typeof rawTargetId !== "string" && typeof rawTargetId !== "number") {
    throw new ValidationError("Destinatário inválido.");
  }

  let targetId: string;
  if (targetType === "friend") {
    targetId = parseProfileId(String(rawTargetId).trim());
    if (targetId === owner) throw new ValidationError("Você não pode compartilhar consigo mesmo.");
    const friendship = await pool.query(
      `select 1 from friendships
        where status = 'accepted'
          and least(requester_id, addressee_id) = least($1::text, $2::text)
          and greatest(requester_id, addressee_id) = greatest($1::text, $2::text)`,
      [owner, targetId],
    );
    if (!friendship.rows[0]) {
      throw new ForbiddenError("Você só pode compartilhar com amigos aceitos.");
    }
  } else {
    const groupId = Number(typeof rawTargetId === "string" ? rawTargetId.trim() : rawTargetId);
    if (!Number.isSafeInteger(groupId) || groupId <= 0) throw new ValidationError("Grupo inválido.");
    const membership = await pool.query(
      `select 1 from group_members gm
         join groups g on g.id = gm.group_id
        where gm.group_id = $1 and gm.profile_id = $2
          and coalesce(gm.is_banned, false) = false`,
      [groupId, owner],
    );
    if (!membership.rows[0]) {
      throw new ForbiddenError("Você só pode compartilhar com grupos dos quais participa.");
    }
    targetId = String(groupId);
  }

  const inserted = await pool.query<{ id: string | number }>(
    `insert into task_shares
       (owner_id, resource_type, resource_id, target_type, target_id, role, updated_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (owner_id, resource_type, resource_id, target_type, target_id)
     do update set role = excluded.role, updated_at = now()
     returning id`,
    [owner, type, id, targetType, targetId, role],
  );
  const shareId = Number(inserted.rows[0]?.id);
  const shares = await queryTaskShares(owner, type, id);
  const share = shares.find((item) => item.id === shareId);
  if (!share) throw new NotFoundError("Compartilhamento não encontrado.");
  return share;
}

export async function updateTaskShareRole(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  shareId: number,
  roleInput: unknown,
): Promise<TaskShareRecord> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const share = parseTaskShareId(shareId);
  const role = parseTaskShareRole(roleInput);
  if (actor !== owner) throw new ForbiddenError("Somente o dono pode alterar funções.");

  const updated = await pool.query(
    `update task_shares
        set role = $5, updated_at = now()
      where id = $1 and owner_id = $2 and resource_type = $3 and resource_id = $4`,
    [share, owner, type, id, role],
  );
  if ((updated.rowCount ?? 0) === 0) throw new NotFoundError("Compartilhamento não encontrado.");
  const shares = await queryTaskShares(owner, type, id);
  const result = shares.find((item) => item.id === share);
  if (!result) throw new NotFoundError("Compartilhamento não encontrado.");
  return result;
}

export async function revokeTaskShare(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  shareId: number,
): Promise<void> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const share = parseTaskShareId(shareId);
  if (actor !== owner) throw new ForbiddenError("Somente o dono pode revogar acessos.");

  const deleted = await pool.query(
    `delete from task_shares
      where id = $1 and owner_id = $2 and resource_type = $3 and resource_id = $4`,
    [share, owner, type, id],
  );
  if ((deleted.rowCount ?? 0) === 0) throw new NotFoundError("Compartilhamento não encontrado.");
}

export async function addTaskComment(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  bodyInput: unknown,
): Promise<SharedTaskComment> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const loaded = await loadSharedResource(owner, type, id);
  if (!loaded) throw new NotFoundError("Tarefa não encontrada.");
  const role = await resolveSharedTaskRole(actor, owner, type, id);
  if (!role) throw new ForbiddenError("Você não tem acesso a esta tarefa.");
  if (!getTaskSharePermissions(role).canComment) {
    throw new ForbiddenError("Você precisa ser comentarista ou editor para comentar.");
  }
  const body = parseCommentBody(bodyInput);

  const inserted = await pool.query<{ id: string | number }>(
    `insert into task_comments (owner_id, resource_type, resource_id, author_id, body)
     values ($1, $2, $3, $4, $5)
     returning id`,
    [owner, type, id, actor, body],
  );
  const result = await pool.query<CommentRow>(
    `${COMMENT_SELECT} where c.id = $1`,
    [inserted.rows[0]?.id],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Comentário não encontrado.");
  return mapTaskComment(row, role, actor);
}

export async function listTaskComments(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<SharedTaskComment[]> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const loaded = await loadSharedResource(owner, type, id);
  if (!loaded) throw new NotFoundError("Tarefa não encontrada.");
  const role = await resolveSharedTaskRole(actor, owner, type, id);
  if (!role) throw new ForbiddenError("Você não tem acesso a esta tarefa.");
  return queryTaskComments(owner, type, id, role, actor);
}

export async function deleteTaskComment(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  commentId: number,
): Promise<void> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const comment = parseTaskCommentId(commentId);
  const loaded = await loadSharedResource(owner, type, id);
  if (!loaded) throw new NotFoundError("Tarefa não encontrada.");
  const role = await resolveSharedTaskRole(actor, owner, type, id);
  if (!role) throw new ForbiddenError("Você não tem acesso a esta tarefa.");

  const found = await pool.query<{ author_id: string }>(
    `select author_id from task_comments
      where id = $1 and owner_id = $2 and resource_type = $3 and resource_id = $4`,
    [comment, owner, type, id],
  );
  const row = found.rows[0];
  if (!row) throw new NotFoundError("Comentário não encontrado.");
  if (!canDeleteSharedTaskComment(role, actor, row.author_id)) {
    throw new ForbiddenError("Você não pode excluir este comentário.");
  }

  await pool.query(
    `delete from task_comments
      where id = $1 and owner_id = $2 and resource_type = $3 and resource_id = $4`,
    [comment, owner, type, id],
  );
}

export async function getSharedTaskDetail(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<SharedTaskDetail> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const loaded = await loadSharedResource(owner, type, id);
  if (!loaded) throw new NotFoundError("Tarefa não encontrada.");
  const role = await resolveSharedTaskRole(actor, owner, type, id);
  if (!role) throw new ForbiddenError("Você não tem acesso a esta tarefa.");

  const [comments, shares, sources, sharesCount] = await Promise.all([
    queryTaskComments(owner, type, id, role, actor),
    role === "OWNER" ? queryTaskShares(owner, type, id) : Promise.resolve([]),
    role === "OWNER" ? Promise.resolve([]) : listActiveTaskSources(actor, owner, type, id),
    countTaskShares(owner, type, id),
  ]);
  const task = decorateSharedTask(loaded, type, role, sources, comments.length, sharesCount);
  return { task, comments, shares };
}

/**
 * Editor/owner mutation. Runs the existing planner update against the task
 * owner's profile id so all owner-scoped validation/writes happen on their
 * behalf. The API route marks the owner's calendar dirty after this succeeds.
 */
export async function updateSharedTask(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  rawInput: Record<string, unknown>,
): Promise<SharedTaskDetail> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  const loaded = await loadSharedResource(owner, type, id);
  if (!loaded) throw new NotFoundError("Tarefa não encontrada.");
  const role = await resolveSharedTaskRole(actor, owner, type, id);
  if (!role) throw new ForbiddenError("Você não tem acesso a esta tarefa.");
  if (!getTaskSharePermissions(role).canEdit) {
    throw new ForbiddenError("Você não tem permissão para editar esta tarefa.");
  }
  if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) {
    throw new ValidationError("Dados inválidos.");
  }

  const has = (key: string) => Object.prototype.hasOwnProperty.call(rawInput, key);
  if (type === "plan") {
    const patch: UpdateWeeklyPlanInput = {};
    if (has("title")) patch.title = rawInput.title as string;
    if (has("note")) patch.note = parseSharedNote(rawInput.note);
    if (has("planDate")) patch.planDate = rawInput.planDate === null ? null : rawInput.planDate as string;
    if (has("startTime")) patch.startTime = rawInput.startTime as string | null;
    if (has("endTime")) patch.endTime = rawInput.endTime as string | null;
    // Validate the resulting interval against the untouched side so an editor
    // cannot create an end-before-start range with a partial time update.
    if (patch.startTime !== undefined && patch.endTime === undefined && loaded.endTime) {
      patch.endTime = loaded.endTime;
    }
    if (patch.endTime !== undefined && patch.startTime === undefined && loaded.startTime) {
      patch.startTime = loaded.startTime;
    }
    if (Object.keys(patch).length === 0) throw new ValidationError("Nada para atualizar.");
    await updateWeeklyPlan(owner, id, patch);
  } else {
    const patch: UpdateWeeklyPlanSeriesInput = {};
    if (has("title")) patch.title = rawInput.title as string;
    if (has("note")) patch.note = parseSharedNote(rawInput.note);
    if (has("startTime")) patch.startTime = rawInput.startTime as string | null;
    if (has("durationMinutes")) {
      patch.durationMinutes = rawInput.durationMinutes === null
        ? null
        : rawInput.durationMinutes as number;
    }
    if (Object.keys(patch).length === 0) throw new ValidationError("Nada para atualizar.");
    await updateWeeklyPlanSeries(owner, id, patch);
  }

  return getSharedTaskDetail(actor, owner, type, id);
}

/** Owner-only deletion through the shared-task route. */
export async function deleteSharedTask(
  actorId: string,
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
): Promise<void> {
  const actor = parseProfileId(actorId);
  const owner = parseProfileId(ownerId);
  const type = parseTaskShareResourceType(resourceType);
  const id = parseSharedResourceId(resourceId);
  if (actor !== owner) throw new ForbiddenError("Somente o dono pode excluir esta tarefa.");
  if (type === "plan") await deleteWeeklyPlan(owner, id);
  else await deleteWeeklyPlanSeries(owner, id);
}
