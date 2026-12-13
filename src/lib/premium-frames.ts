export const PREMIUM_FRAME_IDS = [
  "frame_hotel",
  "frame_palm",
  "frame_sunset",
] as const;

const premiumFrameIdSet = new Set<string>(PREMIUM_FRAME_IDS);

export function isPremiumFrameId(id: string | null | undefined): boolean {
  return id !== null && id !== undefined && premiumFrameIdSet.has(id);
}
