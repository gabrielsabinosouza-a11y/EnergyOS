const watchingMap = new Map<number, Map<string, ReturnType<typeof setTimeout>>>();
const TIMEOUT_MS = 90_000;

export function setWatchingAd(roomId: number, profileId: string): void {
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

export function clearWatchingAd(roomId: number, profileId: string): void {
  const room = watchingMap.get(roomId);
  if (!room) return;
  const timer = room.get(profileId);
  if (timer) clearTimeout(timer);
  room.delete(profileId);
  if (room.size === 0) watchingMap.delete(roomId);
}

export function getWatchingAdCount(roomId: number): number {
  return watchingMap.get(roomId)?.size ?? 0;
}
