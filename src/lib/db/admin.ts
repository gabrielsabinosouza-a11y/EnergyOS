import pool from "../db";
import { NotFoundError, ForbiddenError, ConflictError } from "../errors";
import { parseProfileId, parseTitle, ValidationError } from "./validation";

/**
 * Camada de dados do painel de administração.
 * Toda função aqui é chamada apenas por rotas protegidas por requireAdmin().
 */

// ── Auditoria ────────────────────────────────────────────────────────────────

export interface AuditEntry {
  id: number;
  adminId: string;
  adminName: string | null;
  action: string;
  targetType: "user" | "group";
  targetId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export async function recordAudit(
  adminId: string,
  action: string,
  targetType: "user" | "group",
  targetId: string,
  details?: Record<string, unknown>,
): Promise<void> {
  await pool.query(
    `insert into admin_audit_log (admin_id, action, target_type, target_id, details)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [adminId, action, targetType, targetId, details ? JSON.stringify(details) : null],
  );
}

interface AuditRow {
  id: number;
  admin_id: string;
  admin_name: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown> | null;
  created_at: Date | string;
}

export async function listAudit(limit = 100): Promise<AuditEntry[]> {
  const result = await pool.query<AuditRow>(
    `select a.id, a.admin_id, p.display_name as admin_name, a.action, a.target_type,
            a.target_id, a.details, a.created_at
     from admin_audit_log a
     left join profiles p on p.id = a.admin_id
     order by a.created_at desc
     limit $1`,
    [Math.min(Math.max(limit, 1), 500)],
  );
  return result.rows.map((row) => ({
    id: row.id,
    adminId: row.admin_id,
    adminName: row.admin_name,
    action: row.action,
    targetType: row.target_type as "user" | "group",
    targetId: row.target_id,
    details: row.details,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

// ── Usuários ─────────────────────────────────────────────────────────────────

export interface AdminUserSummary {
  id: string;
  displayName: string;
  email: string | null;
  username: string | null;
  photoUrl: string | null;
  role: "user" | "admin";
  createdAt: string;
  lastActiveAt: string | null;
  level: number | null;
  totalXp: number | null;
  currentStreak: number;
  isPremium: boolean;
  bannedUntil: string | null;
  banReason: string | null;
  deletedAt: string | null;
}

export type UserStatusFilter = "all" | "active" | "banned" | "deleted" | "premium" | "admin";

interface AdminUserRow {
  id: string;
  display_name: string;
  email: string | null;
  username: string | null;
  photo_url: string | null;
  role: string;
  created_at: Date | string;
  last_active_at: Date | string | null;
  level: number | null;
  total_xp: number | null;
  current_streak: number | null;
  banned_until: Date | string | null;
  ban_reason: string | null;
  deleted_at: Date | string | null;
  active_subscription: string | null;
}

function mapAdminUser(row: AdminUserRow): AdminUserSummary {
  return {
    id: row.id,
    displayName: row.display_name,
    email: row.email,
    username: row.username,
    photoUrl: row.photo_url,
    role: (row.role as "user" | "admin") ?? "user",
    createdAt: new Date(row.created_at).toISOString(),
    lastActiveAt: row.last_active_at ? new Date(row.last_active_at).toISOString() : null,
    level: row.level,
    totalXp: row.total_xp,
    currentStreak: row.current_streak ?? 0,
    isPremium: row.active_subscription !== null,
    bannedUntil: row.banned_until ? new Date(row.banned_until).toISOString() : null,
    banReason: row.ban_reason,
    deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
  };
}

const ADMIN_USER_SELECT = `
  select p.id, p.display_name, p.email, p.username, p.photo_url, p.role,
         p.created_at, p.last_active_at, p.current_streak,
         p.banned_until, p.ban_reason, p.deleted_at,
         xp.level, xp.total_xp,
         s.profile_id as active_subscription
  from profiles p
  left join user_xp xp on xp.profile_id = p.id
  left join subscriptions s
    on s.profile_id = p.id
   and s.status = any($$ACCESS_STATUSES$$)
   and s.access_until > now()
`;

export interface ListUsersParams {
  search?: string;
  status?: UserStatusFilter;
  page?: number;
  pageSize?: number;
}

export async function listAdminUsers(params: ListUsersParams): Promise<{
  users: AdminUserSummary[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 25)));
  const status = params.status ?? "all";
  const search = params.search?.trim() ?? "";

  const conditions: string[] = [];
  const values: unknown[] = [];

  if (search) {
    values.push(`%${search.toLowerCase()}%`);
    conditions.push(
      `(lower(p.display_name) like $${values.length} or lower(coalesce(p.email, '')) like $${values.length} or lower(coalesce(p.username, '')) like $${values.length})`,
    );
  }

  switch (status) {
    case "banned":
      conditions.push("p.banned_until is not null and p.banned_until > now()");
      break;
    case "deleted":
      conditions.push("p.deleted_at is not null");
      break;
    case "active":
      conditions.push("p.deleted_at is null and (p.banned_until is null or p.banned_until <= now())");
      break;
    case "premium":
      conditions.push("s.profile_id is not null");
      break;
    case "admin":
      conditions.push("p.role = 'admin'");
      break;
    default:
      break;
  }

  // Status "all" não mostra excluídos por padrão — exclusão é soft e reversível.
  if (status !== "deleted") {
    conditions.push("p.deleted_at is null");
  }

  const whereSql = conditions.length ? `where ${conditions.join(" and ")}` : "";
  const sql = ADMIN_USER_SELECT.replace("$$ACCESS_STATUSES$$", "array['active','late','canceled']");

  const countResult = await pool.query<{ count: string }>(
    `select count(*)::text as count from (${sql} ${whereSql}) t`,
    values,
  );
  const total = Number(countResult.rows[0]?.count ?? 0);

  values.push(pageSize);
  values.push((page - 1) * pageSize);
  const result = await pool.query<AdminUserRow>(
    `${sql} ${whereSql}
     order by p.created_at desc
     limit $${values.length - 1} offset $${values.length}`,
    values,
  );

  return { users: result.rows.map(mapAdminUser), total, page, pageSize };
}

export async function getAdminUserDetail(profileId: string): Promise<AdminUserDetail> {
  parseProfileId(profileId);
  const sql = ADMIN_USER_SELECT.replace(
    "$$ACCESS_STATUSES$$",
    "array['active','late','canceled']",
  );
  const result = await pool.query<AdminUserRow>(`${sql} where p.id = $1`, [profileId]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Usuário não encontrado.");

  const [focus, sessions, checkins, tasks, habits, goals, purchases, xpBySource] = await Promise.all([
    pool.query<{ total: string | null; last7: string | null }>(
      `select sum(duration_minutes)::text as total,
              sum(case when started_at > now() - interval '7 days' then duration_minutes else 0 end)::text as last7
       from focus_sessions where profile_id = $1`,
      [profileId],
    ),
    pool.query<{ count: string }>(
      `select count(*)::text as count from focus_sessions where profile_id = $1`,
      [profileId],
    ),
    pool.query<{ count: string }>(
      `select count(*)::text as count from daily_checkins where profile_id = $1`,
      [profileId],
    ),
    pool.query<{ count: string }>(
      `select count(*)::text as count from tasks where profile_id = $1 and completed_at is not null`,
      [profileId],
    ),
    pool.query<{ count: string }>(
      `select count(*)::text as count from habit_completions where profile_id = $1`,
      [profileId],
    ),
    pool.query<{ count: string }>(
      `select count(*)::text as count from goal_logs where profile_id = $1`,
      [profileId],
    ),
    pool.query<{ count: string; spent: string | null }>(
      `select count(*)::text as count, coalesce(sum(abs(coins_amount)), 0)::text as spent
       from xp_ledger where profile_id = $1 and coins_amount < 0`,
      [profileId],
    ),
    pool.query<{ source: string; total: string }>(
      `select source, sum(xp_amount)::text as total from xp_ledger where profile_id = $1 group by source order by sum(xp_amount) desc`,
      [profileId],
    ),
  ]);

  const groups = await pool.query<{ id: number; name: string; role: string; is_banned: boolean }>(
    `select g.id, g.name, gm.role, gm.is_banned
     from group_members gm join groups g on g.id = gm.group_id
     where gm.profile_id = $1
     order by g.name`,
    [profileId],
  );

  return {
    ...mapAdminUser(row),
    focusMinutesTotal: Number(focus.rows[0]?.total ?? 0),
    focusMinutesLast7Days: Number(focus.rows[0]?.last7 ?? 0),
    focusSessions: Number(sessions.rows[0]?.count ?? 0),
    checkins: Number(checkins.rows[0]?.count ?? 0),
    completedTasks: Number(tasks.rows[0]?.count ?? 0),
    habitCompletions: Number(habits.rows[0]?.count ?? 0),
    completedGoals: Number(goals.rows[0]?.count ?? 0),
    storePurchases: Number(purchases.rows[0]?.count ?? 0),
    coinsSpent: Number(purchases.rows[0]?.spent ?? 0),
    xpBySource: xpBySource.rows.map((r) => ({ source: r.source, total: Number(r.total) })),
    groups: groups.rows.map((g) => ({ id: g.id, name: g.name, role: g.role, isBanned: g.is_banned })),
  };
}

export interface AdminUserDetail extends AdminUserSummary {
  focusMinutesTotal: number;
  focusMinutesLast7Days: number;
  focusSessions: number;
  checkins: number;
  completedTasks: number;
  habitCompletions: number;
  completedGoals: number;
  storePurchases: number;
  coinsSpent: number;
  xpBySource: Array<{ source: string; total: number }>;
  groups: Array<{ id: number; name: string; role: string; isBanned: boolean }>;
}

export async function adminRenameUser(
  adminId: string,
  profileId: string,
  newName: string,
): Promise<void> {
  parseProfileId(profileId);
  const name = parseTitle(newName, "Nome");
  const current = await pool.query<{ display_name: string }>(
    `select display_name from profiles where id = $1`,
    [profileId],
  );
  if (!current.rows[0]) throw new NotFoundError("Usuário não encontrado.");
  await pool.query(`update profiles set display_name = $2 where id = $1`, [profileId, name]);
  await recordAudit(adminId, "user.rename", "user", profileId, {
    from: current.rows[0].display_name,
    to: name,
  });
}

export async function adminSoftDeleteUser(adminId: string, profileId: string): Promise<void> {
  parseProfileId(profileId);
  if (adminId === profileId) {
    throw new ForbiddenError("Você não pode excluir a sua própria conta.");
  }
  const target = await pool.query<{ display_name: string; deleted_at: Date | string | null }>(
    `select display_name, deleted_at from profiles where id = $1`,
    [profileId],
  );
  if (!target.rows[0]) throw new NotFoundError("Usuário não encontrado.");
  if (target.rows[0].deleted_at) throw new ConflictError("Usuário já está excluído.");
  await pool.query(
    `update profiles set deleted_at = now(), deleted_by = $2 where id = $1`,
    [profileId, adminId],
  );
  await recordAudit(adminId, "user.delete", "user", profileId, { name: target.rows[0].display_name });
}

export async function adminRestoreUser(adminId: string, profileId: string): Promise<void> {
  parseProfileId(profileId);
  const result = await pool.query(
    `update profiles set deleted_at = null, deleted_by = null where id = $1 and deleted_at is not null`,
    [profileId],
  );
  if (result.rowCount === 0) throw new NotFoundError("Usuário não está excluído.");
  await recordAudit(adminId, "user.restore", "user", profileId);
}

export async function adminBanUser(
  adminId: string,
  profileId: string,
  days: number,
  reason: string,
): Promise<AdminUserSummary> {
  parseProfileId(profileId);
  if (adminId === profileId) {
    throw new ForbiddenError("Você não pode banir a si mesmo.");
  }
  const parsedDays = Math.floor(days);
  if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 365) {
    throw new ValidationError("O banimento deve ser entre 1 e 365 dias.");
  }
  const banReason = parseTitle(reason, "Motivo");
  const target = await pool.query<{ role: string; deleted_at: Date | string | null }>(
    `select role, deleted_at from profiles where id = $1`,
    [profileId],
  );
  if (!target.rows[0]) throw new NotFoundError("Usuário não encontrado.");
  if (target.rows[0].deleted_at) throw new ConflictError("Usuário está excluído.");
  if (target.rows[0].role === "admin") {
    throw new ForbiddenError("Não é possível banir outro administrador. Remova o papel de admin primeiro.");
  }
  const result = await pool.query<AdminUserRow>(
    `update profiles set banned_until = now() + ($3 || ' days')::interval, ban_reason = $4, banned_by = $2
     where id = $1
     returning id, display_name, email, username, photo_url, role, created_at, last_active_at,
               current_streak, banned_until, ban_reason, deleted_at`,
    [profileId, adminId, String(parsedDays), banReason],
  );
  await recordAudit(adminId, "user.ban", "user", profileId, { days: parsedDays, reason: banReason });
  const row = result.rows[0];
  return mapAdminUser({
    ...row,
    level: null,
    total_xp: null,
    active_subscription: null,
  } as AdminUserRow);
}

export async function adminUnbanUser(adminId: string, profileId: string): Promise<void> {
  parseProfileId(profileId);
  const result = await pool.query(
    `update profiles set banned_until = null, ban_reason = null, banned_by = null
     where id = $1 and banned_until is not null`,
    [profileId],
  );
  if (result.rowCount === 0) throw new NotFoundError("Usuário não está banido.");
  await recordAudit(adminId, "user.unban", "user", profileId);
}

async function countAdmins(): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `select count(*)::text as count from profiles where role = 'admin' and deleted_at is null`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

export async function adminSetUserRole(
  adminId: string,
  profileId: string,
  role: "user" | "admin",
): Promise<void> {
  parseProfileId(profileId);
  if (adminId === profileId) {
    throw new ForbiddenError("Você não pode alterar o seu próprio papel.");
  }
  const target = await pool.query<{ role: string; deleted_at: Date | string | null }>(
    `select role, deleted_at from profiles where id = $1`,
    [profileId],
  );
  if (!target.rows[0]) throw new NotFoundError("Usuário não encontrado.");
  if (target.rows[0].deleted_at) throw new ConflictError("Usuário está excluído.");
  if (target.rows[0].role === role) {
    throw new ConflictError(`Usuário já é ${role === "admin" ? "admin" : "usuário comum"}.`);
  }
  if (role === "user") {
    const admins = await countAdmins();
    if (admins <= 1) {
      throw new ForbiddenError("Este é o último administrador. Promova outro admin antes de remover este.");
    }
  }
  await pool.query(`update profiles set role = $2 where id = $1`, [profileId, role]);
  await recordAudit(adminId, role === "admin" ? "user.promote" : "user.demote", "user", profileId);
}

export async function listAdminTeam(): Promise<Array<AdminUserSummary & { isAdmin: true }>> {
  const sql = ADMIN_USER_SELECT.replace("$$ACCESS_STATUSES$$", "array['active','late','canceled']");
  const result = await pool.query<AdminUserRow>(
    `${sql} where p.role = 'admin' and p.deleted_at is null order by p.created_at asc`,
  );
  return result.rows.map((row) => ({ ...mapAdminUser(row), isAdmin: true as const }));
}

/**
 * Cria um usuário real: conta Firebase (Identity Toolkit signUp) + perfil no
 * banco. A senha nunca é armazenada — passa uma única vez para o Firebase.
 */
export async function adminCreateUser(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{ id: string; email: string; displayName: string }> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ValidationError("E-mail inválido.");
  }
  if (input.password.length < 6) {
    throw new ValidationError("A senha deve ter pelo menos 6 caracteres.");
  }
  const displayName = parseTitle(input.displayName, "Nome");

  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) throw new Error("NEXT_PUBLIC_FIREBASE_API_KEY não configurada.");

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: input.password, displayName }),
      cache: "no-store",
    },
  );
  const body = (await response.json()) as { localId?: string; error?: { message?: string } };
  if (!response.ok || !body.localId) {
    const code = body.error?.message ?? "";
    if (code.includes("EMAIL_EXISTS")) {
      throw new ConflictError("Já existe uma conta com este e-mail.");
    }
    throw new ValidationError("Não foi possível criar a conta no Firebase.");
  }

  // Mesma derivação de id usada por requireAuth (parseProfileId(uid)).
  const profileId = parseProfileId(body.localId);
  await pool.query(
    `insert into profiles (id, display_name, email) values ($1, $2, $3)
     on conflict (id) do update set display_name = excluded.display_name, email = excluded.email`,
    [profileId, displayName, email],
  );
  return { id: profileId, email, displayName };
}

// ── Grupos ───────────────────────────────────────────────────────────────────

export interface AdminGroupSummary {
  id: number;
  name: string;
  description: string | null;
  isPublic: boolean;
  createdAt: string;
  memberCount: number;
  ownerName: string | null;
  members: Array<{ id: string; displayName: string; role: string; isBanned: boolean }>;
}

interface AdminGroupRow {
  id: number;
  name: string;
  description: string | null;
  is_public: boolean | null;
  created_at: Date | string;
  owner_name: string | null;
}

export async function listAdminGroups(): Promise<AdminGroupSummary[]> {
  const groupRows = await pool.query<AdminGroupRow>(
    `select g.id, g.name, g.description, g.is_public, g.created_at,
            owner.display_name as owner_name
     from groups g
     left join group_members om on om.group_id = g.id and om.role = 'OWNER'
     left join profiles owner on owner.id = om.profile_id
     order by g.created_at desc`,
  );
  if (groupRows.rows.length === 0) return [];
  const memberRows = await pool.query<{
    group_id: number;
    id: string;
    display_name: string;
    role: string;
    is_banned: boolean;
  }>(
    `select gm.group_id, p.id, p.display_name, gm.role, gm.is_banned
     from group_members gm join profiles p on p.id = gm.profile_id
     where gm.group_id = any($1::bigint[])
     order by p.display_name`,
    [groupRows.rows.map((g) => g.id)],
  );
  const byGroup = new Map<number, AdminGroupSummary["members"]>();
  for (const m of memberRows.rows) {
    const groupId = Number(m.group_id);
    const list = byGroup.get(groupId) ?? [];
    list.push({ id: m.id, displayName: m.display_name, role: m.role, isBanned: m.is_banned });
    byGroup.set(groupId, list);
  }
  return groupRows.rows.map((g) => ({
    id: Number(g.id),
    name: g.name,
    description: g.description,
    isPublic: g.is_public ?? false,
    createdAt: new Date(g.created_at).toISOString(),
    memberCount: byGroup.get(Number(g.id))?.length ?? 0,
    ownerName: g.owner_name,
    members: byGroup.get(Number(g.id)) ?? [],
  }));
}

export async function adminCreateGroup(
  adminId: string,
  name: string,
  description: string | null,
  isPublic: boolean,
): Promise<AdminGroupSummary> {
  const groupName = parseTitle(name, "Nome do grupo");
  const client = await pool.connect();
  try {
    await client.query("begin");
    const inserted = await client.query<{ id: number; created_at: Date | string }>(
      `insert into groups (name, description, is_public, created_by) values ($1, $2, $3, $4) returning id, created_at`,
      [groupName, description, isPublic, adminId],
    );
    const groupId = inserted.rows[0].id;
    await client.query(
      `insert into group_members (group_id, profile_id, role) values ($1, $2, 'OWNER')`,
      [groupId, adminId],
    );
    await client.query("commit");
    await recordAudit(adminId, "group.create", "group", String(groupId), { name: groupName });
    return {
      id: Number(groupId),
      name: groupName,
      description,
      isPublic,
      createdAt: new Date(inserted.rows[0].created_at).toISOString(),
      memberCount: 1,
      ownerName: null,
      members: [],
    };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function getGroupOrThrow(groupId: number): Promise<AdminGroupRow> {
  if (!Number.isInteger(groupId) || groupId < 1) throw new ValidationError("Grupo inválido.");
  const result = await pool.query<AdminGroupRow>(
    `select id, name, description, is_public, created_at, null::text as owner_name
     from groups where id = $1`,
    [groupId],
  );
  if (!result.rows[0]) throw new NotFoundError("Grupo não encontrado.");
  return result.rows[0];
}

export async function adminRenameGroup(
  adminId: string,
  groupId: number,
  newName: string,
): Promise<void> {
  const group = await getGroupOrThrow(groupId);
  const name = parseTitle(newName, "Nome do grupo");
  await pool.query(`update groups set name = $2 where id = $1`, [groupId, name]);
  await recordAudit(adminId, "group.rename", "group", String(groupId), {
    from: group.name,
    to: name,
  });
}

export async function adminDeleteGroup(adminId: string, groupId: number): Promise<void> {
  const group = await getGroupOrThrow(groupId);
  await pool.query(`delete from groups where id = $1`, [groupId]);
  await recordAudit(adminId, "group.delete", "group", String(groupId), { name: group.name });
}

export async function adminAddGroupMember(
  adminId: string,
  groupId: number,
  profileId: string,
): Promise<void> {
  await getGroupOrThrow(groupId);
  parseProfileId(profileId);
  const profile = await pool.query<{ display_name: string }>(
    `select display_name from profiles where id = $1 and deleted_at is null`,
    [profileId],
  );
  if (!profile.rows[0]) throw new NotFoundError("Usuário não encontrado.");
  const existing = await pool.query(
    `select profile_id from group_members where group_id = $1 and profile_id = $2`,
    [groupId, profileId],
  );
  if (existing.rows[0]) throw new ConflictError("Usuário já é membro do grupo.");
  await pool.query(
    `insert into group_members (group_id, profile_id, role) values ($1, $2, 'MEMBER')`,
    [groupId, profileId],
  );
  await recordAudit(adminId, "group.add_member", "group", String(groupId), {
    memberId: profileId,
    memberName: profile.rows[0].display_name,
  });
}

export async function adminRemoveGroupMember(
  adminId: string,
  groupId: number,
  profileId: string,
): Promise<void> {
  await getGroupOrThrow(groupId);
  parseProfileId(profileId);
  const result = await pool.query(
    `delete from group_members where group_id = $1 and profile_id = $2`,
    [groupId, profileId],
  );
  if (result.rowCount === 0) throw new NotFoundError("Usuário não é membro deste grupo.");
  await recordAudit(adminId, "group.remove_member", "group", String(groupId), { memberId: profileId });
}

// ── Métricas do dashboard ────────────────────────────────────────────────────

export interface AdminStats {
  activeUsersDay: number;
  activeUsersWeek: number;
  activeUsersMonth: number;
  newUsersDay: number;
  newUsersWeek: number;
  newUsersMonth: number;
  totalUsers: number;
  premiumUsers: number;
  bannedUsers: number;
  focusMinutesTotal: number;
  focusMinutesLast7Days: number;
  totalCheckins: number;
  totalHabitsCompleted: number;
  totalGoalsCompleted: number;
  totalTasksCompleted: number;
  avgStreak: number;
  storePurchases: number;
  retention7Days: number | null;
  timeline: Array<{ date: string; focusMinutes: number; activeUsers: number }>;
  topUsers: Array<{ id: string; displayName: string; photoUrl: string | null; focusMinutes: number; xp: number; lastActiveAt: string | null }>;
  featureUsage: Array<{ feature: string; uses: number }>;
  segmentationPremium: Array<{ segment: string; count: number }>;
  segmentationLevel: Array<{ level: string; count: number }>;
}

export async function getAdminStats(days: number): Promise<AdminStats> {
  const timelineDays = Math.min(90, Math.max(7, Math.floor(days) || 30));

  const [counts, focus, engagement, timeline, topUsers, features, premiumCount, levels, retention] =
    await Promise.all([
      pool.query<{
        total: string;
        new_day: string;
        new_week: string;
        new_month: string;
        active_day: string;
        active_week: string;
        active_month: string;
        banned: string;
      }>(
        `select
           count(*) filter (where deleted_at is null)::text as total,
           count(*) filter (where created_at > now() - interval '1 day' and deleted_at is null)::text as new_day,
           count(*) filter (where created_at > now() - interval '7 days' and deleted_at is null)::text as new_week,
           count(*) filter (where created_at > now() - interval '30 days' and deleted_at is null)::text as new_month,
           count(*) filter (where last_active_at > now() - interval '1 day' and deleted_at is null)::text as active_day,
           count(*) filter (where last_active_at > now() - interval '7 days' and deleted_at is null)::text as active_week,
           count(*) filter (where last_active_at > now() - interval '30 days' and deleted_at is null)::text as active_month,
           count(*) filter (where banned_until is not null and banned_until > now() and deleted_at is null)::text as banned
         from profiles`,
      ),
      pool.query<{ total: string; last7: string }>(
        `select coalesce(sum(duration_minutes), 0)::text as total,
                coalesce(sum(case when started_at > now() - interval '7 days' then duration_minutes else 0 end), 0)::text as last7
         from focus_sessions`,
      ),
      pool.query<{
        checkins: string;
        habits: string;
        goals: string;
        tasks: string;
        streak_sum: string;
        streak_count: string;
        purchases: string;
      }>(
        `select
           (select count(*)::text from daily_checkins) as checkins,
           (select count(*)::text from habit_completions) as habits,
           (select count(*)::text from goal_logs) as goals,
           (select count(*)::text from tasks where completed_at is not null) as tasks,
           (select coalesce(sum(current_streak), 0)::text from profiles where deleted_at is null) as streak_sum,
           (select count(*)::text from profiles where deleted_at is null) as streak_count,
           (select count(*)::text from xp_ledger where coins_amount < 0) as purchases`,
      ),
      pool.query<{ day: string; focus_minutes: string; active_users: string }>(
        `with days as (
           select generate_series(current_date - ($1::int - 1), current_date, interval '1 day')::date as day
         )
         select d.day::text as day,
                coalesce(f.minutes, 0)::text as focus_minutes,
                coalesce(a.users, 0)::text as active_users
         from days d
         left join (
           select focus_date as day, sum(duration_minutes) as minutes
           from focus_sessions
           where focus_date >= current_date - ($1::int - 1)
           group by focus_date
         ) f on f.day = d.day
         left join (
           select last_active_at::date as day, count(*) as users
           from profiles
           where last_active_at >= current_date - ($1::int - 1) and deleted_at is null
           group by last_active_at::date
         ) a on a.day = d.day
         order by d.day`,
        [timelineDays],
      ),
      pool.query<{
        id: string;
        display_name: string;
        photo_url: string | null;
        focus_minutes: string;
        xp: string;
        last_active_at: Date | string | null;
      }>(
        `select p.id, p.display_name, p.photo_url, p.last_active_at,
                coalesce(f.minutes, 0)::text as focus_minutes,
                coalesce(xp.total_xp, 0)::text as xp
         from profiles p
         left join (
           select profile_id, sum(duration_minutes) as minutes
           from focus_sessions where started_at > now() - interval '30 days'
           group by profile_id
         ) f on f.profile_id = p.id
         left join user_xp xp on xp.profile_id = p.id
         where p.deleted_at is null
         order by coalesce(xp.total_xp, 0) desc, coalesce(f.minutes, 0) desc
         limit 10`,
      ),
      pool.query<{ feature: string; uses: string }>(
        `select 'Sessões de foco' as feature, count(*)::text as uses from focus_sessions
         union all
         select 'Check-ins', count(*)::text from daily_checkins
         union all
         select 'Hábitos concluídos', count(*)::text from habit_completions
         union all
         select 'Tarefas concluídas', count(*)::text from tasks where completed_at is not null
         union all
         select 'Registros de metas', count(*)::text from goal_logs
         union all
         select 'Mensagens em grupos', count(*)::text from group_messages
         union all
         select 'Mensagens diretas', count(*)::text from direct_messages
         union all
         select 'Compras na loja', count(*)::text from xp_ledger where coins_amount < 0`,
      ),
      pool.query<{ premium: string }>(
        `select count(distinct s.profile_id)::text as premium
         from subscriptions s
         join profiles p on p.id = s.profile_id and p.deleted_at is null
         where s.status = any($1) and s.access_until > now()`,
        [["active", "late", "canceled"]],
      ),
      pool.query<{ level: string; count: string }>(
        `select case
             when xp.level is null then 'Sem XP'
             when xp.level <= 5 then '1-5'
             when xp.level <= 10 then '6-10'
             when xp.level <= 20 then '11-20'
             else '20+'
           end as level,
           count(*)::text as count
         from profiles p left join user_xp xp on xp.profile_id = p.id
         where p.deleted_at is null
         group by 1 order by 1`,
      ),
      pool.query<{ eligible: string; retained: string }>(
        `select
           count(*) filter (where created_at <= now() - interval '7 days' and deleted_at is null)::text as eligible,
           count(*) filter (where created_at <= now() - interval '7 days' and last_active_at > now() - interval '7 days' and deleted_at is null)::text as retained
         from profiles`,
      ),
    ]);

  const c = counts.rows[0];
  const e = engagement.rows[0];
  const eligible = Number(retention.rows[0]?.eligible ?? 0);
  const retained = Number(retention.rows[0]?.retained ?? 0);
  const streakCount = Number(e.streak_count ?? 0);

  return {
    activeUsersDay: Number(c.active_day),
    activeUsersWeek: Number(c.active_week),
    activeUsersMonth: Number(c.active_month),
    newUsersDay: Number(c.new_day),
    newUsersWeek: Number(c.new_week),
    newUsersMonth: Number(c.new_month),
    totalUsers: Number(c.total),
    premiumUsers: Number(premiumCount.rows[0]?.premium ?? 0),
    bannedUsers: Number(c.banned),
    focusMinutesTotal: Number(focus.rows[0]?.total ?? 0),
    focusMinutesLast7Days: Number(focus.rows[0]?.last7 ?? 0),
    totalCheckins: Number(e.checkins),
    totalHabitsCompleted: Number(e.habits),
    totalGoalsCompleted: Number(e.goals),
    totalTasksCompleted: Number(e.tasks),
    avgStreak: streakCount > 0 ? Number(e.streak_sum) / streakCount : 0,
    storePurchases: Number(e.purchases),
    retention7Days: eligible > 0 ? (retained / eligible) * 100 : null,
    timeline: timeline.rows.map((r) => ({
      date: r.day,
      focusMinutes: Number(r.focus_minutes),
      activeUsers: Number(r.active_users),
    })),
    topUsers: topUsers.rows.map((r) => ({
      id: r.id,
      displayName: r.display_name,
      photoUrl: r.photo_url,
      focusMinutes: Number(r.focus_minutes),
      xp: Number(r.xp),
      lastActiveAt: r.last_active_at ? new Date(r.last_active_at).toISOString() : null,
    })),
    featureUsage: features.rows
      .map((r) => ({ feature: r.feature, uses: Number(r.uses) }))
      .sort((a, b) => b.uses - a.uses),
    segmentationPremium: [
      { segment: "Premium", count: Number(premiumCount.rows[0]?.premium ?? 0) },
      {
        segment: "Grátis",
        count: Math.max(0, Number(c.total) - Number(premiumCount.rows[0]?.premium ?? 0)),
      },
    ],
    segmentationLevel: levels.rows.map((r) => ({ level: r.level, count: Number(r.count) })),
  };
}
