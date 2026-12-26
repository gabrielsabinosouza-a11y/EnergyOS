import pool from "../db";
import type { FriendRequest, FriendSummary, PublicProfile, UserSearchResult } from "@/types";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { parseProfileId, parseTitle, ValidationError } from "./validation";
import { getProfileData } from "./profile-data";
import { tryCreateNotification } from "./notifications";
import { getPremiumProfileIds, isPremiumUser } from "./subscriptions";
import { deleteFriendTaskShares } from "./task-sharing-cleanup";

interface ProfileLiteRow {
  id: string;
  display_name: string;
  username: string | null;
  photo_url: string | null;
  equipped_decoration_id?: string | null;
  last_active_at: Date | string | null;
  current_streak: number | null;
}

function mapLite(row: ProfileLiteRow) {
  return {
    id: row.id,
    displayName: row.display_name,
    username: row.username ?? undefined,
    photoUrl: row.photo_url ?? undefined,
    equippedDecorationId: row.equipped_decoration_id ?? undefined,
    lastActiveAt: row.last_active_at ? new Date(row.last_active_at).toISOString() : undefined,
    currentStreak: row.current_streak ?? 0,
  };
}

export async function searchUsers(profileId: string, query: string): Promise<UserSearchResult[]> {
  parseProfileId(profileId);
  const q = query.trim().replace(/^@+/, "");
  if (q.length > 80) throw new ValidationError("Busca muito longa.");
  if (q.length === 1 && !/^[\p{L}\p{N}_-]$/u.test(q)) {
    throw new ValidationError("Busca inválida.");
  }
  // Escape LIKE metacharacters so user input can't widen the match.
  // Backslash is Postgres' default LIKE escape character.
  const likeQ = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);

  const result = await pool.query<
    ProfileLiteRow & {
      friendship_id: string | number | null;
      requester_id: string | null;
      addressee_id: string | null;
      status: string | null;
    }
  >(
    `select p.id, p.display_name, p.username, p.photo_url, p.equipped_decoration_id, p.last_active_at, p.current_streak,
            f.id as friendship_id, f.requester_id, f.addressee_id, f.status
     from profiles p
     left join friendships f
       on (least(f.requester_id, f.addressee_id) = least(p.id, $1)
       and greatest(f.requester_id, f.addressee_id) = greatest(p.id, $1))
     where p.id <> $1
       and (
         lower(p.display_name) like lower($3)
         or lower(coalesce(p.username, '')) like lower($3)
       )
     order by
       case when lower(coalesce(p.username, '')) = lower($2) then 0
            when lower(coalesce(p.username, '')) like lower($2) || '%' then 1
            when lower(p.display_name) like lower($2) || '%' then 2
            else 3 end,
       p.last_active_at desc nulls last,
       p.display_name asc
     limit 20`,
    [profileId, likeQ, `%${likeQ}%`],
  );

  const premiumIds = await getPremiumProfileIds(result.rows.map((r) => r.id));
  return result.rows.map((row) => {
    let relation: UserSearchResult["relation"] = "none";
    if (row.status === "accepted") relation = "friends";
    else if (row.status === "pending" && row.requester_id === profileId) relation = "pending_outgoing";
    else if (row.status === "pending" && row.addressee_id === profileId) relation = "pending_incoming";
    return {
      id: row.id,
      displayName: row.display_name,
      username: row.username ?? undefined,
      photoUrl: row.photo_url ?? undefined,
      equippedDecorationId: row.equipped_decoration_id ?? undefined,
      isPremium: premiumIds.has(row.id),
      relation,
    };
  });
}

/**
 * Find a user by their exact username (the @ handle)
 * Returns null if not found
 */
export async function getUserByUsername(username: string): Promise<{
  id: string;
  displayName: string;
  username: string;
  photoUrl?: string;
} | null> {
  if (!username || username.length < 2) return null;
  
  const result = await pool.query<{
    id: string;
    display_name: string;
    username: string;
    photo_url: string | null;
  }>(
    `select id, display_name, username, photo_url from profiles where lower(username) = lower($1)`,
    [username],
  );
  
  if (!result.rows[0]) return null;
  
  return {
    id: result.rows[0].id,
    displayName: result.rows[0].display_name,
    username: result.rows[0].username,
    photoUrl: result.rows[0].photo_url ?? undefined,
  };
}

/**
 * Find users by their exact usernames (multiple)
 * Useful for creating groups/chats with users by their @ handles
 */
export async function getUsersByUsernames(usernames: string[]): Promise<
  Array<{
    id: string;
    displayName: string;
    username: string;
    photoUrl?: string;
  }>
> {
  if (usernames.length === 0) return [];
  
  const result = await pool.query<{
    id: string;
    display_name: string;
    username: string;
    photo_url: string | null;
  }>(
    `select id, display_name, username, photo_url from profiles where lower(username) = any($1::text[])`,
    [usernames.map((u) => u.toLowerCase())],
  );
  
  return result.rows.map((row) => ({
    id: row.id,
    displayName: row.display_name,
    username: row.username,
    photoUrl: row.photo_url ?? undefined,
  }));
}

export async function listFriends(profileId: string): Promise<FriendSummary[]> {
  parseProfileId(profileId);
  const result = await pool.query<
    ProfileLiteRow & { friendship_id: string | number; unread: string | number }
  >(
    `select p.id, p.display_name, p.username, p.photo_url, p.equipped_decoration_id, p.last_active_at, p.current_streak,
            f.id as friendship_id,
            (
              select count(*)::int from direct_messages dm
              where dm.sender_id = p.id and dm.recipient_id = $1
                and dm.created_at > coalesce(
                  (select read_at from dm_reads r where r.profile_id = $1 and r.other_id = p.id),
                  'epoch'::timestamptz
                )
            ) as unread
     from friendships f
     join profiles p on p.id = case when f.requester_id = $1 then f.addressee_id else f.requester_id end
     where f.status = 'accepted' and (f.requester_id = $1 or f.addressee_id = $1)
     order by p.last_active_at desc nulls last, p.display_name asc`,
    [profileId],
  );

  const premiumIds = await getPremiumProfileIds(result.rows.map((r) => r.id));
  return result.rows.map((row) => ({
    ...mapLite(row),
    friendshipId: Number(row.friendship_id),
    unreadCount: Number(row.unread),
    isPremium: premiumIds.has(row.id),
  }));
}

export async function listFriendRequests(profileId: string): Promise<FriendRequest[]> {
  parseProfileId(profileId);
  const result = await pool.query<
    ProfileLiteRow & {
      friendship_id: string | number;
      created_at: Date | string;
      requester_id: string;
    }
  >(
    `select f.id as friendship_id, f.created_at, f.requester_id,
            p.id, p.display_name, p.username, p.photo_url, p.equipped_decoration_id, p.last_active_at, p.current_streak
     from friendships f
     join profiles p on p.id = case when f.requester_id = $1 then f.addressee_id else f.requester_id end
     where f.status = 'pending' and (f.requester_id = $1 or f.addressee_id = $1)
     order by f.created_at desc`,
    [profileId],
  );

  const premiumIds = await getPremiumProfileIds(result.rows.map((r) => r.id));
  return result.rows.map((row) => ({
    id: Number(row.friendship_id),
    direction: row.requester_id === profileId ? "outgoing" : "incoming",
    createdAt: new Date(row.created_at).toISOString(),
    user: {
      id: row.id,
      displayName: row.display_name,
      username: row.username ?? undefined,
      photoUrl: row.photo_url ?? undefined,
      equippedDecorationId: row.equipped_decoration_id ?? undefined,
      isPremium: premiumIds.has(row.id),
    },
  }));
}

export async function sendFriendRequest(profileId: string, addresseeId: string): Promise<{ status: "pending" | "accepted" }> {
  parseProfileId(profileId);
  const otherId = parseProfileId(addresseeId);
  if (otherId === profileId) throw new ValidationError("Você não pode adicionar a si mesmo.");

  const other = await pool.query<{ id: string; display_name: string }>(
    `select id, display_name from profiles where id = $1`,
    [otherId],
  );
  if (!other.rows[0]) throw new NotFoundError("Usuário não encontrado.");

  const existing = await pool.query<{
    id: string | number;
    requester_id: string;
    addressee_id: string;
    status: string;
  }>(
    `select id, requester_id, addressee_id, status from friendships
     where least(requester_id, addressee_id) = least($1::text, $2::text)
       and greatest(requester_id, addressee_id) = greatest($1::text, $2::text)`,
    [profileId, otherId],
  );

  const row = existing.rows[0];
  if (row?.status === "accepted") throw new ConflictError("Vocês já são amigos.");
  if (row?.status === "pending" && row.requester_id === profileId) {
    throw new ConflictError("Pedido já enviado.");
  }
  if (row?.status === "pending" && row.addressee_id === profileId) {
    await pool.query(
      `update friendships set status = 'accepted', accepted_at = now() where id = $1`,
      [row.id],
    );
    const accepter = await pool.query<{ display_name: string }>(
      `select display_name from profiles where id = $1`,
      [profileId],
    );
    await tryCreateNotification({
      userId: row.requester_id,
      type: "friend_request",
      title: "Pedido de amizade aceito",
      body: `${accepter.rows[0]?.display_name ?? "Alguém"} aceitou seu pedido de amizade.`,
      data: { url: "/social?panel=friends" },
      idempotencyKey: `friend-accepted:${row.id}`,
    });
    return { status: "accepted" };
  }

  const inserted = await pool.query<{ id: string | number }>(
    `insert into friendships (requester_id, addressee_id, status)
     values ($1, $2, 'pending') returning id`,
    [profileId, otherId],
  );
  const requester = await pool.query<{ display_name: string }>(
    `select display_name from profiles where id = $1`,
    [profileId],
  );
  const friendshipId = inserted.rows[0]?.id;
  if (friendshipId !== undefined) {
    await tryCreateNotification({
      userId: otherId,
      type: "friend_request",
      title: "Novo pedido de amizade",
      body: `${requester.rows[0]?.display_name ?? "Alguém"} quer adicionar você.`,
      data: { url: "/social?panel=friends" },
      idempotencyKey: `friend-request:${friendshipId}`,
    });
  }
  return { status: "pending" };
}

export async function acceptFriendRequest(profileId: string, friendshipId: number): Promise<void> {
  parseProfileId(profileId);
  const result = await pool.query<{ requester_id: string }>(
    `update friendships set status = 'accepted', accepted_at = now()
     where id = $1 and addressee_id = $2 and status = 'pending'
     returning requester_id`,
    [friendshipId, profileId],
  );
  const requester = result.rows[0];
  if (!requester) throw new NotFoundError("Pedido não encontrado.");
  const accepter = await pool.query<{ display_name: string }>(
    `select display_name from profiles where id = $1`,
    [profileId],
  );
  await tryCreateNotification({
    userId: requester.requester_id,
    type: "friend_request",
    title: "Pedido de amizade aceito",
    body: `${accepter.rows[0]?.display_name ?? "Alguém"} aceitou seu pedido de amizade.`,
    data: { url: "/social?panel=friends" },
    idempotencyKey: `friend-accepted:${friendshipId}`,
  });
}

export async function declineOrCancelFriendship(profileId: string, friendshipId: number): Promise<void> {
  parseProfileId(profileId);
  const result = await pool.query<{ requester_id: string; addressee_id: string }>(
    `delete from friendships
     where id = $1 and (requester_id = $2 or addressee_id = $2)
     returning requester_id, addressee_id`,
    [friendshipId, profileId],
  );
  const friendship = result.rows[0];
  if (!friendship) throw new NotFoundError("Relação não encontrada.");
  await deleteFriendTaskShares(friendship.requester_id, friendship.addressee_id);
}

export async function areFriends(profileId: string, otherId: string): Promise<boolean> {
  const result = await pool.query(
    `select 1 from friendships
     where status = 'accepted'
       and least(requester_id, addressee_id) = least($1::text, $2::text)
       and greatest(requester_id, addressee_id) = greatest($1::text, $2::text)`,
    [profileId, otherId],
  );
  return Boolean(result.rows[0]);
}

export async function assertFriends(profileId: string, otherId: string): Promise<void> {
  if (!(await areFriends(profileId, otherId))) {
    throw new ForbiddenError("Vocês precisam ser amigos para isso.");
  }
}

/**
 * Limited public profile for non-friends: identity + social signals only.
 * Stats that reveal engagement depth (XP, rank, lifetime focus, achievements,
 * banner, role, last-active) stay behind the friendship gate.
 */
export async function getBasicPublicProfile(viewerId: string, targetId: string): Promise<PublicProfile> {
  parseProfileId(viewerId);
  const otherId = parseProfileId(targetId);
  if (viewerId === otherId) return getPublicProfile(viewerId, otherId);

  const [row, isPremium] = await Promise.all([
    pool.query<{
      id: string;
      display_name: string;
      username: string | null;
      photo_url: string | null;
      created_at: Date | string;
      current_streak: number | null;
      longest_streak: number | null;
      equipped_decoration_id: string | null;
      bio: string | null;
    }>(
      `select id, display_name, username, photo_url, created_at,
              current_streak, longest_streak, equipped_decoration_id, bio
         from profiles where id = $1`,
      [otherId],
    ),
    isPremiumUser(otherId),
  ]);
  const profile = row.rows[0];
  if (!profile) throw new NotFoundError("Perfil não encontrado.");

  return {
    id: profile.id,
    displayName: profile.display_name,
    username: profile.username ?? undefined,
    photoUrl: profile.photo_url ?? undefined,
    createdAt: new Date(profile.created_at).toISOString(),
    currentStreak: profile.current_streak ?? 0,
    longestStreak: profile.longest_streak ?? 0,
    lifetimeFocusMinutes: 0,
    equippedDecorationId: profile.equipped_decoration_id ?? undefined,
    achievements: [],
    featuredAchievementIds: [],
    featuredAchievements: [],
    isPremium,
    bio: isPremium ? (profile.bio ?? undefined) : undefined,
    isFriend: false,
    isOwner: false,
  };
}

export async function getPublicProfile(viewerId: string, targetId: string): Promise<PublicProfile> {
  parseProfileId(viewerId);
  const otherId = parseProfileId(targetId);
  const isOwner = viewerId === otherId;
  if (!isOwner) await assertFriends(viewerId, otherId);
  return {
    ...(await getProfileData(otherId)),
    isFriend: isOwner ? undefined : true,
    isOwner,
  };
}

export async function getUnreadCounts(profileId: string): Promise<{
  hasUnread: boolean;
  dmUnread: number;
  groupUnread: number;
}> {
  parseProfileId(profileId);
  const [dms, groups] = await Promise.all([
    pool.query<{ count: string | number }>(
      `select count(*)::int as count from direct_messages dm
       where dm.recipient_id = $1
         and dm.created_at > coalesce(
           (select read_at from dm_reads r where r.profile_id = $1 and r.other_id = dm.sender_id),
           'epoch'::timestamptz
         )`,
      [profileId],
    ),
    pool.query<{ count: string | number }>(
      `select count(*)::int as count from group_messages gm
       join group_members m on m.group_id = gm.group_id and m.profile_id = $1
       where gm.sender_id <> $1
         and gm.created_at > coalesce(
           (select read_at from group_reads r where r.profile_id = $1 and r.group_id = gm.group_id),
           'epoch'::timestamptz
         )`,
      [profileId],
    ),
  ]);
  const dmUnread = Number(dms.rows[0]?.count ?? 0);
  const groupUnread = Number(groups.rows[0]?.count ?? 0);
  return { hasUnread: dmUnread + groupUnread > 0, dmUnread, groupUnread };
}

export async function acceptedFriendIds(profileId: string): Promise<string[]> {
  const result = await pool.query<{ id: string }>(
    `select case when requester_id = $1 then addressee_id else requester_id end as id
     from friendships where status = 'accepted' and (requester_id = $1 or addressee_id = $1)`,
    [profileId],
  );
  return result.rows.map((row) => row.id);
}

export function parseOptionalQuery(value: unknown, field: string): string {
  if (typeof value !== "string") throw new ValidationError(`${field} é obrigatório.`);
  return parseTitle(value, field);
}
