import pool from "../db";
import type { User } from "@/types";
import { ForbiddenError, NotFoundError } from "../errors";
import { parseBio, parseProfileId, parseTitle, parseUsername, ValidationError } from "./validation";
import { getPremiumStreak, isPremiumUser } from "./subscriptions";
import { MAX_FEATURED_ACHIEVEMENTS } from "@/lib/profile-highlights";

interface ProfileRow {
  id: string;
  display_name: string;
  email: string | null;
  username: string | null;
  photo_url: string | null;
  created_at: Date | string;
  last_active_at: Date | string | null;
  current_streak: number | null;
  longest_streak: number | null;
  role: string | null;
  equipped_decoration_id: string | null;
  equipped_shield_design_id: string | null;
  has_custom_banner: boolean | null;
  banner_image_url: string | null;
  featured_achievements: string[] | null;
  times_top_1_global: number | null;
  max_rank_tier: number | null;
  seen_rank_tier: number | null;
  bio: string | null;
  premium_since: string | null;
  seen_premium_since_tier: number | null;
}

const PROFILE_COLUMNS = `id, display_name, email, username, photo_url, created_at, last_active_at, current_streak, longest_streak, role, equipped_decoration_id, equipped_shield_design_id, has_custom_banner, banner_image_url, featured_achievements, times_top_1_global, max_rank_tier, seen_rank_tier, bio, premium_since, seen_premium_since_tier`;

function mapToUser(row: ProfileRow): User {
  return {
    id: row.id,
    displayName: row.display_name,
    email: row.email ?? "",
    username: row.username ?? undefined,
    photoUrl: row.photo_url ?? undefined,
    createdAt: new Date(row.created_at).toISOString(),
    lastActiveAt: row.last_active_at ? new Date(row.last_active_at).toISOString() : undefined,
    currentStreak: row.current_streak ?? 0,
    longestStreak: row.longest_streak ?? 0,
    role: (row.role as "user" | "admin" | "owner" | undefined) ?? "user",
    equippedDecorationId: row.equipped_decoration_id ?? undefined,
    equippedShieldDesignId: row.equipped_shield_design_id ?? undefined,
    hasCustomBanner: row.has_custom_banner ?? false,
    bannerImageUrl: row.banner_image_url ?? undefined,
    featuredAchievementIds: row.featured_achievements ?? undefined,
    timesTop1Global: Number(row.times_top_1_global ?? 0),
    maxRankTier: row.max_rank_tier ?? 1,
    seenRankTier: row.seen_rank_tier ?? 1,
    bio: row.bio ?? undefined,
    premium_since: row.premium_since ?? undefined,
    seenPremiumSinceTier: row.seen_premium_since_tier ?? 0,
  };
}

export async function updateFeaturedAchievements(profileId: string, achievementIds: string[]): Promise<User> {
  parseProfileId(profileId);
  const ids = [...new Set(achievementIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length > MAX_FEATURED_ACHIEVEMENTS) {
    throw new ValidationError(`Você pode destacar no máximo ${MAX_FEATURED_ACHIEVEMENTS} conquistas.`);
  }
  const client = await pool.connect();
  try {
    await client.query("begin");
    const unlocked = await client.query<{ achievement_id: string }>(
      `select achievement_id from user_achievement_progress
       where profile_id = $1 and unlocked_tier > 0 and achievement_id = any($2::text[])`,
      [profileId, ids],
    );
    const unlockedIds = new Set(unlocked.rows.map((row) => row.achievement_id));
    if (unlockedIds.size !== ids.length) {
      throw new ValidationError("Só é possível destacar conquistas desbloqueadas.");
    }
    await client.query(
      `update profiles set featured_achievements = $2::text[] where id = $1`,
      [profileId, ids],
    );
    await client.query(
      `update user_achievement_progress
       set is_featured = false, featured_order = null
       where profile_id = $1`,
      [profileId],
    );
    for (const [index, id] of ids.entries()) {
      await client.query(
        `update user_achievement_progress
         set is_featured = true, featured_order = $3
         where profile_id = $1 and achievement_id = $2`,
        [profileId, id, index + 1],
      );
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  return getProfile(profileId);
}

/**
 * Atualiza seen_rank_tier apenas para cima (never decreases).
 * Retorna o perfil atualizado.
 */
export async function updateSeenRankTier(profileId: string, seenRankTier: number): Promise<User> {
  parseProfileId(profileId);
  const tier = Math.max(1, Math.min(4, Math.floor(seenRankTier)));
  const result = await pool.query<ProfileRow>(
    `update profiles set seen_rank_tier = greatest(seen_rank_tier, $2) where id = $1
     returning ${PROFILE_COLUMNS}`,
    [profileId, tier],
  );
  if (!result.rows[0]) throw new NotFoundError("Perfil não encontrado.");
  return mapToUser(result.rows[0]);
}

function slugifyName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 16);
  return slug || "energia";
}

async function assignUsernameIfMissing(profileId: string, displayName: string): Promise<void> {
  const existing = await pool.query<{ username: string | null }>(
    `select username from profiles where id = $1`,
    [profileId],
  );
  if (existing.rows[0]?.username) return;

  const base = slugifyName(displayName || "");
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      const updated = await pool.query(
        `update profiles set username = $2 where id = $1 and username is null`,
        [profileId, candidate],
      );
      if ((updated.rowCount ?? 0) > 0) return;
      return;
    } catch {
      // unique violation — try another suffix
    }
  }
}

export async function ensureProfile(
  profileId: string,
  displayName?: string,
  email?: string,
  photoUrl?: string,
): Promise<void> {
  parseProfileId(profileId);
  const name = displayName?.trim() ?? "";
  await pool.query(
    `insert into profiles (id, display_name, email, photo_url, last_active_at)
     values ($1, $2, $3, $4, now())
     on conflict (id) do update set
       display_name = coalesce(nullif(excluded.display_name, ''), profiles.display_name),
       email = coalesce(excluded.email, profiles.email),
       photo_url = coalesce(excluded.photo_url, profiles.photo_url),
       last_active_at = now()`,
    [profileId, name, email ?? null, photoUrl ?? null],
  );
  await assignUsernameIfMissing(profileId, name);
}

export async function getProfile(profileId: string): Promise<User> {
  parseProfileId(profileId);
  const [result, isPremium] = await Promise.all([
    pool.query<ProfileRow>(
      `select ${PROFILE_COLUMNS} from profiles where id = $1`,
      [profileId],
    ),
    isPremiumUser(profileId).catch(() => false),
  ]);
  if (!result.rows[0]) {
    throw new NotFoundError("Perfil não encontrado.");
  }
  return { ...mapToUser(result.rows[0]), isPremium };
}

export async function upsertAndGetProfile(
  profileId: string,
  displayName?: string,
  email?: string,
  photoUrl?: string,
): Promise<User> {
  await ensureProfile(profileId, displayName, email, photoUrl);
  return getProfile(profileId);
}

export async function updateDisplayName(profileId: string, displayName: string): Promise<User> {
  parseProfileId(profileId);
  const name = parseTitle(displayName, "Nome");
  const result = await pool.query<ProfileRow>(
    `update profiles set display_name = $2 where id = $1
     returning ${PROFILE_COLUMNS}`,
    [profileId, name],
  );
  if (!result.rows[0]) throw new NotFoundError("Perfil não encontrado.");
  return mapToUser(result.rows[0]);
}

export async function updatePhotoUrl(profileId: string, photoUrl: string): Promise<User> {
  parseProfileId(profileId);
  if (!photoUrl) throw new ValidationError("URL da foto inválida.");
  if (photoUrl.startsWith("data:image/")) {
    if (photoUrl.length > 9_400_000) throw new ValidationError("Imagem muito grande (máx. ~7 MB).");
  } else if (photoUrl.length > 2000) {
    throw new ValidationError("URL da foto inválida.");
  }
  const result = await pool.query<ProfileRow>(
    `update profiles set photo_url = $2 where id = $1
     returning ${PROFILE_COLUMNS}`,
    [profileId, photoUrl],
  );
  if (!result.rows[0]) throw new NotFoundError("Perfil não encontrado.");
  return mapToUser(result.rows[0]);
}

export interface ProfileUpdateFields {
  displayName?: string;
  username?: string;
  bio?: string;
}

/**
 * Atualiza somente os campos informados do perfil em uma única instrução SQL
 * (atômica: ou todos são salvos, ou nenhum é). Campos não enviados não são
 * tocados. Bio continua exclusiva de usuários Premium.
 */
export async function updateProfileFields(profileId: string, fields: ProfileUpdateFields): Promise<User> {
  parseProfileId(profileId);
  const nextDisplayName = fields.displayName !== undefined ? parseTitle(fields.displayName, "Nome") : undefined;
  const nextUsername = fields.username !== undefined ? parseUsername(fields.username) : undefined;
  const nextBio = fields.bio !== undefined ? parseBio(fields.bio) : undefined;

  const exists = await pool.query<{ id: string }>(
    `select id from profiles where id = $1`,
    [profileId],
  );
  if (!exists.rows[0]) throw new NotFoundError("Perfil não encontrado.");

  const premium = await isPremiumUser(profileId).catch(() => false);
  if (fields.bio !== undefined && !premium) {
    throw new ForbiddenError("Somente usuários Premium podem editar a bio.");
  }

  const sets: string[] = [];
  const params: unknown[] = [profileId];
  if (nextDisplayName !== undefined) {
    params.push(nextDisplayName);
    sets.push(`display_name = $${params.length}`);
  }
  if (nextUsername !== undefined) {
    params.push(nextUsername);
    sets.push(`username = $${params.length}`);
  }
  if (fields.bio !== undefined) {
    params.push(nextBio);
    sets.push(`bio = $${params.length}`);
  }

  if (sets.length === 0) {
    const current = await getProfile(profileId);
    return current;
  }

  try {
    const result = await pool.query<ProfileRow>(
      `update profiles set ${sets.join(", ")} where id = $1
       returning ${PROFILE_COLUMNS}`,
      params,
    );
    if (!result.rows[0]) throw new NotFoundError("Perfil não encontrado.");
    return { ...mapToUser(result.rows[0]), isPremium: premium };
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "23505") throw new ValidationError("Este username já está em uso.");
    throw error;
  }
}

export async function updateUsername(profileId: string, username: string): Promise<User> {
  parseProfileId(profileId);
  const normalized = parseUsername(username);
  try {
    const result = await pool.query<ProfileRow>(
      `update profiles set username = $2 where id = $1
       returning ${PROFILE_COLUMNS}`,
      [profileId, normalized],
    );
    if (!result.rows[0]) throw new NotFoundError("Perfil não encontrado.");
    return mapToUser(result.rows[0]);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "23505") throw new ValidationError("Este username já está em uso.");
    throw error;
  }
}

const lastTouch = new Map<string, number>();
const TOUCH_TTL_MS = 5 * 60 * 1000;

export function touchLastActive(profileId: string): void {
  const now = Date.now();
  const prev = lastTouch.get(profileId) ?? 0;
  if (now - prev < TOUCH_TTL_MS) return;
  lastTouch.set(profileId, now);
  void pool.query(`update profiles set last_active_at = now() where id = $1`, [profileId]).catch(() => undefined);
}

/**
 * Self-heal do papel owner: se OWNER_EMAIL estiver configurado e o e-mail
 * (verificado no Firebase) da sessão corresponder, garante role = 'owner'.
 * Protege a conta do criador contra perda acidental do papel — o e-mail vem
 * da identidade autenticada no servidor, nunca de parâmetro do cliente.
 * O trigger admin_protect_owner_profile impede rebaixamento posterior.
 * Retorna true quando o perfil já está (ou ficou) com papel owner.
 */
export async function ensureOwnerRoleByEmail(email: string | null, emailVerified: boolean): Promise<boolean> {
  const ownerEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail || !email || !emailVerified) return false;
  if (email.trim().toLowerCase() !== ownerEmail) return false;
  try {
    const promoted = await pool.query(
      `update profiles set role = 'owner' where lower(email) = $1 and role <> 'owner' returning id`,
      [ownerEmail],
    );
    if ((promoted.rowCount ?? 0) > 0) return true;
    const already = await pool.query(
      `select 1 from profiles where lower(email) = $1 and role = 'owner'`,
      [ownerEmail],
    );
    return (already.rowCount ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function getUserRole(profileId: string): Promise<"user" | "admin" | "owner"> {
  parseProfileId(profileId);
  const result = await pool.query<{ role: string | null }>(
    `select role from profiles where id = $1`,
    [profileId],
  );
  // A missing row defaults to "user" instead of failing auth, so the profile
  // can be provisioned on the first request (e.g. /api/dashboard, /api/profile)
  // instead of being permanently unreachable.
  return (result.rows[0]?.role as "user" | "admin" | "owner") ?? "user";
}

export interface AccountGate {
  role: "user" | "admin" | "owner";
  deletedAt: Date | string | null;
  bannedUntil: Date | string | null;
  banReason: string | null;
}

/**
 * Lê papel, exclusão e banimento em uma única consulta. Usado por requireAuth
 * para bloquear contas banidas/excluídas no servidor, antes de qualquer rota.
 */
export async function getAccountGate(profileId: string): Promise<AccountGate> {
  parseProfileId(profileId);
  const result = await pool.query<{
    role: string | null;
    deleted_at: Date | string | null;
    banned_until: Date | string | null;
    ban_reason: string | null;
  }>(
    `select role, deleted_at, banned_until, ban_reason from profiles where id = $1`,
    [profileId],
  );
  const row = result.rows[0];
  return {
    role: (row?.role as "user" | "admin" | "owner") ?? "user",
    deletedAt: row?.deleted_at ?? null,
    bannedUntil: row?.banned_until ?? null,
    banReason: row?.ban_reason ?? null,
  };
}

export async function updateBio(profileId: string, bio: string): Promise<User> {
  return updateProfileFields(profileId, { bio });
}
/**
 * Sincroniza profiles.premium_since com o início da sequência Premium atual
 * (started_at mais antigo das assinaturas que concedem acesso agora; fallback
 * created_at do perfil quando não há assinatura — ex.: concessão manual).
 * Idempotente e auto-corrigível: uma ressubscrição após lapse regrava o
 * início da nova sequência. Retorna null quando o usuário não é Premium.
 */
export async function ensurePremiumSince(profileId: string): Promise<string | null> {
  parseProfileId(profileId);
  const streak = await getPremiumStreak(profileId);
  // Sem assinatura ativa = sem sequência Premium: limpa o valor para que uma
  // futura ressubscrição recomece o relógio do zero.
  await pool.query(`update profiles set premium_since = $2 where id = $1`, [profileId, streak.since]);
  return streak.since;
}

/**
 * Atualiza seen_premium_since_tier (celebração do achievement "Membro Premium
 * desde"). Só cresce, nunca diminui. Retorna o perfil atualizado.
 */
export async function updateSeenPremiumSinceTier(profileId: string, seenTier: number): Promise<User> {
  parseProfileId(profileId);
  const tier = Math.max(0, Math.min(3, Math.floor(seenTier)));
  const result = await pool.query<ProfileRow>(
    `update profiles set seen_premium_since_tier = greatest(seen_premium_since_tier, $2) where id = $1
     returning ${PROFILE_COLUMNS}`,
    [profileId, tier],
  );
  if (!result.rows[0]) throw new NotFoundError("Perfil não encontrado.");
  return mapToUser(result.rows[0]);
}
