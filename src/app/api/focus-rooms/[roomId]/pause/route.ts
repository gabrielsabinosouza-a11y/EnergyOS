import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk, notFound, badRequest } from "@/lib/http";
import { ForbiddenError } from "@/lib/errors";
import { pauseFocusRoom, getFocusRoomById } from "@/lib/db/focus-rooms";

// POST /api/focus-rooms/[roomId]/pause - Pause a focus room session (host only)
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const { roomId } = await params;

    const room = await getFocusRoomById(profileId, Number(roomId));
    if (!room) {
      return notFound("Room not found");
    }

    if (room.hostProfileId !== profileId) {
      throw new ForbiddenError("Only the host can pause the room");
    }

    if (room.status !== "active") {
      return badRequest("Room is not in an active state");
    }

    const pausedRoom = await pauseFocusRoom(Number(roomId), profileId);
    return jsonOk({ room: pausedRoom, message: "Sala pausada com sucesso.", serverTime: new Date().toISOString() });
  });
}
