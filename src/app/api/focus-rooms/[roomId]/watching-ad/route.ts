import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody, notFound, badRequest } from "@/lib/http";
import { getFocusRoomById } from "@/lib/db/focus-rooms";
import { isPremiumUser } from "@/lib/db/subscriptions";
import { clearWatchingAd, setWatchingAd } from "@/lib/focus-room-watching-ad";

// POST /api/focus-rooms/[roomId]/watching-ad
// body: { watching: boolean }
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> },
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    const { roomId: roomIdStr } = await params;
    if (!/^\d+$/.test(roomIdStr)) return badRequest("Invalid room ID");
    const roomId = Number(roomIdStr);

    const room = await getFocusRoomById(profileId, roomId);
    if (!room) return notFound("Room not found");

    const body = await readJsonBody(request);
    const watching = Boolean(body.watching);

    if (watching) {
      // Server-side premium check — never trust a client-supplied flag.
      const premium = await isPremiumUser(profileId);
      if (premium) {
        // Premium users never watch ads; succeed silently without setting flag.
        return jsonOk({ ok: true, watching: false });
      }
      setWatchingAd(roomId, profileId);
    } else {
      clearWatchingAd(roomId, profileId);
    }

    return jsonOk({ ok: true, watching });
  });
}
