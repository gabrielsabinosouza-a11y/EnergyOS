/**
 * Single source of truth for Premium avatar frames.
 *
 * Every id listed here is automatically upgraded by `resolveFrameAsset` in
 * components/avatar.tsx to the Premium overlay treatment: the frame renders
 * on top of the profile photo, fits the avatar circle 1:1, and gets the
 * Premium neon glow/halo across the whole app. To add a new Premium frame,
 * add its id + image URL here (and seed it in avatar_decorations); no
 * per-component changes are needed.
 */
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
