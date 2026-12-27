import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { badRequest, handleRoute, jsonOk, jsonError } from "@/lib/http";
import pool from "@/lib/db";
import { isPremiumUser } from "@/lib/db/subscriptions";

/**
 * GET /api/focus-rooms/[roomId]/member-profile?profileId=...
 *
 * Public-in-room profile card for the 3D focus room balloon. Only members of
 * the room can read it, and only for participants of that same room. Returns
 * identity fields plus banner; `bio` is included ONLY when the target user is
 * Premium. No email or other private data.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> },
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const roomId = Number((await params).roomId);
    if (!Number.isInteger(roomId) || roomId <= 0) return badRequest("Sala inválida.");

    const targetId = request.nextUrl.searchParams.get("profileId") ?? "";
    if (!targetId || targetId.length > 128) return badRequest("Perfil inválido.");

    // Requester must be a participant of this room.
    const member = await pool.query(
      `select 1 from room_participants where room_id = $1 and profile_id = $2 limit 1`,
      [roomId, profileId],
    );
    if (member.rowCount === 0) return jsonError(403, "Você não é membro desta sala.");

    // Target must be a participant of the same room.
    const target = await pool.query<{
      display_name: string;
      username: string | null;
      photo_url: string | null;
      bio: string | null;
      has_custom_banner: boolean | null;
      banner_image_url: string | null;
    }>(
      `select p.display_name, p.username, p.photo_url, p.bio,
              p.has_custom_banner, p.banner_image_url
         from room_participants rp
         join profiles p on p.id = rp.profile_id
        where rp.room_id = $1 and rp.profile_id = $2
        limit 1`,
      [roomId, targetId],
    );
    const row = target.rows[0];
    if (!row) return jsonError(404, "Participante não encontrado.");

    const premium = await isPremiumUser(targetId);

    return jsonOk({
      profile: {
        displayName: row.display_name,
        username: row.username ?? null,
        photoUrl: row.photo_url ?? null,
        bannerImageUrl: row.has_custom_banner ? (row.banner_image_url ?? null) : null,
        bio: premium ? (row.bio ?? null) : null,
      },
    });
  });
}
