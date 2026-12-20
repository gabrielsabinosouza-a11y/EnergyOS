import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody, notFound, badRequest } from "@/lib/http";
import { ForbiddenError } from "@/lib/errors";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import {
  getFocusRoomById,
  getFocusRoomByCode,
  findFocusRoomByCode,
  endFocusRoom,
  addParticipantToRoom,
  createJoinRequest,
  deleteFocusRoom,
} from "@/lib/db/focus-rooms";
import { getWatchingAdCount } from "@/lib/focus-room-watching-ad";

function isNumeric(value: string) {
  return /^\d+$/.test(value);
}

// GET /api/focus-rooms/[roomId] — fetch by numeric ID
// GET /api/focus-rooms/[roomId] — fetch by room code (non-numeric)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const { roomId } = await params;

    const room = isNumeric(roomId)
      ? await getFocusRoomById(profileId, Number(roomId))
      : await getFocusRoomByCode(profileId, roomId);

    if (!room) return notFound("Room not found");
    return jsonOk({ room, watchingAdCount: getWatchingAdCount(room.id), serverTime: new Date().toISOString() });
  });
}

// POST /api/focus-rooms/[roomId] — join a room by code or id
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const { roomId } = await params;
    const body = await readJsonBody(request);

    // Join by code uses the non-authorizing lookup so a brand-new participant
    // can register before the membership gate would reject them.
    const room = isNumeric(roomId)
      ? await getFocusRoomById(profileId, Number(roomId))
      : await findFocusRoomByCode(roomId);

    if (!room) return notFound("Room not found");
    const energyType = body.energyType as string | undefined;
    if (room.participants.some((participant) => participant.profileId === profileId)) {
      await addParticipantToRoom(room.id, profileId, energyType);
      return jsonOk({ room: await getFocusRoomById(profileId, room.id), message: "Entrada realizada com sucesso.", serverTime: new Date().toISOString() });
    }
    return jsonOk({ request: await createJoinRequest(room.id, profileId, energyType), message: "Solicitação enviada ao anfitrião.", serverTime: new Date().toISOString() });
  });
}

// PATCH /api/focus-rooms/[roomId] — end a room (host only)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    const { roomId } = await params;

    const room = await getFocusRoomById(profileId, Number(roomId));
    if (!room) return notFound("Room not found");
    if (room.hostProfileId !== profileId) throw new ForbiddenError("Only the host can end the room");

    const ended = await endFocusRoom(Number(roomId));
    return jsonOk({ room: ended, message: "Sala encerrada.", serverTime: new Date().toISOString() });
  });
}

// DELETE /api/focus-rooms/[roomId] — permanently delete a room.
// Only the room's host (or an admin) can delete it.
// Active or paused rooms are automatically ended before deletion.
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  return handleRoute(request, async () => {
    const { profileId, role } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const { roomId } = await params;

    if (!isNumeric(roomId)) return badRequest("Invalid room ID");

    const room = await getFocusRoomById(profileId, Number(roomId));
    if (!room) return notFound("Room not found");

    if (room.hostProfileId !== profileId && role !== "admin" && role !== "owner") {
      throw new ForbiddenError("Only the host can delete this room");
    }

    await deleteFocusRoom(Number(roomId), profileId, role);
    return jsonOk({ ok: true, message: "Sala excluída com sucesso." });
  });
}