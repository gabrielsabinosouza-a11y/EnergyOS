"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Camera, Loader2 } from "lucide-react";
import type { DecorationRarity } from "@/types";
import { SEASONAL_FRAMES } from "@/config/seasons";
import { isPremiumFrameId, PREMIUM_FRAME_IDS, PREMIUM_FRAME_IMAGE_URLS } from "@/lib/premium-frames";

// Known frame decorations (mirrors avatar_decorations seed in db-schema.sql).
// Used to resolve an equipped frame id into its asset + rarity for rendering;
// the persisted value on profiles is the decoration id, not the asset.
export interface FrameAsset {
  imageUrl: string;
  rarity: DecorationRarity;
  /** Fraction (0-1) of the frame canvas the profile photo should fill in the
   *  store preview modal. Only needed for frames whose ring leaves a large
   *  transparent center. */
  photoScale?: number;
  /** Overscale of the frame canvas relative to the avatar box when composited
   *  around a real avatar photo. Defaults to 1.15. */
  overscale?: number;
  /** Optional extra render scale (default 1) — a multiplier of overscale,
   *  for frames whose decorations would otherwise be clipped against the photo
   *  box. Applies to both SVG and PNG frames. */
  frameScale?: number;
  /** Store-card-only scale to normalize art density against seasonal previews. */
  previewScale?: number;
  /** True for frames included with Premium instead of purchased with coins. */
  premium?: boolean;
  /** Render the frame ON TOP of the profile photo (the photo sits behind the
   *  frame overlay). Premium frames always enable this automatically. */
  overlay?: boolean;
}

const BASE_FRAME_ASSETS: Record<string, FrameAsset> = {
  // overscale is tuned so the frame's transparent inner hole (~0.90 of the
  // canvas for the SVG rings, ~0.85 for the seasonal PNGs) lands just under
  // the photo circle — the frame hugs the photo instead of floating around it.
  frame_fire: { imageUrl: "/decorations/frame_fire.svg", rarity: "common", photoScale: 0.90, overscale: 1.10 },
  frame_crystal: { imageUrl: "/decorations/frame_crystal.svg", rarity: "rare", photoScale: 0.90, overscale: 1.10 },
  frame_aura: { imageUrl: "/decorations/frame_aura.svg", rarity: "epic", photoScale: 0.90, overscale: 1.08 },
  frame_nucleo: { imageUrl: "/decorations/frame_nucleo.svg", rarity: "legendary", photoScale:  0.90, overscale: 1.12 },
  frame_nature: { imageUrl: "/decorations/frame_nature.svg", rarity: "common", photoScale:  0.90, overscale: 1.10 },
  frame_electric: { imageUrl: "/decorations/frame_electric.svg", rarity: "common", photoScale:  0.90, overscale: 1.10 },
  frame_cosmic: { imageUrl: "/decorations/frame_cosmic.svg", rarity: "epic", photoScale:  0.90, overscale: 1.08 },
  frame_diamond: { imageUrl: "/decorations/frame_diamond.svg", rarity: "legendary", photoScale:  0.90, overscale: 1.12 },
  frame_luna: { imageUrl: "/decorations/frame_luna.svg", rarity: "common", photoScale:  0.90, overscale: 1.10 },
  frame_prisma: { imageUrl: "/decorations/frame_prisma.svg", rarity: "rare", photoScale:  0.90, overscale: 1.10 },
  frame_eclipse: { imageUrl: "/decorations/frame_eclipse.svg", rarity: "legendary", photoScale:  0.90, overscale: 1.12 },
  frame_sunset: { imageUrl: "/decorations/EVENTs/PREMIUM/sun.png", rarity: "legendary", photoScale: 0.90, overscale: 1.12 },
  frame_palm: { imageUrl: "/decorations/EVENTs/PREMIUM/palm_tree.png", rarity: "legendary", photoScale: 0.90, overscale: 1.12 },
  frame_hotel: { imageUrl: "/decorations/EVENTs/PREMIUM/hote_synthwave.png", rarity: "legendary", photoScale: 0.90, overscale: 1.12 },
  frame_premium_palm: { imageUrl: "/decorations/EVENTs/PREMIUM/palm_tree.png", rarity: "legendary", photoScale: 0.90, overscale: 1.12, premium: true },
  frame_premium_sunset: { imageUrl: "/decorations/EVENTs/PREMIUM/sun.png", rarity: "legendary", photoScale: 0.90, overscale: 1.12, premium: true },
  frame_premium_hotel: { imageUrl: "/decorations/EVENTs/PREMIUM/hote_synthwave.png", rarity: "legendary", photoScale: 0.90, overscale: 1.12, premium: true },
  // Seasonal frames — generated from the shared catalog so DB ids and art
  // paths stay in sync. Missing art falls back to the rarity ring via onError.
  ...Object.fromEntries(
    SEASONAL_FRAMES.map((f) => [
      f.id,
      {
        imageUrl: f.imageUrl,
        rarity: f.rarity,
        photoScale: 0.9,
        // New Year frame PNGs are chunky rings whose art only fills the middle
        // ~62% of the canvas (vs ~95% for Christmas), so they need a larger
        // overscale to land at the same visual size around the photo.
        overscale: f.seasonId === "newyear" ? 1.5 : f.rarity === "legendary" ? 1.15 : 1.12,
      },
    ]),
  ),
};

/**
 * Every frame id listed in PREMIUM_FRAME_IDS is automatically upgraded to the
 * Premium overlay treatment — even if it was not added to BASE_FRAME_ASSETS
 * yet. Adding a new Premium frame only requires an id in premium-frames.ts.
 */
export const FRAME_ASSETS: Record<string, FrameAsset> = (() => {
  const assets: Record<string, FrameAsset> = { ...BASE_FRAME_ASSETS };
  for (const id of PREMIUM_FRAME_IDS) {
    const existing = assets[id];
    assets[id] = {
      ...(existing ?? {}),
      imageUrl: existing?.imageUrl ?? PREMIUM_FRAME_IMAGE_URLS[id],
      rarity: existing?.rarity ?? "legendary",
      premium: true,
      overlay: true,
      overscale: 1.12,
    };
  }
  return assets;
})();

/**
 * Resolve a frame id into its render asset. Premium frames share one fixed
 * rule: the frame is composited as an overlay on top of the profile photo and
 * uses the same overscale (1.12) as the seasonal PNG frames, so its ring hugs
 * the photo circle with the same geometry as the Christmas frames.
 */
export function resolveFrameAsset(id?: string | null): FrameAsset | undefined {
  if (!id) return undefined;
  const declared = FRAME_ASSETS[id];
  const premium = declared?.premium === true || isPremiumFrameId(id);
  if (!declared && !premium) return undefined;
  const imageUrl = declared?.imageUrl ?? PREMIUM_FRAME_IMAGE_URLS[id];
  if (!imageUrl) return undefined;
  const base: FrameAsset = declared ?? { imageUrl, rarity: "legendary" };
  if (!premium) return base;
  return {
    ...base,
    premium: true,
    overlay: true,
    overscale: 1.12,
  };
}

const RARITY_BORDER: Record<DecorationRarity, string> = {
  common: "#71d4ff",
  rare: "#b69cff",
  epic: "#ffb86b",
  legendary: "#ffd76b",
  limited: "#ff6bd6",
};

const RARITY_GLOW: Record<DecorationRarity, string> = {
  common: "rgba(113,212,255,0.28)",
  rare: "rgba(182,156,255,0.30)",
  epic: "rgba(255,184,107,0.32)",
  legendary: "rgba(255,215,107,0.38)",
  limited: "rgba(255,107,214,0.36)",
};

function DecorationRing({ rarity, size }: { rarity: DecorationRarity; size: number }) {
  const r = size / 2 - 3;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="pointer-events-none">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={RARITY_BORDER[rarity]} strokeWidth={3} opacity={0.85} />
      {rarity === "legendary" && (
        <circle cx={size / 2} cy={size / 2} r={r - 6} fill="none" stroke={RARITY_BORDER[rarity]} strokeWidth={1.5} opacity={0.5} />
      )}
    </svg>
  );
}

interface AvatarProps {
  photoUrl?: string;
  name?: string;
  size?: number;
  equippedDecorationId?: string;
  className?: string;
  /** Override das iniciais (fallback sem foto). Default: iniciais do nome. */
  initials?: string;
  overlay?: ReactNode;
}

/**
 * Size/centering for the frame canvas given an avatar box size. The frame is
 * drawn `overscale` larger than the avatar box, centered behind the photo,
 * so the decorative borders wrap snugly around the profile photo.
 */
export function frameOverscan(size: number, frame?: FrameAsset) {
  const overscale = (frame?.overscale ?? 1.15) * (frame?.frameScale ?? 1);
  const frameSize = Math.round(size * overscale);
  return { size: frameSize, offset: Math.round((frameSize - size) / 2) };
}

/**
 * Shared avatar: circular photo (or initials) with an optional equipped
 * decoration frame. Regular frames sit behind the photo and extend around it;
 * Premium frames render as an overlay ON TOP of the photo, sized 1:1 with the
 * avatar circle, so the frame art and inner decorations are fully visible.
 */
export function Avatar({
  photoUrl,
  name,
  size = 48,
  equippedDecorationId,
  className = "",
  initials: initialsOverride,
  overlay,
}: AvatarProps) {
  const initials = initialsOverride ?? (name ?? "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const frame = resolveFrameAsset(equippedDecorationId);
  const [frameErrored, setFrameErrored] = useState(false);
  const frameIsOverlay = frame?.overlay === true;

  // The frame canvas is drawn larger than the photo and centered behind it,
  // so the decorative borders extend around the photo while the photo
  // sits centered on top of it. Premium overlay frames use overscale 1.12.
  const { size: frameSize, offset: frameOffset } = frameOverscan(size, frame);
  const frameImage = frame && !frameErrored ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={frame.imageUrl}
      alt=""
      draggable={false}
      onError={() => setFrameErrored(true)}
      data-frame-layer={frameIsOverlay ? "overlay" : "behind"}
      data-premium-frame={frame.premium ? "true" : undefined}
      className={`pointer-events-none absolute select-none max-w-none ${
        frameIsOverlay ? "z-20" : "z-0"
      } ${frame.premium ? "avatar-frame-premium" : ""}`}
      style={{ width: frameSize, height: frameSize, left: -frameOffset, top: -frameOffset }}
    />
  ) : null;

  return (
    <div
      className={`relative shrink-0 ${className}`}
      data-premium-frame={frame?.premium ? "true" : undefined}
      style={{ width: size, height: size, aspectRatio: "1 / 1", flex: "0 0 auto" }}
    >
      {/* Regular equipped frames render behind the photo */}
      {!frameIsOverlay && frameImage}

      {/* Circular photo/initials — sits below Premium overlay frames */}
      <div
        className="relative rounded-full overflow-hidden flex items-center justify-center bg-[var(--accent-bg)] font-bold text-[var(--accent)] z-10"
        style={{
          width: size,
          height: size,
          aspectRatio: "1 / 1",
          fontSize: size * 0.38,
        }}
      >
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt={name} className="h-full w-full object-cover" />
        ) : (
          initials
        )}
        {overlay}
      </div>

      {/* Premium frames override the profile photo as an overlay */}
      {frameIsOverlay && frameImage}

      {frame && frameErrored && <DecorationRing rarity={frame.rarity} size={size} />}
    </div>
  );
}

interface AvatarWithFrameProps {
  photoUrl?: string;
  name?: string;
  size?: number;
  equippedDecorationId?: string;
  className?: string;
  /** Additional glow color override (e.g. streak heat) when no frame is equipped. */
  glowColor?: string;
  /** Override das iniciais (fallback sem foto). Default: iniciais do nome. */
  initials?: string;
  overlay?: ReactNode;
}

/**
 * Avatar wrapped with a soft ambient glow that matches the equipped frame's
 * rarity tier (ou raridade destacada). Used consistently across the profile
 * pages, league tables, and public profiles so the "premium" look is shared.
 */
export function AvatarWithFrame({
  photoUrl,
  name,
  size = 80,
  equippedDecorationId,
  className = "",
  glowColor,
  initials,
  overlay,
}: AvatarWithFrameProps) {
  const frame = resolveFrameAsset(equippedDecorationId);
  const isPremiumFrame = frame?.premium === true;
  const halo = glowColor
    ? `radial-gradient(circle at 50% 45%, ${glowColor} 0%, transparent 72%)`
    : isPremiumFrame
      ? "radial-gradient(circle at 50% 46%, rgba(255,107,214,.44) 0%, rgba(124,58,237,.34) 38%, rgba(34,211,238,.30) 64%, transparent 78%)"
      : frame
        ? `radial-gradient(circle at 50% 45%, ${RARITY_GLOW[frame.rarity]} 0%, transparent 72%)`
        : undefined;

  return (
    <div
      className={`relative shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        aspectRatio: "1 / 1",
        flex: "0 0 auto",
        transform: "translateZ(0)",
      }}
    >
      {halo && (
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 rounded-full opacity-70 ${isPremiumFrame ? "avatar-premium-halo" : ""}`}
          style={{
            transform: "scale(1.16)",
            background: halo,
            filter: "blur(6px)",
          }}
        />
      )}
      <div className="relative z-[1] h-full w-full">
        <Avatar
          photoUrl={photoUrl}
          name={name}
          size={size}
          equippedDecorationId={equippedDecorationId}
          initials={initials}
          overlay={overlay}
        />
      </div>
    </div>
  );
}

const AVATAR_MAX_FILE_SIZE = 5 * 1024 * 1024;
const AVATAR_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

interface AvatarUploaderProps extends Omit<AvatarWithFrameProps, "overlay"> {
  onUpload: (file: File) => Promise<void>;
}

export const AVATAR_UPDATED_EVENT = "energyos:avatar-updated";

export function AvatarUploader({
  onUpload,
  ...avatarProps
}: AvatarUploaderProps) {
  const { size = 80 } = avatarProps;
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [retryFile, setRetryFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [success, setSuccess] = useState(false);
  const successTimer = useRef<number | null>(null);
  const activePreview = useRef<string | null>(null);

  useEffect(() => () => {
    if (successTimer.current !== null) window.clearTimeout(successTimer.current);
    if (activePreview.current) URL.revokeObjectURL(activePreview.current);
  }, []);

  async function upload(file: File) {
    if (!AVATAR_IMAGE_TYPES.has(file.type)) {
      setRetryFile(null);
      setError("Use uma imagem PNG, JPG ou WebP.");
      return;
    }
    if (file.size > AVATAR_MAX_FILE_SIZE) {
      setRetryFile(null);
      setError("A imagem deve ter no máximo 5 MB.");
      return;
    }

    const localPreview = URL.createObjectURL(file);
    activePreview.current = localPreview;
    if (successTimer.current !== null) window.clearTimeout(successTimer.current);
    setPreviewUrl(localPreview);
    setRetryFile(file);
    setError("");
    setSuccess(false);
    setUploading(true);
    try {
      await onUpload(file);
      setRetryFile(null);
      setSuccess(true);
      successTimer.current = window.setTimeout(() => setSuccess(false), 800);
    } catch (uploadError) {
      setError(
        uploadError instanceof Error && uploadError.message
          ? uploadError.message
          : "Não foi possível enviar a foto. Tente novamente.",
      );
    } finally {
      URL.revokeObjectURL(localPreview);
      activePreview.current = null;
      setPreviewUrl(undefined);
      setUploading(false);
    }
  }

  const uploaderStyle: CSSProperties = {
    width: size,
    height: size,
    aspectRatio: "1 / 1",
    flex: "0 0 auto",
  };
  const overlay = (
    <button
      type="button"
      className="avatar-uploader-control"
      aria-label={uploading ? "Enviando foto" : "Alterar foto"}
      aria-busy={uploading}
      disabled={uploading}
      onClick={() => inputRef.current?.click()}
    >
      {uploading ? (
        <>
          <svg className="avatar-uploader-progress-ring" viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="20" />
          </svg>
          <Loader2 className="animate-spin" size={22} aria-hidden="true" />
        </>
      ) : (
        <>
          <span className="avatar-uploader-desktop">
            <Camera size={20} aria-hidden="true" />
            <span>Alterar foto</span>
          </span>
          <span className="avatar-uploader-touch" aria-hidden="true">
            <Camera size={13} />
          </span>
        </>
      )}
    </button>
  );

  return (
    <div
      className={`avatar-uploader${success ? " avatar-uploader-success" : ""}`}
      style={uploaderStyle}
    >
      <AvatarWithFrame
        {...avatarProps}
        photoUrl={previewUrl ?? avatarProps.photoUrl}
        overlay={overlay}
      />
      <input
        ref={inputRef}
        className="sr-only"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Selecionar foto de perfil"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void upload(file);
        }}
      />
      <span className="sr-only" aria-live="polite">
        {uploading ? "Enviando foto." : success ? "Foto salva." : ""}
      </span>
      {error && (
        <div className="avatar-uploader-error" role="alert" aria-live="polite">
          <span>{error}</span>
          {retryFile && (
            <button type="button" onClick={() => void upload(retryFile)} disabled={uploading}>
              Tentar de novo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
