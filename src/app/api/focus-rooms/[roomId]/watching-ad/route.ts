import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody, notFound, badRequest } from "@/lib/http";
import { getFocusRoomById } from "@/lib/db/focus-rooms";
import { isPremiumUser } from "@/lib/db/subscriptions";

// In-memory: roomId → Map<profileId, timeoutHandle>
// Entries auto-expire after TIMEOUT_MS to handle disconnects / tab closes.
const watchingMap = new Map<number, Map<string, ReturnType<typeof setTimeout>>>();
const TIMEOUT_MS = 90_000;

export function setWatchingAd(roomId: number, profileId: string) {
  if (!watchingMap.has(roomId)) watchingMap.set(roomId, new Map());
  const room = watchingMap.get(roomId)!;
  const existing = room.get(profileId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    room.delete(profileId);
    if (room.size === 0) watchingMap.delete(roomId);
  }, TIMEOUT_MS);
  room.set(profileId, timer);
}

export function clearWatchingAd(roomId: number, profileId: string) {
  const room = watchingMap.get(roomId);
  if (!room) return;
  const timer = room.get(profileId);
  if (timer) clearTimeout(timer);
  room.delete(profileId);
  if (room.size === 0) watchingMap.delete(roomId);
}

/** How many participants in a room are currently watching an ad. */
export function getWatchingAdCount(roomId: number): number {
  return watchingMap.get(roomId)?.size ?? 0;
}

// POST /api/focus-rooms/[roomId]/watching-ad
// body: { watching: boolean }
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> },
) {
  return handleRoute(async () => {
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
