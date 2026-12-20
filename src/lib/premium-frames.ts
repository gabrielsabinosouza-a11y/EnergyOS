export const PREMIUM_FRAME_IDS = [
  "frame_hotel",
  "frame_palm",
  "frame_sunset",
] as const;

export const PREMIUM_FRAME_IMAGE_URLS: Record<string, string> = {
  frame_hotel: "/decorations/EVENTs/PREMIUM/hote_synthwave.png",
  frame_palm: "/decorations/EVENTs/PREMIUM/palm_tree.png",
  frame_sunset: "/decorations/EVENTs/PREMIUM/sun.png",
};

const premiumFrameIdSet = new Set<string>(PREMIUM_FRAME_IDS);

export function isPremiumFrameId(id: string | null | undefined): boolean {
  return id !== null && id !== undefined && premiumFrameIdSet.has(id);
}
