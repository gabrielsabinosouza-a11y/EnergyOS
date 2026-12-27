import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { badRequest, handleRoute, jsonOk, jsonError } from "@/lib/http";
import pool from "@/lib/db";

/**
 * GET /api/focus-rooms/[roomId]/member-profile?profileId=...
 *
 * Public-in-room profile card for the 3D focus room balloon. Only members of
 * the room can read it, and only for participants of that same room. Returns
 * identity fields only (name, username, photo) — no bio, banner, email or
 * other private data.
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
    }>(
      `select p.display_name, p.username, p.photo_url
         from room_participants rp
         join profiles p on p.id = rp.profile_id
        where rp.room_id = $1 and rp.profile_id = $2
        limit 1`,
      [roomId, targetId],
    );
    const row = target.rows[0];
    if (!row) return jsonError(404, "Participante não encontrado.");

    return jsonOk({
      profile: {
        displayName: row.display_name,
        username: row.username ?? null,
        photoUrl: row.photo_url ?? null,
      },
    });
  });
}
