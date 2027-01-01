"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { isOwned } from "@/lib/item-ownership";
import {
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  useReducedMotion,
  AnimatePresence,
} from "framer-motion";
import {
  Image as ImageIcon,
  Frame,
  Shield,
  Sparkles,
  X,
  Loader2,
  Upload,
  Check,
  Lock,
  AlertCircle,
  FlaskConical,
  Timer,
} from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { PremiumIcon } from "@/components/premium-icon";
import { XpIcon } from "@/components/xp-icon";
import { PriceButton } from "@/components/price-button";
import { COIN_BALANCE_EVENT, publishCoinBalance } from "@/components/coin-balance-chip";
import { useRewardNotifications } from "@/lib/reward-notification-context";
import { formatCoins } from "@/lib/format";
import { AppShell } from "@/components/app-shell";
import { Header } from "@/components/navigation";
import { Modal } from "@/components/modal";
import { useAuthRedirect } from "@/lib/auth-context";
import { useProfile } from "@/lib/profile-context";
import { api } from "@/lib/api-client";
import { trackEvent } from "@/lib/analytics";
import { uploadToCloudinary } from "@/lib/media";
import { MAX_SHIELDS, SHIELD_COST } from "@/lib/streak-shields";
import { SHIELD_SLOTS_FREE, SHIELD_SLOTS_PREMIUM } from "@/config/premium";
import Link from "next/link";
import Image from "next/image";
import {
  AURA_DEFS,
  AURA_RARITY_COLORS,
  AURA_RARITY_LABELS,
  ENERGY_CONFIGS,
  ENERGY_TYPES,
  PREMIUM_AURA_TYPES,
  type EnergyType,
} from "@/lib/energy-assets";
import type { StoreItem, DecorationRarity, ActiveXPBoost, ActiveCoinBoost, CoinBoostStoreStatus } from "@/types";
import { AvatarWithFrame, FRAME_ASSETS, resolveFrameAsset } from "@/components/avatar";
import { isPremiumFrameId, PREMIUM_FRAME_IDS } from "@/lib/premium-frames";
import { AuraStageImage } from "@/components/aura-stage-image";
import { XP_BOOST_ITEM, XP_BOOST_MAX_HELD, XP_BOOST_DURATION_MS, isXpBoostActive } from "@/lib/xp-boost";
import { COIN_BOOST_ITEM, COIN_BOOST_DURATION_MS, isCoinBoostActive, resolveCoinMultiplier } from "@/lib/coin-boost";
import { XpBoostCelebration } from "@/components/xp-boost/xp-boost-celebration";
import { formatRemaining } from "@/components/xp-boost/xp-boost-indicator";
import { XP_BOOST_INVENTORY_EVENT } from "@/lib/xp-boost-events";
import { useSeason } from "@/components/seasonal/season-provider";
import { markStoreSeen } from "@/lib/store-seen";
import { useLanguage } from "@/lib/language-context";
import {
  SEASONS,
  SEASONAL_AURAS,
  getNextSeasonStart,
  getPremiumEarlyAccessStart,
  getSeasonEndDate,
  getSeasonalAura,
  isSeasonalAuraId,
  type SeasonDef,
} from "@/config/seasons";

/* ------------------------------------------------------------------ */
/*  Rarity colour system (unified)                                     */
/* ------------------------------------------------------------------ */

type StoreRarity = DecorationRarity | "uncommon";

const RARITY_COLORS: Record<
  StoreRarity,
  { border: string; bg: string; label: string; glow: string }
> = {
  common: {
    border: "#71d4ff",
    bg: "rgba(113,212,255,0.08)",
    label: "Comum",
    glow: "rgba(113,212,255,0.32)",
  },
  uncommon: {
    border: "#4ade80",
    bg: "rgba(74,222,128,0.08)",
    label: "Incomum",
    glow: "rgba(74,222,128,0.32)",
  },
  rare: {
    border: "#b69cff",
    bg: "rgba(182,156,255,0.08)",
    label: "Rara",
    glow: "rgba(182,156,255,0.32)",
  },
  epic: {
    border: "#ffb86b",
    bg: "rgba(255,184,107,0.08)",
    label: "Épica",
    glow: "rgba(255,184,107,0.34)",
  },
  legendary: {
    border: "#ffd76b",
    bg: "rgba(255,215,107,0.08)",
    label: "Lendária",
    glow: "rgba(255,215,107,0.4)",
  },
  limited: {
    border: "#ff6bd6",
    bg: "rgba(255,107,214,0.08)",
    label: "Edição Limitada",
    glow: "rgba(255,107,214,0.38)",
  },
};

const rarityOf = (rarity: string): StoreRarity =>
  (Object.keys(RARITY_COLORS) as StoreRarity[]).includes(rarity as StoreRarity)
    ? (rarity as StoreRarity)
    : "common";

/* ------------------------------------------------------------------ */
/*  Animation variants                                                 */
/* ------------------------------------------------------------------ */

const stagger = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.055 } },
  container: {
    hidden: {},
    visible: { transition: { staggerChildren: 0.055 } },
  },
  item: {
    hidden: { opacity: 0, y: 14 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.3, ease: "easeOut" as const } },
  },
};

const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: "easeOut" as const },
  },
};

/* ------------------------------------------------------------------ */
/*  Flat store card (no tilt / perspective / mouse-follow movement)     */
/* ------------------------------------------------------------------ */

function TiltCard({
  children,
  reduced,
  className = "",
}: {
  children: React.ReactNode;
  reduced: boolean;
  className?: string;
}) {
  void reduced;
  return (
    <motion.div className={className}>
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Decoration Ring Preview (fallback)                                 */
/* ------------------------------------------------------------------ */

function DecorationRing({
  rarity,
  size = 80,
}: {
  rarity: StoreRarity;
  size?: number;
}) {
  const c = RARITY_COLORS[rarity];
  const r = size / 2 - 4;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c.border} strokeWidth={2} opacity={0.7} />
      {rarity === "rare" && (
        <circle cx={size / 2} cy={size / 2} r={r - 5} fill="none" stroke={c.border} strokeWidth={1} opacity={0.35} />
      )}
      {rarity === "epic" && (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c.border} strokeWidth={4} opacity={0.8} filter="url(#epic-glow)" />
      )}
      {rarity === "legendary" && (
        <>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c.border} strokeWidth={3} opacity={0.9} />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const px = size / 2 + (r + 2) * Math.cos(rad);
            const py = size / 2 + (r + 2) * Math.sin(rad);
            return (
              <circle key={deg} cx={px} cy={py} r={1.5} fill={c.border} opacity={0.85} />
            );
          })}
        </>
      )}
      <defs>
        <filter id="epic-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Frame Preview (real decoration asset)                              */
/* ------------------------------------------------------------------ */

function FramePreview({
  imageUrl,
  rarity,
  size = 80,
  className = "",
  frameScale = 1,
  previewScale = 1,
  premium = false,
}: {
  imageUrl: string;
  rarity: StoreRarity;
  size?: number;
  className?: string;
  /** Extra render scale (see FrameAsset.frameScale). */
  frameScale?: number;
  /** Card-only scale for assets with more artwork inside their square canvas. */
  previewScale?: number;
  /** Premium frames get the same neon glow treatment as equipped avatars. */
  premium?: boolean;
}) {
  const [errored, setErrored] = useState(false);
  if (!imageUrl || errored) {
    return <DecorationRing rarity={rarity} size={size} />;
  }
  const renderSize = size * frameScale * previewScale;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageUrl}
      width={renderSize}
      height={renderSize}
      alt=""
      draggable={false}
      onError={() => setErrored(true)}
      className={`select-none max-w-none ${premium ? "avatar-frame-premium" : ""} ${className}`}
      style={{ width: renderSize, height: renderSize, objectFit: "contain" }}
    />
  );
}

/* ------------------------------------------------------------------ */
/*  Breathing glow backdrop                                            */
/* ------------------------------------------------------------------ */

function BreathingGlow({ color, size = 96 }: { color: string; size?: number }) {
  return (
    <motion.div
      aria-hidden
      className="absolute rounded-full"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle, ${color} 0%, transparent 70%)`,
        filter: "blur(18px)",
      }}
      animate={{ scale: [1, 1.05, 1], opacity: [0.35, 0.55, 0.35] }}
      transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
    />
  );
}

/* ------------------------------------------------------------------ */
/*  Coint count down display (for the header balance)                  */
/* ------------------------------------------------------------------ */

function useAnimatedNumber(value: number) {
  const [display, setDisplay] = useState(value);
  const prev = useRef(value);

  useEffect(() => {
    const from = prev.current;
    const to = value;
    if (from === to) return;
    prev.current = value;
    const duration = 450;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return display;
}

/* ------------------------------------------------------------------ */
/*  StoreItem Card                                                     */
/* ------------------------------------------------------------------ */

function StoreItemCard({
  item,
  onBuy,
  onUnequip,
  onSelect,
  processing,
  error,
  justPurchased,
  reduced,
  balance,
}: {
  item: StoreItem;
  onBuy: () => void;
  onEquip: () => void;
  onUnequip: () => void;
  onSelect: () => void;
  processing: string | null;
  error: string | null;
  justPurchased: boolean;
  reduced: boolean;
  balance: number;
}) {
  const { t } = useLanguage();
  const c = RARITY_COLORS[rarityOf(item.rarity)];
  const isProcessing = processing === item.id;

  return (
    <motion.div variants={reduced ? {} : fadeUp} className="relative h-full">
      {/* ambient rarity glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-1 rounded-2xl opacity-60"
        style={{ background: `radial-gradient(ellipse at 50% 0%, ${c.glow}, transparent 70%)`, transition: "opacity .3s" }}
      />

      {/* glass card */}
      <TiltCard reduced={reduced} className="h-full">
        <motion.div
          whileHover={reduced ? undefined : { boxShadow: `0 14px 40px -12px ${c.glow}` }}
          onClick={onSelect}
          animate={
            justPurchased
              ? { boxShadow: [`0 0 0px ${c.glow}`, `0 0 30px ${c.glow}`, `0 14px 40px -12px ${c.glow}`], opacity: [1, 1, 1] }
              : undefined
          }
          transition={justPurchased ? { duration: 0.9, times: [0, 0.4, 1] } : undefined}
          className="relative flex h-full w-full cursor-pointer flex-col items-center gap-2 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-center backdrop-blur-md transition-colors hover:border-white/[0.14]"
        >
          {item.isPremiumOnly && (
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-0 rounded-2xl opacity-25"
              style={{
                backgroundImage: "linear-gradient(115deg, transparent 12%, rgba(255,107,214,.36) 32%, rgba(113,212,255,.32) 50%, rgba(255,215,107,.3) 68%, transparent 88%)",
                backgroundSize: "240% 240%",
                mixBlendMode: "screen",
              }}
              animate={reduced ? undefined : { backgroundPosition: ["0% 50%", "100% 50%", "0% 50%"] }}
              transition={reduced ? undefined : { duration: 8, repeat: Infinity, ease: "linear" }}
            />
          )}

          {/* icon bubble */}
          <div
            className="relative flex h-[86px] w-[86px] items-center justify-center rounded-full"
            style={{ background: c.bg, boxShadow: `0 0 24px -8px ${c.glow}` }}
          >
            <BreathingGlow color={c.glow} size={96} />
            <div className="relative z-10 flex items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-white/10" style={{ width: 64, height: 64 }}>
              <FramePreview imageUrl={item.imageUrl} rarity={rarityOf(item.rarity)} size={64} frameScale={FRAME_ASSETS[item.id]?.frameScale} previewScale={FRAME_ASSETS[item.id]?.previewScale} premium={item.isPremiumOnly} className="relative" />
            </div>
            {justPurchased && (
              <motion.div
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="absolute -right-1 -top-1 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--green)]"
              >
                <Check size={13} className="text-black" strokeWidth={3} />
              </motion.div>
            )}
          </div>

          <span className="relative text-xs text-[var(--text-secondary)]">{item.name}</span>

          {item.isPremiumOnly && (
            <span className="relative inline-flex items-center gap-1 rounded-full border border-violet-300/30 bg-violet-400/10 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
              <PremiumIcon size={12} alt="" />
              {t("store.premium.label", "Premium")}
            </span>
          )}

          <span
            className="relative rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{ background: c.bg, color: c.border, border: `1px solid ${c.border}33` }}
            data-rarity={rarityOf(item.rarity)}
          >
            {t(`store.rarity.${rarityOf(item.rarity)}`, c.label)}
          </span>

          {error && (
            <motion.span
              initial={{ opacity: 0, y: -4, x: 0 }}
              animate={{ opacity: 1, y: 0, x: [0, -5, 5, -5, 5, 0] }}
              transition={{ duration: 0.45 }}
              className="relative flex w-full items-center justify-center gap-1 rounded-md bg-red-500/10 px-2 py-1 text-center text-[9px] text-red-300"
            >
              <AlertCircle size={9} /> {error}
            </motion.span>
          )}

          <div className="relative mt-auto w-full" onClick={(e) => e.stopPropagation()}>
            {item.isPremiumOnly && !item.owned ? (
              <Link
                href="/premium"
                onClick={(event) => event.stopPropagation()}
                className="flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-violet-300/25 bg-violet-400/10 px-3 text-[11px] font-semibold text-violet-100 transition hover:border-violet-200/50 hover:bg-violet-400/20 active:scale-[0.98]"
              >
                <PremiumIcon size={14} alt="" />
                {t("store.premium.upgrade", "Get Premium")}
              </Link>
            ) : item.equipped ? (
              <PriceButton
                price={item.price}
                state="equipped"
                onClick={onUnequip}
                itemName={item.name}
                disabled={!!processing}
                loading={isProcessing}
              />
            ) : item.owned ? (
              <PriceButton price={item.price} state="owned" onClick={() => {}} itemName={item.name} />
            ) : (
              <PriceButton
                price={item.price}
                state={isProcessing ? "loading" : balance < item.price ? "unaffordable" : "affordable"}
                onClick={onBuy}
                itemName={item.name}
                balance={balance}
                disabled={!!processing}
                preview={
                  <FramePreview
                    imageUrl={item.imageUrl}
                    rarity={rarityOf(item.rarity)}
                    size={48}
                    frameScale={FRAME_ASSETS[item.id]?.frameScale}
                    previewScale={FRAME_ASSETS[item.id]?.previewScale}
                    premium={item.isPremiumOnly}
                  />
                }
              />
            )}
          </div>
        </motion.div>
      </TiltCard>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Decoration Preview Modal                                           */
/* ------------------------------------------------------------------ */

function DecorationModal({
  item,
  user,
  onClose,
  onBuy,
  onEquip,
  onUnequip,
  processing,
  error,
  balance,
}: {
  item: StoreItem;
  user: { photoUrl?: string; displayName?: string | null };
  onClose: () => void;
  onBuy: () => void;
  onEquip: () => void;
  onUnequip: () => void;
  processing: string | null;
  error: string | null;
  balance: number;
}) {
  const c = RARITY_COLORS[rarityOf(item.rarity)];
  const { t } = useLanguage();
  const isProcessing = processing === item.id;
  const avatarSize = 88;
  const frameAsset = resolveFrameAsset(item.id);
  const overscale = frameAsset?.overlay ? 1 : (frameAsset?.overscale ?? 1.15);
  const frameScale = frameAsset?.overlay ? 1 : (frameAsset?.frameScale ?? 1);
  const ringSize = Math.round(avatarSize * overscale * frameScale);

  return (
    <Modal onClose={onClose}>
      <div
        className="glass-card relative w-full max-w-sm overflow-hidden p-6"
        style={{ border: `1px solid ${c.border}22` }}
      >
        <button
          onClick={onClose}
          className="absolute right-3 top-3 rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--accent-bg)] hover:text-[var(--accent)]"
        >
          <X size={16} />
        </button>

        <div className="mb-5 flex flex-col items-center text-center">
          <div className="relative mb-4 flex items-center justify-center" style={{ width: ringSize, height: ringSize }}>
            <AvatarWithFrame
              photoUrl={user.photoUrl}
              name={user.displayName ?? undefined}
              size={avatarSize}
              equippedDecorationId={item.id}
            />
          </div>

          <h3 className="font-display text-lg text-[var(--text)]">{item.name}</h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">{item.description}</p>
          <div className="mt-2 flex items-center gap-2">
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{ background: c.bg, color: c.border }}
              data-rarity={rarityOf(item.rarity)}
            >
              {t(`store.rarity.${rarityOf(item.rarity)}`, c.label)}
            </span>
          </div>
        </div>

        {error && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-3 flex items-center justify-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-center text-xs text-red-300"
          >
            <AlertCircle size={12} /> {error}
          </motion.p>
        )}

        <div className="flex gap-2">
          {item.isPremiumOnly && !item.owned ? (
            <Link
              href="/premium"
              onClick={(event) => event.stopPropagation()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-violet-300/25 bg-violet-400/10 py-2.5 text-xs font-semibold text-violet-100 transition hover:border-violet-200/50 hover:bg-violet-400/20 active:scale-[0.98]"
            >
              <PremiumIcon size={14} alt="" />
              {t("store.premium.upgrade", "Get Premium")}
            </Link>
          ) : item.equipped ? (
            <div className="flex-1">
              <PriceButton
                price={item.price}
                state="equipped"
                onClick={onUnequip}
                itemName={item.name}
                disabled={!!processing}
                loading={isProcessing}
              />
            </div>
          ) : item.owned ? (
            <button
              onClick={onEquip}
              disabled={isProcessing}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition"
              style={{ background: c.bg, color: c.border }}
            >
              {isProcessing ? <Loader2 size={13} className="animate-spin" /> : t("store.equip", "Equipar")}
            </button>
          ) : (
            <div className="flex-1">
              <PriceButton
                price={item.price}
                state={isProcessing ? "loading" : balance < item.price ? "unaffordable" : "affordable"}
                onClick={onBuy}
                itemName={item.name}
                balance={balance}
                disabled={!!processing}
                preview={<FramePreview imageUrl={item.imageUrl} rarity={rarityOf(item.rarity)} size={48} frameScale={frameScale} premium={item.isPremiumOnly} />}
              />
            </div>
          )}
          <button
            onClick={onClose}
            className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-xs text-[var(--text-muted)] transition hover:bg-white/[0.06]"
          >
            {t("store.close", "Fechar")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Section header                                                     */
/* ------------------------------------------------------------------ */

function SectionHeader({
  icon,
  color,
  title,
  delay = 0,
}: {
  icon: React.ReactNode;
  color: string;
  title: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="mb-5 flex items-center gap-2"
    >
      <span
        className="flex h-7 w-7 items-center justify-center rounded-lg"
        style={{ background: `${color}1a`, color, boxShadow: `0 0 18px -4px ${color}` }}
      >
        {icon}
      </span>
      <span
        className="text-xs font-semibold uppercase tracking-[0.18em]"
        style={{ color }}
      >
        {title}
      </span>
      <span className="ml-1 h-px flex-1" style={{ background: `linear-gradient(90deg, ${color}66, transparent)` }} />
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Seasonal "Edição Limitada"                                         */
/* ------------------------------------------------------------------ */

const EMPTY_STORE_ITEMS: StoreItem[] = [];

const SEASONAL_SEEN_KEY = "energyos:seasonal-seen-v1";

function getSeasonalSeen(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(SEASONAL_SEEN_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function markSeasonalSeen(id: string) {
  if (typeof window === "undefined") return;
  const seen = getSeasonalSeen();
  seen.add(id);
  try {
    window.localStorage.setItem(SEASONAL_SEEN_KEY, JSON.stringify([...seen].slice(-200)));
  } catch { /* storage full/blocked — badge just reappears next visit */ }
}

/** Live 1s countdown toward the season end (server-validated instant). */
function useSeasonCountdown(endsAt: Date | null): { text: string; urgent: boolean; expired: boolean } {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [endsAt]);

  return useMemo(() => {
    if (!endsAt) return { text: "", urgent: false, expired: false };
    const remaining = endsAt.getTime() - now;
    if (remaining <= 0) return { text: "", urgent: false, expired: true };
    const total = Math.floor(remaining / 1000);
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      text: `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`,
      urgent: remaining < 24 * 60 * 60 * 1000,
      expired: false,
    };
  }, [endsAt, now]);
}

/** "março de 2027" in America/Sao_Paulo for "Volta em …" labels. */
function formatSeasonMonthYear(date: Date): string {
  const label = date.toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function SeasonalChip({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide"
      style={{ background: `${color}1f`, color, border: `1px solid ${color}55` }}
    >
      {children}
    </span>
  );
}

function PremiumAuraCard({
  auraId,
  owned,
  error,
  justPurchased,
  reduced,
}: {
  auraId: EnergyType;
  owned: boolean;
  error: string | null;
  justPurchased: boolean;
  reduced: boolean;
}) {
  const { t } = useLanguage();
  const info = AURA_DEFS[auraId];
  const rarity = rarityOf(info.rarity);
  const color = RARITY_COLORS[rarity];
  const nameKey = auraId === "coconut_tree"
    ? "store.premium.items.palmAura"
    : auraId === "hotel"
      ? "store.premium.items.hotelAura"
      : "store.premium.items.sunAura";
  const name = t(nameKey, info.label);

  return (
    <motion.div variants={reduced ? {} : fadeUp} className="relative h-full">
      <div aria-hidden className="pointer-events-none absolute -inset-1 rounded-2xl opacity-60" style={{ background: `radial-gradient(ellipse at 50% 0%, ${color.glow}, transparent 70%)` }} />
      <TiltCard reduced={reduced} className="h-full">
        <motion.div
          whileHover={reduced ? undefined : { boxShadow: `0 14px 40px -12px ${color.glow}` }}
          animate={justPurchased ? { boxShadow: [`0 0 0px ${color.glow}`, `0 0 30px ${color.glow}`, `0 14px 40px -12px ${color.glow}`] } : undefined}
          transition={justPurchased ? { duration: 0.9, times: [0, 0.4, 1] } : undefined}
          className="relative flex h-full w-full flex-col items-center gap-2 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-center backdrop-blur-md"
        >
          <div className="relative flex h-16 w-16 items-center justify-center">
            <BreathingGlow color={color.glow} size={72} />
            <AuraStageImage auraId={auraId} stage="full" cfg={ENERGY_CONFIGS[auraId]} label={name} size={56} style={{ opacity: owned ? 1 : 0.35, position: "relative" }} />
            {!owned && <div className="absolute inset-0 flex items-center justify-center"><Lock size={18} className="text-[var(--text-faint)]" /></div>}
            {justPurchased && <motion.div initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="absolute -right-1 -top-1 z-20 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--green)]"><Check size={12} className="text-black" strokeWidth={3} /></motion.div>}
          </div>
          <span className="text-xs font-medium text-[var(--text-secondary)]">{name}</span>
          <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: color.bg, color: color.border, border: `1px solid ${color.border}33` }} data-rarity={info.rarity}>
            {t(`store.rarity.${info.rarity}`, AURA_RARITY_LABELS[info.rarity])}
          </span>
          {error && <motion.span initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="flex w-full items-center justify-center gap-1 rounded-md bg-red-500/10 px-2 py-1 text-center text-[9px] text-red-300"><AlertCircle size={9} /> {error}</motion.span>}
          {owned ? (
            <div className="mt-auto w-full"><PriceButton price={info.price} state="owned" onClick={() => {}} itemName={name} /></div>
          ) : (
            <Link href="/premium" className="mt-auto flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-violet-300/25 bg-violet-400/10 px-3 text-[11px] font-semibold text-violet-100 transition hover:border-violet-200/50 hover:bg-violet-400/20 active:scale-[0.98]">
              <PremiumIcon size={14} alt="" /> {t("store.premium.upgrade", "Get Premium")}
            </Link>
          )}
        </motion.div>
      </TiltCard>
    </motion.div>
  );
}

function SeasonalAuraCard({
  auraId,
  owned,
  seasonActive,
  returnLabel,
  isNew,
  processing,
  error,
  justPurchased,
  reduced,
  onBuy,
  balance,
}: {
  auraId: string;
  owned: boolean;
  seasonActive: boolean;
  returnLabel: string;
  isNew: boolean;
  processing: string | null;
  error: string | null;
  justPurchased: boolean;
  reduced: boolean;
  onBuy: () => void;
  balance: number;
}) {
  const { t } = useLanguage();
  const def = SEASONAL_AURAS.find((a) => a.id === auraId);
  if (!def) return null;
  const info = AURA_DEFS[auraId as EnergyType];
  const rarity = info ? rarityOf(info.rarity) : "epic";
  const c = RARITY_COLORS[rarity];
  const isProcessing = processing === `aura-${auraId}`;

  return (
    <motion.div variants={reduced ? {} : fadeUp} className="relative h-full">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-1 rounded-2xl opacity-60"
        style={{ background: `radial-gradient(ellipse at 50% 0%, ${c.glow}, transparent 70%)` }}
      />
      <TiltCard reduced={reduced} className="h-full">
        <motion.div
          whileHover={reduced || !seasonActive ? undefined : { boxShadow: `0 14px 40px -12px ${c.glow}` }}
          animate={
            justPurchased
              ? { boxShadow: [`0 0 0px ${c.glow}`, `0 0 30px ${c.glow}`, `0 14px 40px -12px ${c.glow}`] }
              : undefined
          }
          transition={justPurchased ? { duration: 0.9, times: [0, 0.4, 1] } : undefined}
          className="relative flex h-full w-full flex-col items-center gap-2 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-center backdrop-blur-md"
        >
          <div className="flex items-center gap-1 self-start">
            {isNew && <SeasonalChip color="#ffd76b">{t("store.seasonal.new", "Novo")}</SeasonalChip>}
            <SeasonalChip color={def ? "#ff8a3d" : "#ffd76b"}>{t("store.seasonal.exclusive", "Exclusivo")}</SeasonalChip>
          </div>

          <div className="relative flex h-16 w-16 items-center justify-center">
            <BreathingGlow color={c.glow} size={72} />
            <AuraStageImage
              auraId={auraId}
              stage="full"
              cfg={ENERGY_CONFIGS[auraId as EnergyType]}
              label={def.name}
              size={56}
              style={{ opacity: seasonActive ? 1 : 0.45, position: "relative" }}
            />
            {justPurchased && (
              <motion.div
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="absolute -right-1 -top-1 z-20 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--green)]"
              >
                <Check size={12} className="text-black" strokeWidth={3} />
              </motion.div>
            )}
          </div>

          <span className="text-xs font-medium text-[var(--text-secondary)]">{def.name}</span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{ background: c.bg, color: c.border, border: `1px solid ${c.border}33` }}
            data-rarity={info?.rarity ?? "epic"}
          >
            {info ? t(`store.rarity.${info.rarity}`, AURA_RARITY_LABELS[info.rarity]) : t("store.rarity.epic", "Épica")}
          </span>

          {error && (
            <motion.span
              initial={{ opacity: 0, y: -4, x: 0 }}
              animate={{ opacity: 1, y: 0, x: [0, -5, 5, -5, 5, 0] }}
              transition={{ duration: 0.45 }}
              className="flex w-full items-center justify-center gap-1 rounded-md bg-red-500/10 px-2 py-1 text-center text-[9px] text-red-300"
            >
              <AlertCircle size={9} /> {error}
            </motion.span>
          )}

          {owned ? (
            <div className="mt-auto w-full">
              <PriceButton price={def.price} state="owned" onClick={() => {}} itemName={def.name} />
            </div>
          ) : !seasonActive ? (
            <span className="mt-auto flex h-11 w-full items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] py-2 text-[10px] font-medium text-[var(--text-faint)]">
              {returnLabel}
            </span>
          ) : (
            <div className="mt-auto w-full">
              <PriceButton
                price={def.price}
                state={isProcessing ? "loading" : balance < def.price ? "unaffordable" : "affordable"}
                onClick={onBuy}
                itemName={def.name}
                balance={balance}
                disabled={!!processing}
                preview={
                  <AuraStageImage
                    auraId={auraId}
                    stage="full"
                    cfg={ENERGY_CONFIGS[auraId as EnergyType]}
                    label={def.name}
                    size={40}
                    style={{ position: "relative" }}
                  />
                }
              />
            </div>
          )}
        </motion.div>
      </TiltCard>
    </motion.div>
  );
}

function SeasonalFrameCard({
  item,
  seasonActive,
  returnLabel,
  isNew,
  onBuy,
  onUnequip,
  onSelect,
  processing,
  error,
  justPurchased,
  reduced,
  balance,
}: {
  item: StoreItem;
  seasonActive: boolean;
  returnLabel: string;
  isNew: boolean;
  onBuy: () => void;
  onEquip: () => void;
  onUnequip: () => void;
  onSelect: () => void;
  processing: string | null;
  error: string | null;
  justPurchased: boolean;
  reduced: boolean;
  balance: number;
}) {
  const c = RARITY_COLORS[rarityOf(item.rarity)];
  const { t } = useLanguage();
  const isProcessing = processing === item.id;

  return (
    <motion.div variants={reduced ? {} : fadeUp} className="relative h-full">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-1 rounded-2xl opacity-60"
        style={{ background: `radial-gradient(ellipse at 50% 0%, ${c.glow}, transparent 70%)` }}
      />
      <TiltCard reduced={reduced} className="h-full">
        <motion.div
          whileHover={reduced || !seasonActive ? undefined : { boxShadow: `0 14px 40px -12px ${c.glow}` }}
          onClick={onSelect}
          className="relative flex h-full w-full cursor-pointer flex-col items-center gap-2 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-center backdrop-blur-md"
        >
          <div className="flex items-center gap-1 self-start">
            {isNew && <SeasonalChip color="#ffd76b">{t("store.seasonal.new", "Novo")}</SeasonalChip>}
            <SeasonalChip color="#ff8a3d">{t("store.seasonal.exclusive", "Exclusivo")}</SeasonalChip>
          </div>

          <div
            className="relative flex h-[86px] w-[86px] items-center justify-center rounded-full"
            style={{ background: c.bg, boxShadow: `0 0 24px -8px ${c.glow}` }}
          >
            <BreathingGlow color={c.glow} size={96} />
            <div className="relative z-10 flex items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-white/10" style={{ width: 64, height: 64 }}>
              <FramePreview imageUrl={item.imageUrl} rarity={rarityOf(item.rarity)} size={64} frameScale={FRAME_ASSETS[item.id]?.frameScale} premium={item.isPremiumOnly} className="relative" />
            </div>
            {justPurchased && (
              <motion.div
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="absolute -right-1 -top-1 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--green)]"
              >
                <Check size={13} className="text-black" strokeWidth={3} />
              </motion.div>
            )}
          </div>

          <span className="relative text-xs text-[var(--text-secondary)]">{item.name}</span>

          <span
            className="relative rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{ background: c.bg, color: c.border, border: `1px solid ${c.border}33` }}
            data-rarity={rarityOf(item.rarity)}
          >
            {t(`store.rarity.${rarityOf(item.rarity)}`, c.label)}
          </span>

          {error && (
            <motion.span
              initial={{ opacity: 0, y: -4, x: 0 }}
              animate={{ opacity: 1, y: 0, x: [0, -5, 5, -5, 5, 0] }}
              transition={{ duration: 0.45 }}
              className="relative flex w-full items-center justify-center gap-1 rounded-md bg-red-500/10 px-2 py-1 text-center text-[9px] text-red-300"
            >
              <AlertCircle size={9} /> {error}
            </motion.span>
          )}

          <div className="relative mt-auto w-full" onClick={(e) => e.stopPropagation()}>
            {item.equipped ? (
              <PriceButton
                price={item.price}
                state="equipped"
                onClick={onUnequip}
                itemName={item.name}
                disabled={!!processing}
                loading={isProcessing}
              />
            ) : item.owned ? (
              <PriceButton price={item.price} state="owned" onClick={() => {}} itemName={item.name} />
            ) : !seasonActive ? (
              <span className="flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] py-2 text-[10px] font-medium text-[var(--text-faint)]">
                <Timer size={11} /> {returnLabel}
              </span>
            ) : (
              <PriceButton
                price={item.price}
                state={isProcessing ? "loading" : balance < item.price ? "unaffordable" : "affordable"}
                onClick={onBuy}
                itemName={item.name}
                balance={balance}
                disabled={!!processing}
                preview={<FramePreview imageUrl={item.imageUrl} rarity={rarityOf(item.rarity)} size={48} frameScale={FRAME_ASSETS[item.id]?.frameScale} premium={item.isPremiumOnly} />}
              />
            )}
          </div>
        </motion.div>
      </TiltCard>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function LojaPage() {
  const { user, loading: authLoading } = useAuthRedirect({ ifGuest: "/" });
  const { t } = useLanguage();
  const {
    photoUrl: profilePhotoUrl,
    displayName: profileDisplayName,
    updateEquippedDecorationId,
  } = useProfile();
  const [store, setStore] = useState<{
    items: StoreItem[];
    balance: number;
    banner: { hasCustomBanner: boolean; bannerImageUrl: string | null; unlocked: boolean };
    shieldCount: number;
    maxShieldSlots?: number;
    maxXpBoostSlots?: number;
    xpBoostQuantity: number;
    xpBoost: ActiveXPBoost | null;
    ownedAuras?: string[];
    seasonalAuraIds?: string[];
    season?: { id: string; name: string; endsAt: string } | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [processing, setProcessing] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<StoreItem | null>(null);
  const [feedback, setFeedback] = useState("");
  const [cardError, setCardError] = useState<{ id: string; message: string } | null>(null);
  const [justPurchased, setJustPurchased] = useState<string | null>(null);
  const [xpCelebration, setXpCelebration] = useState<{ expiresAt: string; extended: boolean } | null>(null);
  const [boostNow, setBoostNow] = useState(0);
  const bannerFileRef = useRef<HTMLInputElement>(null);
  const xpBoostUseLockRef = useRef(false);
  const coinBoostUseLockRef = useRef(false);
  const [coinBoost, setCoinBoost] = useState<CoinBoostStoreStatus | null>(null);
  const [coinBoostNow, setCoinBoostNow] = useState(0);
  const [storeNow, setStoreNow] = useState(() => Date.now());
  const reduced = useReducedMotion();
  const [ownedAuras, setOwnedAuras] = useState<string[]>(["flame", "water"]);
  const { notifyReward } = useRewardNotifications();
  const [equippedShieldIconUrl, setEquippedShieldIconUrl] = useState<string | null>(null);
  const [seasonalSeen, setSeasonalSeen] = useState<Set<string>>(new Set());
  const { calendarSeason, endsAt: ctxSeasonEndsAt } = useSeason();

  // Visiting the store (sidebar click or direct URL) permanently dismisses
  // the "Novidades sazonais" dot in the navigation.
  useEffect(() => {
    markStoreSeen();
  }, []);

  // Animated header balance
  const animatedBalance = useAnimatedNumber(store?.balance ?? 0);

  function flash(msg: string) {
    setFeedback(msg);
    setTimeout(() => setFeedback(""), 2000);
  }

  function clearCardError() {
    setCardError(null);
  }

  function markJustPurchased(id: string) {
    setJustPurchased(id);
    setTimeout(() => setJustPurchased((cur) => (cur === id ? null : cur)), 1400);
  }

  async function loadStore() {
    try {
      // Each endpoint is independent: a failure in an optional panel must
      // never block the store itself, and every outcome must end loading.
      const [storeResult, boostResult, shieldResult, coinBoostResult] = await Promise.allSettled([
        api.getStore(),
        api.getXpBoost(),
        api.getStreakShieldDesigns(),
        api.getCoinBoost(),
      ]);

      if (storeResult.status === "rejected") {
        setError(t("store.errors.load", "Não foi possível carregar a loja."));
        return;
      }

      const data = storeResult.value;
      const boost = boostResult.status === "fulfilled"
        ? boostResult.value
        : { quantity: 0, itemType: "xp_boost_2x", boost: null as ActiveXPBoost | null, maxSlots: undefined as number | undefined };
      const shieldDesignData = shieldResult.status === "fulfilled"
        ? shieldResult.value
        : { designs: [], owned: [], equipped: null };

      const partialFailures: string[] = [];
      if (boostResult.status === "rejected") {
        partialFailures.push(t("store.errors.xpBoostLoad", "Não foi possível carregar a poção de XP."));
      }
      if (shieldResult.status === "rejected") {
        partialFailures.push(t("store.errors.shieldLoad", "Não foi possível carregar os escudos."));
      }
      if (coinBoostResult.status === "rejected") {
        partialFailures.push(t("store.errors.coinBoostLoad", "Não foi possível carregar a poção de moedas."));
      }
      setError(partialFailures.join(" "));

      setStore({
        ...data,
        xpBoostQuantity: boost.quantity,
        xpBoost: boost.boost,
        maxXpBoostSlots: boost.maxSlots ?? data.maxXpBoostSlots,
      });
      if (data.ownedAuras) setOwnedAuras(data.ownedAuras);
      setSeasonalSeen(getSeasonalSeen());
      const equippedIcon = shieldDesignData?.equipped
        ? shieldDesignData.designs.find((d) => d.id === shieldDesignData.equipped)?.iconUrl ?? null
        : null;
      setEquippedShieldIconUrl(equippedIcon);
      setCoinBoost(coinBoostResult.status === "fulfilled" ? coinBoostResult.value : null);
    } catch {
      setError(t("store.errors.load", "Não foi possível carregar a loja."));
    } finally {
      setLoading(false);
    }
  }

  function retryFetchStore() {
    setLoading(true);
    setError("");
    void loadStore();
  }

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => { void loadStore(); }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  useEffect(() => {
    const onCoinBalance = (event: Event) => {
      const balance = (event as CustomEvent<{ balance?: number }>).detail?.balance;
      if (typeof balance !== "number") return;
      setStore((current) => current ? { ...current, balance } : current);
    };
    const onXpBoostInventory = (event: Event) => {
      const detail = (event as CustomEvent<{
        quantity?: number;
        boost?: ActiveXPBoost | null;
      }>).detail;
      if (typeof detail?.quantity !== "number" || detail.quantity < 0) return;
      const quantity = detail.quantity;
      setStore((current) => {
        if (!current) return current;
        return {
          ...current,
          xpBoostQuantity: quantity,
          ...(Object.prototype.hasOwnProperty.call(detail, "boost") ? { xpBoost: detail.boost ?? null } : {}),
        };
      });
    };
    window.addEventListener(COIN_BALANCE_EVENT, onCoinBalance);
    window.addEventListener(XP_BOOST_INVENTORY_EVENT, onXpBoostInventory);
    return () => {
      window.removeEventListener(COIN_BALANCE_EVENT, onCoinBalance);
      window.removeEventListener(XP_BOOST_INVENTORY_EVENT, onXpBoostInventory);
    };
  }, []);

  // Re-enable "Usar poção" when the 60-minute timer ends, without a page refresh.
  useEffect(() => {
    const expiresAt = store?.xpBoost?.expiresAt;
    if (!expiresAt) {
      xpBoostUseLockRef.current = false;
      return;
    }

    const remainingMs = new Date(expiresAt).getTime() - Date.now();
    const timeout = setTimeout(() => {
      xpBoostUseLockRef.current = false;
      setStore((s) => (s?.xpBoost ? { ...s, xpBoost: null } : s));
    }, Math.max(0, remainingMs));
    const tick = () => setBoostNow(Date.now());
    const initialTick = setTimeout(tick, 0);
    const interval = setInterval(tick, 1000);

    return () => {
      clearTimeout(timeout);
      clearTimeout(initialTick);
      clearInterval(interval);
    };
  }, [store?.xpBoost?.expiresAt]);

  const boostRemaining = !store?.xpBoost?.expiresAt || boostNow === 0
    ? 0
    : Math.max(0, Math.floor((new Date(store.xpBoost.expiresAt).getTime() - boostNow) / 1000));

  // Store-wide 1s tick so season-boundary memos (early access, next event)
  // re-evaluate as time crosses window edges.
  useEffect(() => {
    const id = window.setInterval(() => setStoreNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Same live countdown for the coin potion's active boost.
  useEffect(() => {
    const expiresAt = coinBoost?.boost?.expiresAt;
    if (!expiresAt) {
      coinBoostUseLockRef.current = false;
      return;
    }
    const remainingMs = new Date(expiresAt).getTime() - Date.now();
    const timeout = setTimeout(() => {
      coinBoostUseLockRef.current = false;
      setCoinBoost((s) => (s?.boost ? { ...s, boost: null } : s));
    }, Math.max(0, remainingMs));
    const tick = () => setCoinBoostNow(Date.now());
    const initialTick = setTimeout(tick, 0);
    const interval = setInterval(tick, 1000);
    return () => {
      clearTimeout(timeout);
      clearTimeout(initialTick);
      clearInterval(interval);
    };
  }, [coinBoost?.boost?.expiresAt]);

  // ── Edição Limitada: which season the section shows ──
  // Hooks must run before the loading early-return below. Active season wins.
  // Off-season, the section only appears when the user owns items of a season
  // (so they can still equip them) — it then shows that season in
  // "Volta em …" mode with purchases disabled.
  const storeItems = store?.items ?? EMPTY_STORE_ITEMS;
  const ownedItemIds = useMemo(
    () => [...storeItems.filter((item) => item.owned).map((item) => item.id), ...ownedAuras],
    [storeItems, ownedAuras],
  );
  const ownedSeasonIds = useMemo(() => {
    const ids = new Set<string>();
    for (const it of storeItems) {
      if (it.isSeasonal && isOwned(it.id, ownedItemIds) && it.seasonId) ids.add(it.seasonId);
    }
    for (const auraId of ownedAuras) {
      const sid = getSeasonalAura(auraId)?.seasonId;
      if (sid) ids.add(sid);
    }
    return ids;
  }, [storeItems, ownedAuras, ownedItemIds]);

  // Premium early access: 72h before an event starts, Premium users can see
  // and buy that event's items. Driven entirely by the shared season windows.
  const isPremiumUser = coinBoost?.isPremium === true;
  const earlyAccessSeason = useMemo<SeasonDef | null>(() => {
    if (!isPremiumUser || calendarSeason) return null;
    const nowMs = Date.now();
    return SEASONS.find((season) => {
      const earlyStart = getPremiumEarlyAccessStart(season, new Date(nowMs)).getTime();
      return nowMs >= earlyStart && nowMs < earlyStart + 72 * 60 * 60 * 1000;
    }) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPremiumUser, calendarSeason, storeNow]);
  const earlyAccessActive = !!earlyAccessSeason && !calendarSeason;

  // Next limited event on the calendar — drives the coin potion card even
  // when no seasonal section is rendered (gap between events).
  const nextEventSeason = useMemo<SeasonDef | null>(() => {
    const nowMs = Date.now();
    const upcoming = SEASONS
      .map((season) => ({ season, start: getNextSeasonStart(season, new Date(nowMs)).getTime() }))
      .filter((entry) => entry.start > nowMs)
      .sort((a, b) => a.start - b.start);
    return upcoming[0]?.season ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeNow]);

  const displaySeason = useMemo<SeasonDef | null>(() => {
    // Purchasability follows the calendar window, not the user's theme
    // choice — Premium users on the Prime theme must still see the active
    // season's items as buyable.
    if (calendarSeason) return calendarSeason;
    if (earlyAccessSeason) return earlyAccessSeason;
    const owned = SEASONS.filter((s) => ownedSeasonIds.has(s.id));
    if (!owned.length) return null;
    return owned.reduce((a, b) =>
      getNextSeasonStart(a).getTime() <= getNextSeasonStart(b).getTime() ? a : b,
    );
  }, [calendarSeason, earlyAccessSeason, ownedSeasonIds]);

  // Prefer the server-validated end instant from /api/store; fall back to the
  // client-side season clock (same SP window math, used only for display).
  const seasonEndsAt = store?.season?.endsAt
    ? new Date(store.season.endsAt)
    : displaySeason
      ? getSeasonEndDate(displaySeason)
      : ctxSeasonEndsAt;
  const seasonCountdown = useSeasonCountdown(seasonEndsAt);
  const seasonPurchasable =
    !!displaySeason &&
    !seasonCountdown.expired &&
    (calendarSeason?.id === displaySeason.id ||
      (earlyAccessActive && earlyAccessSeason?.id === displaySeason.id));
  const nextEventStartsAt = nextEventSeason && (!displaySeason || !seasonPurchasable)
    ? getNextSeasonStart(nextEventSeason)
    : null;
  const nextEventCountdown = useSeasonCountdown(nextEventStartsAt);
  const earlyAccessStartsAt = earlyAccessActive && displaySeason
    ? getNextSeasonStart(displaySeason)
    : null;
  const earlyAccessCountdown = useSeasonCountdown(earlyAccessStartsAt);
  const seasonalReturnLabel = displaySeason
    ? earlyAccessActive
      ? `${t("store.seasonal.startsIn", "Começa em")} ${formatSeasonMonthYear(getNextSeasonStart(displaySeason))}`
      : `${t("store.seasonal.returnsIn", "Volta em")} ${formatSeasonMonthYear(getNextSeasonStart(displaySeason))}`
    : "";
  // Server-filtered: out-of-season unowned seasonal frames never reach the
  // client. The owned/purchasable guard is a defensive fallback.
  const seasonalFrames = useMemo(
    () => (displaySeason
      ? storeItems.filter((it) => it.seasonId === displaySeason.id && (isOwned(it.id, ownedItemIds) || seasonPurchasable))
      : []),
    [storeItems, displaySeason, seasonPurchasable, ownedItemIds],
  );
  // Seasonal auras are a static client catalog — visibility comes from the
  // server-computed `seasonalAuraIds` (active season + owned), with a
  // client-side fallback for older cached responses.
  const serverSeasonalAuraIds = store?.seasonalAuraIds;
  const seasonalAuras = useMemo(
    () => (displaySeason
      ? SEASONAL_AURAS.filter((a) => {
          if (a.seasonId !== displaySeason.id) return false;
          if (serverSeasonalAuraIds) return serverSeasonalAuraIds.includes(a.id);
          return seasonPurchasable || isOwned(a.id, ownedItemIds);
        })
      : []),
    [displaySeason, serverSeasonalAuraIds, seasonPurchasable, ownedItemIds],
  );
  const hasSeasonalItems = seasonalAuras.length + seasonalFrames.length > 0;
  // Regular sections hide seasonal items the user doesn't own; owned seasonal
  // frames/auras stay visible year-round so they remain equippable.
  const regularFrames = useMemo(
    () => storeItems.filter((it) => !isPremiumFrameId(it.id) && (!it.isSeasonal || isOwned(it.id, ownedItemIds))),
    [storeItems, ownedItemIds],
  );
  const premiumFrames = useMemo(
    () => storeItems
      .filter((it) => PREMIUM_FRAME_IDS.includes(it.id as (typeof PREMIUM_FRAME_IDS)[number]))
      .map((item) => ({ ...item, imageUrl: FRAME_ASSETS[item.id]?.imageUrl ?? item.imageUrl })),
    [storeItems],
  );
  const regularAuraTypes = useMemo(
    () => ENERGY_TYPES.filter((t) => !PREMIUM_AURA_TYPES.some((premiumType) => premiumType === t) && (!isSeasonalAuraId(t) || isOwned(t, ownedItemIds))),
    [ownedItemIds],
  );

  // Deep-link para uma seção (ex.: "?section=auras" ao tocar numa aura
  // bloqueada no seletor de energia). Roda assim que a loja carrega, já que
  // as seções só existem após o `store` ser resolvido.
  const hasScrolledToSectionRef = useRef(false);
  useEffect(() => {
    if (!store || hasScrolledToSectionRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("section") !== "auras") return;
    hasScrolledToSectionRef.current = true;
    const target = document.getElementById("loja-auras");
    if (target) {
      requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }, [store]);

  // Deep-link "#coin-boost-card" (header coins pill → "Go to Store"). The
  // card only exists after the store payload resolves, so the browser's
  // native hash jump fires too early — scroll once it is actually mounted,
  // and again if the hash arrives while already on this page.
  useEffect(() => {
    if (!store || typeof window === "undefined") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const tryScroll = () => {
      if (cancelled) return;
      if (window.location.hash !== "#coin-boost-card") return;
      const target = document.getElementById("coin-boost-card");
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (attempts < 20) {
        attempts += 1;
        timer = setTimeout(tryScroll, 100);
      }
    };
    tryScroll();
    window.addEventListener("hashchange", tryScroll);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", tryScroll);
      if (timer) clearTimeout(timer);
    };
  }, [store]);

  if (authLoading || loading) {
    return (
      <AppShell>
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
        </div>
      </AppShell>
    );
  }

  if (!store) {
    return (
      <AppShell>
        <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
          <div className="mx-auto max-w-3xl">
            <Header eyebrow={t("store.eyebrow", "PERSONALIZAÇÃO")} title={t("store.title", "Loja")} />
            <div className="glass-card flex flex-col items-center gap-4 border border-[var(--red)]/20 px-6 py-10 text-center">
              <AlertCircle size={24} className="text-[var(--red)]" />
              <p role="alert" className="text-sm text-[var(--red)]">
                {error || t("store.errors.load", "Não foi possível carregar a loja.")}
              </p>
              <button
                type="button"
                onClick={retryFetchStore}
                className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-2 text-sm font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/20"
              >
                {t("common.retry", "Tentar novamente")}
              </button>
            </div>
          </div>
        </main>
      </AppShell>
    );
  }

  /* ─── Actions ─────────────────────────────────────────────── */

  // Server-authoritative balance: update local store + publish to header pill
  // and any other balance display immediately from the server response.
  function applyServerBalance(balance: number) {
    setStore((s) => (s ? { ...s, balance } : s));
    publishCoinBalance(balance);
  }

  // Part 5b reward notification: "Item comprado" card.
  function notifyItemPurchased(itemName: string, price: number) {
    notifyReward({
      type: "achievement",
      title: t("store.notifications.itemPurchased", "Item comprado"),
      subtitle: `${itemName} · −${formatCoins(price)} moedas`,
      amount: 0,
    });
  }

  async function handleBuyDecoration(id: string) {
    setProcessing(id);
    setCardError(null);
    try {
      const purchased = store?.items.find((it) => it.id === id);
      const { balance } = await api.purchaseDecoration(id);
      applyServerBalance(balance);
      setStore((s) => (s ? { ...s, items: s.items.map((it) => (it.id === id ? { ...it, owned: true } : it)) } : s));
      markJustPurchased(id);
      trackEvent("store_item_bought", { itemType: "decoration", itemId: id, price: purchased?.price ?? 0 });
      notifyItemPurchased(purchased?.name ?? t("store.items.item", "Item"), purchased?.price ?? 0);
      flash(t("store.toasts.purchased", "Compra realizada!"));
    } catch (e) {
      setCardError({ id, message: e instanceof Error ? e.message : t("store.errors.buyDecoration", "Erro ao comprar decoração.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleEquipDecoration(id: string) {
    setProcessing(id);
    setCardError(null);
    try {
      await api.equipDecoration(id);
      setStore((s) =>
        s ? { ...s, items: s.items.map((it) => ({ ...it, equipped: it.id === id ? true : false })) } : s,
      );
      updateEquippedDecorationId(id);
      flash(t("store.toasts.equipped", "Equipado!"));
    } catch (e) {
      setCardError({ id, message: e instanceof Error ? e.message : t("store.errors.equipDecoration", "Erro ao equipar decoração.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleUnequipDecoration() {
    if (!store) return;
    const equipped = store.items.find((it) => it.equipped);
    if (!equipped) return;
    setProcessing(equipped.id);
    setCardError(null);
    try {
      await api.equipDecoration(null);
      setStore((s) => (s ? { ...s, items: s.items.map((it) => ({ ...it, equipped: false })) } : s));
      updateEquippedDecorationId(null);
      flash(t("store.toasts.unequipped", "Desquipado!"));
    } catch (e) {
      setCardError({ id: equipped.id, message: e instanceof Error ? e.message : t("store.errors.unequipDecoration", "Erro ao desquipar decoração.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleUnlockBanner() {
    setProcessing("banner-unlock");
    setCardError(null);
    try {
      const { balance } = await api.unlockBanner();
      applyServerBalance(balance);
      setStore((s) => (s ? { ...s, banner: { ...s.banner, unlocked: true } } : s));
      trackEvent("store_item_bought", { itemType: "banner", price: 1500 });
      notifyItemPurchased(t("store.items.profileBanner", "Banner de perfil"), 1500);
      flash(t("store.toasts.bannerUnlocked", "Banner desbloqueado!"));
    } catch (e) {
      setCardError({ id: "banner", message: e instanceof Error ? e.message : t("store.errors.unlockBanner", "Erro ao desbloquear banner.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleBannerUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      setCardError({ id: "banner", message: t("store.errors.imageTooBig", "Escolha uma imagem de até 5 MB.") });
      return;
    }
    setProcessing("banner-upload");
    setCardError(null);
    try {
      const { secureUrl } = await uploadToCloudinary(file);
      await api.updateBannerImage(secureUrl);
      setStore((s) => (s ? { ...s, banner: { ...s.banner, bannerImageUrl: secureUrl, hasCustomBanner: true } } : s));
      flash(t("store.toasts.bannerUpdated", "Banner atualizado!"));
    } catch {
      setCardError({ id: "banner", message: t("store.errors.bannerUpload", "Erro ao enviar banner.") });
    } finally {
      setProcessing(null);
      if (bannerFileRef.current) bannerFileRef.current.value = "";
    }
  }

  async function handleBuyAura(type: string) {
    setProcessing(`aura-${type}`);
    setCardError(null);
    try {
      const info = AURA_DEFS[type as EnergyType];
      const seasonal = getSeasonalAura(type);
      const { balance } = await api.purchaseAura(type);
      applyServerBalance(balance);
      setOwnedAuras((prev) => [...prev, type]);
      markJustPurchased(type);
      trackEvent("store_item_bought", { itemType: "aura", itemId: type, price: info?.price ?? seasonal?.price ?? 0 });
      notifyItemPurchased(info?.label ?? seasonal?.name ?? type, info?.price ?? seasonal?.price ?? 0);
      flash(`${ENERGY_CONFIGS[type as EnergyType]?.label ?? type} comprado!`);
    } catch (e) {
      setCardError({ id: `aura-${type}`, message: e instanceof Error ? e.message : t("store.errors.buyAura", "Erro ao comprar energia.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleBuyShield() {
    setProcessing("shield-buy");
    setCardError(null);
    try {
      const { balance, shieldCount } = await api.purchaseShield();
      applyServerBalance(balance);
      setStore((s) => (s ? { ...s, shieldCount } : s));
      trackEvent("store_item_bought", { itemType: "shield", price: SHIELD_COST });
      notifyItemPurchased(t("store.items.streakShield", "Escudo de streak"), SHIELD_COST);
      flash(t("store.toasts.shieldPurchased", "Escudo comprado!"));
    } catch (e) {
      setCardError({ id: "shield", message: e instanceof Error ? e.message : t("store.errors.buyShield", "Erro ao comprar escudo.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleBuyXpBoost() {
    setProcessing("xp-boost-buy");
    setCardError(null);
    try {
      const { balance, quantity } = await api.purchaseXpBoost();
      applyServerBalance(balance);
      setStore((s) => (s ? { ...s, xpBoostQuantity: quantity } : s));
      trackEvent("store_item_bought", { itemType: "xp_boost", price: XP_BOOST_ITEM.price });
      notifyItemPurchased(XP_BOOST_ITEM.name, XP_BOOST_ITEM.price);
      flash(t("store.toasts.xpBoostPurchased", "Poção de XP Duplo comprada!"));
    } catch (e) {
      setCardError({ id: "xp-boost", message: e instanceof Error ? e.message : t("store.errors.buyXpBoost", "Erro ao comprar poção.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleUseXpBoost() {
    // Ref lock first: setState is async, so a same-tick double-click would both
    // see processing === null and fire two activations without this.
    if (xpBoostUseLockRef.current) return;
    if (!store || isXpBoostActive(store.xpBoost) || store.xpBoostQuantity <= 0) return;

    xpBoostUseLockRef.current = true;
    setProcessing("xp-boost-use");
    setCardError(null);
    try {
      const { boost, quantity } = await api.activateXpBoost();
      setStore((s) => (s ? { ...s, xpBoostQuantity: quantity, xpBoost: boost } : s));
      setXpCelebration({ expiresAt: boost.expiresAt, extended: false });
    } catch (e) {
      xpBoostUseLockRef.current = false;
      setCardError({ id: "xp-boost", message: e instanceof Error ? e.message : t("store.errors.useXpBoost", "Erro ao usar poção.") });
    } finally {
      setProcessing(null);
    }
  }

  async function handleBuyCoinBoost() {
    setProcessing("coin-boost-buy");
    setCardError(null);
    try {
      const { balance, quantity } = await api.purchaseCoinBoost();
      applyServerBalance(balance);
      setCoinBoost((s) => (s ? { ...s, quantity } : s));
      trackEvent("store_item_bought", { itemType: "coin_boost", price: COIN_BOOST_ITEM.price });
      notifyItemPurchased(t("store.coinBoost.name", COIN_BOOST_ITEM.name), COIN_BOOST_ITEM.price);
      flash(t("store.toasts.coinBoostPurchased", "Poção de Moedas em Dobro comprada!"));
    } catch (e) {
      // Server errors arrive in Portuguese; map by status to translated
      // copy instead of surfacing the raw server message.
      const status = (e as { status?: number }).status;
      const message =
        status === 409
          ? t("store.coinBoost.inventoryFull", "Inventário cheio")
          : status === 403
            ? t("store.coinBoost.purchaseEventOnly", "Esta poção só é vendida durante eventos limitados — usuários Premium a partir de 72 horas antes.")
            : status === 400
              ? t("store.coinBoost.insufficientCoins", "Moedas insuficientes.")
              : t("store.errors.buyCoinBoost", "Erro ao comprar poção de moedas.");
      setCardError({ id: "coin-boost", message });
    } finally {
      setProcessing(null);
    }
  }

  async function handleUseCoinBoost() {
    if (coinBoostUseLockRef.current) return;
    if (!coinBoost || isCoinBoostActive(coinBoost.boost) || coinBoost.quantity <= 0) return;

    coinBoostUseLockRef.current = true;
    setProcessing("coin-boost-use");
    setCardError(null);
    try {
      const { boost, quantity } = await api.activateCoinBoost();
      // Effective multiplier recomputed from the server-provided Premium
      // flag so Premium + potion displays 4x, not the stale pre-activation 2x.
      setCoinBoost((s) =>
        s ? { ...s, quantity, boost, multiplier: resolveCoinMultiplier(s.isPremium, true) } : s,
      );
    } catch (e) {
      coinBoostUseLockRef.current = false;
      const status = (e as { status?: number }).status;
      const serverMessage = e instanceof Error ? e.message : "";
      const message = /possui|no potion/i.test(serverMessage)
        ? t("store.coinBoost.noPotions", "Você não possui poções para ativar.")
        : status === 409 || /ativa|already active/i.test(serverMessage)
          ? t("store.coinBoost.alreadyActive", "Poção já ativa")
          : t("store.errors.useCoinBoost", "Erro ao usar poção de moedas.");
      setCardError({ id: "coin-boost", message });
    } finally {
      setProcessing(null);
    }
  }

  /* ─── Derived ─────────────────────────────────────────────── */

  const equippedItem = store.items.find((it) => it.equipped);
  const xpBoostActive = isXpBoostActive(store.xpBoost);
  const xpBoostUseDisabled =
    xpBoostActive || store.xpBoostQuantity <= 0 || processing === "xp-boost-use";

  const coinBoostActive = isCoinBoostActive(coinBoost?.boost);
  const coinBoostRemaining = !coinBoost?.boost?.expiresAt || coinBoostNow === 0
    ? 0
    : Math.max(0, Math.floor((new Date(coinBoost.boost.expiresAt).getTime() - coinBoostNow) / 1000));
  const coinBoostUseDisabled =
    coinBoostActive || (coinBoost?.quantity ?? 0) <= 0 || processing === "coin-boost-use";

  /* ─── Poção de Moedas em Dobro (event item) ────────────────── */
  const coinBoostCard = (
    <div id="coin-boost-card" className="relative mb-5 overflow-hidden rounded-2xl border p-4"
      style={{
        borderColor: `${COIN_BOOST_ITEM.accent}33`,
        background: `linear-gradient(135deg, ${COIN_BOOST_ITEM.accent}0d, transparent 60%)`,
      }}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]"
          style={{ boxShadow: `0 0 24px -6px ${COIN_BOOST_ITEM.glow}` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={COIN_BOOST_ITEM.iconPath} alt={t("store.coinBoost.name", COIN_BOOST_ITEM.name)} className="h-12 w-12 object-contain" />
          {coinBoostActive && (
            <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#ffd76b] text-[10px] font-black text-black">{coinBoost?.multiplier ?? 2}x</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold text-white">{t("store.coinBoost.name", COIN_BOOST_ITEM.name)}</p>
            {coinBoost?.event && (
              <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{ background: `${COIN_BOOST_ITEM.accent}1a`, color: COIN_BOOST_ITEM.accent, border: `1px solid ${COIN_BOOST_ITEM.accent}44` }}>
                {t("store.coinBoost.eventItem", "Item de evento")} · {coinBoost.event.name}
              </span>
            )}
            {isPremiumUser && (
              <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{ background: "rgba(230,180,80,0.14)", color: "#e6b450", border: "1px solid rgba(230,180,80,0.4)" }}>
                <PremiumIcon size={11} alt="" /> {t("store.coinBoost.premiumPermanent", "2x permanente no Premium")}{isPremiumUser ? ` · ${t("store.coinBoost.premiumStacks", "até 4x com poção")}` : ""}
              </span>
            )}
            {coinBoostActive && (
              <motion.span
                animate={{ opacity: [0.7, 1, 0.7] }}
                transition={{ duration: 2, repeat: Infinity }}
                className="flex items-center gap-1 rounded-full border border-[#ffd76b]/40 bg-[#ffd76b]/10 px-2 py-0.5 text-[10px] font-semibold text-[#ffd76b]"
              >
                {coinBoost?.multiplier ?? 2}x {t("store.coinBoost.active", "moedas ativas")}
                {coinBoostRemaining > 0 && (
                  <span className="font-mono font-medium text-[#ffd76b]/80">· {formatRemaining(coinBoostRemaining)}</span>
                )}
              </motion.span>
            )}
          </div>
          <p className="mb-2 text-xs text-[var(--text-muted)]">{t("store.coinBoost.description", COIN_BOOST_ITEM.description)}</p>

          {cardError?.id === "coin-boost" && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-3 flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              <AlertCircle size={12} /> {cardError.message}
            </motion.p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {/* Owned potions stay usable after the event ends — only the
                Buy button is season-gated, never Activate. */}
            {(coinBoost?.purchasable || (coinBoost?.quantity ?? 0) > 0 || coinBoostActive) && (
              <button
                onClick={handleUseCoinBoost}
                disabled={coinBoostUseDisabled}
                title={coinBoostActive ? t("store.coinBoost.alreadyActive", "Poção já ativa") : undefined}
                className="flex items-center justify-center gap-2 rounded-xl bg-[#ffd76b]/20 px-4 py-2.5 text-xs font-semibold text-[#ffd76b] transition hover:bg-[#ffd76b]/30 disabled:opacity-40"
              >
                {processing === "coin-boost-use" ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : coinBoostActive ? (
                  <>{t("store.coinBoost.alreadyActive", "Poção já ativa")}</>
                ) : (
                  <>{t("store.coinBoost.use", "Usar poção")}</>
                )}
              </button>
            )}
            {coinBoost?.purchasable ? (
              (coinBoost?.quantity ?? 0) >= (coinBoost?.maxHeld ?? 1) ? (
                <span className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs font-semibold text-[var(--text-faint)]">
                  <Lock size={13} /> {t("store.coinBoost.inventoryFull", "Inventário cheio")} ({coinBoost?.quantity}/{coinBoost?.maxHeld ?? 1})
                </span>
              ) : (
                <div className="min-w-0 flex-1 sm:max-w-[220px]">
                  <PriceButton
                    price={COIN_BOOST_ITEM.price}
                    state={
                      processing === "coin-boost-buy"
                        ? "loading"
                        : (store?.balance ?? 0) < COIN_BOOST_ITEM.price
                          ? "unaffordable"
                          : "affordable"
                    }
                    onClick={handleBuyCoinBoost}
                    itemName={t("store.coinBoost.name", COIN_BOOST_ITEM.name)}
                    balance={store?.balance ?? 0}
                    disabled={!!processing}
                    preview={
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={COIN_BOOST_ITEM.iconPath} alt="" className="h-10 w-10 object-contain" />
                    }
                  />
                </div>
              )
            ) : (
              <span className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs font-semibold text-[var(--text-faint)]">
                <Lock size={13} />
                {nextEventCountdown.text
                  ? `${t("store.coinBoost.nextEvent", "Próximo evento")}: ${coinBoost?.event?.name ?? nextEventSeason?.name ?? ""} · ${nextEventCountdown.text}`
                  : t("store.coinBoost.eventOnly", "Disponível apenas durante eventos sazonais")}
              </span>
            )}
            <span className="text-[11px] text-[var(--text-faint)]">
              {t("store.coinBoost.youHave", "Você possui:")} <strong className="text-[#ffd76b]">{coinBoost?.quantity ?? 0} / {coinBoost?.maxHeld ?? 1}</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  /* ─── Render ──────────────────────────────────────────────── */

  return (
    <AppShell>
      <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-3xl">
          <Header eyebrow={t("store.eyebrow", "PERSONALIZAÇÃO")} title={t("store.title", "Loja")} />

          {/* ─── Coin Balance ────────────────────────────────── */}
          <div className="mb-7 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-yellow-500/20 ring-1 ring-yellow-500/30">
              <CoinIcon size={24} />
            </div>
            <span className="font-display text-3xl text-yellow-400">
              {formatCoins(animatedBalance)}
            </span>
            <span className="text-sm text-[var(--text-muted)]">{t("store.coins", "moedas")}</span>
            {feedback && (
              <motion.span
                key={feedback}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                className="ml-2 text-xs font-medium text-[var(--green)]"
              >
                {feedback}
              </motion.span>
            )}
          </div>

          {/* ─── Error Banner ───────────────────────────────── */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-6 flex items-center gap-2 rounded-xl border border-[var(--red)]/20 bg-[var(--red-bg)] px-4 py-3 text-sm text-[var(--red)]"
            >
              <X size={14} className="cursor-pointer" onClick={() => setError("")} />
              {error}
            </motion.div>
          )}

          {/* ─── Premium collection ────────────────────────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="glass-card mb-8 relative overflow-hidden border border-fuchsia-300/20 p-6 backdrop-blur-xl sm:p-8"
            style={{ boxShadow: "0 0 42px -18px rgba(216,80,255,.42), 0 0 26px -18px rgba(30,220,255,.38)" }}
          >
            <div aria-hidden className="pointer-events-none absolute -top-16 left-1/2 h-40 w-80 -translate-x-1/2 rounded-full opacity-60" style={{ background: "radial-gradient(ellipse, rgba(216,80,255,.22), rgba(35,220,255,.12) 48%, transparent 72%)", filter: "blur(22px)" }} />
            <div className="relative mb-6 flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-fuchsia-300/20 bg-fuchsia-400/10 text-fuchsia-200 shadow-[0_0_18px_-4px_rgba(216,80,255,.8)]"><Sparkles size={14} /></span>
              <span className="text-xs font-semibold uppercase tracking-[0.18em] text-fuchsia-200">{t("store.premium.title", "PREMIUM")}</span>
              <span className="ml-1 h-px flex-1 bg-gradient-to-r from-fuchsia-300/40 via-cyan-300/20 to-transparent" />
            </div>

            <div className="relative mb-7">
              <SectionHeader icon={<Sparkles size={14} />} color="#e879f9" title={t("store.premium.energies", "Energies & Auras")} />
              <motion.div variants={reduced ? {} : stagger} initial="hidden" animate="visible" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {PREMIUM_AURA_TYPES.map((type) => (
                  <PremiumAuraCard
                    key={type}
                    auraId={type}
                    owned={ownedAuras.includes(type)}
                    error={cardError?.id === `aura-${type}` ? cardError.message : null}
                    justPurchased={justPurchased === type}
                    reduced={!!reduced}
                  />
                ))}
              </motion.div>
            </div>

            <div className="relative">
              <SectionHeader icon={<Frame size={14} />} color="#67e8f9" title={t("store.premium.frames", "Frames")} />
              <motion.div variants={reduced ? {} : stagger} initial="hidden" animate="visible" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {premiumFrames.map((item) => {
                  const nameKey = item.id === "frame_palm"
                    ? "store.premium.items.palmFrame"
                    : item.id === "frame_sunset"
                      ? "store.premium.items.sunFrame"
                      : "store.premium.items.hotelFrame";
                  const displayItem = { ...item, name: t(nameKey, item.name) };
                  return (
                    <StoreItemCard
                      key={item.id}
                      item={displayItem}
                      processing={processing}
                      error={cardError?.id === item.id ? cardError.message : null}
                      justPurchased={justPurchased === item.id}
                      reduced={!!reduced}
                      onBuy={() => handleBuyDecoration(item.id)}
                      onEquip={() => handleEquipDecoration(item.id)}
                      onUnequip={handleUnequipDecoration}
                      onSelect={() => { setSelectedItem(displayItem); clearCardError(); }}
                      balance={store.balance}
                    />
                  );
                })}
              </motion.div>
            </div>
          </motion.section>

          {/* ─── Section 0: Edição Limitada (seasonal) ────── */}
          {displaySeason && hasSeasonalItems && (
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="glass-card mb-8 relative overflow-hidden p-6 backdrop-blur-xl sm:p-8"
              style={
                seasonPurchasable && seasonCountdown.urgent
                  ? { borderColor: `${displaySeason.accent}66`, boxShadow: `0 0 40px -12px ${displaySeason.accent}55` }
                  : undefined
              }
            >
              <div
                aria-hidden
                className="pointer-events-none absolute -top-16 left-1/2 h-40 w-72 -translate-x-1/2 rounded-full opacity-50"
                style={{ background: `radial-gradient(ellipse, ${displaySeason.accent}33, transparent 70%)`, filter: "blur(20px)" }}
              />
              <div className="mb-5 flex flex-wrap items-center gap-3">
                <span
                  className="flex h-7 w-7 items-center justify-center rounded-lg"
                  style={{ background: `${displaySeason.accent}1a`, color: displaySeason.accent, boxShadow: `0 0 18px -4px ${displaySeason.accent}` }}
                >
                  <Sparkles size={14} />
                </span>
                <span
                  className="text-xs font-semibold uppercase tracking-[0.18em]"
                  style={{ color: displaySeason.accent }}
                >
                  {t("store.seasonal.title", "Edição Limitada")} · {displaySeason.name}
                </span>
                {earlyAccessActive && (
                  <span className="ml-auto flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold"
                    style={{ background: "rgba(230,180,80,0.14)", color: "#e6b450", border: "1px solid rgba(230,180,80,0.4)" }}>
                    <PremiumIcon size={12} alt="" /> {t("store.seasonal.earlyAccess", "Acesso antecipado Premium")}
                  </span>
                )}
                {seasonPurchasable ? (
                  earlyAccessActive ? (
                    <span
                      className="ml-auto flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-semibold"
                      style={{ background: `${displaySeason!.accent}14`, color: displaySeason!.accent, border: `1px solid ${displaySeason!.accent}44` }}
                    >
                      <Timer size={12} /> {t("store.seasonal.startsIn", "Começa em")} {earlyAccessCountdown.text}
                    </span>
                  ) : seasonCountdown.urgent ? (
                    <motion.span
                      animate={{ opacity: [1, 0.55, 1] }}
                      transition={{ duration: 1.2, repeat: Infinity }}
                      className={`${earlyAccessActive ? "" : "ml-auto "}flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold`}
                      style={{ background: "rgba(255,120,80,0.14)", color: "#ff8a5c", border: "1px solid rgba(255,138,61,0.4)" }}
                    >
                      <Timer size={12} /> {t("store.seasonal.lastHours", "Últimas horas!")} {seasonCountdown.text}
                    </motion.span>
                  ) : (
                    <span
                      className={`${earlyAccessActive ? "" : "ml-auto "}flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-semibold`}
                      style={{ background: `${displaySeason.accent}14`, color: displaySeason.accent, border: `1px solid ${displaySeason.accent}44` }}
                    >
                      <Timer size={12} /> {t("store.seasonal.endsIn", "Termina em")} {seasonCountdown.text}
                    </span>
                  )
                ) : (
                  <span className="ml-auto rounded-full px-3 py-1 text-[11px] font-semibold" style={{ background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", border: "1px solid rgba(255,255,255,0.1)" }}>
                    {seasonalReturnLabel}
                  </span>
                )}
              </div>

              {coinBoostCard}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {seasonalAuras.map((aura) => (
                  <SeasonalAuraCard
                    key={aura.id}
                    auraId={aura.id}
                    owned={isOwned(aura.id, ownedItemIds)}
                    seasonActive={seasonPurchasable}
                    returnLabel={seasonalReturnLabel}
                    isNew={!seasonalSeen.has(aura.id)}
                    processing={processing}
                    error={cardError?.id === `aura-${aura.id}` ? cardError.message : null}
                    justPurchased={justPurchased === aura.id}
                    reduced={!!reduced}
                    balance={store.balance}
                    onBuy={() => {
                      markSeasonalSeen(aura.id);
                      setSeasonalSeen(getSeasonalSeen());
                      handleBuyAura(aura.id);
                    }}
                  />
                ))}
                {seasonalFrames.map((item) => (
                  <SeasonalFrameCard
                    key={item.id}
                    item={item}
                    seasonActive={seasonPurchasable}
                    returnLabel={seasonalReturnLabel}
                    isNew={!seasonalSeen.has(item.id)}
                    processing={processing}
                    error={cardError?.id === item.id ? cardError.message : null}
                    justPurchased={justPurchased === item.id}
                    reduced={!!reduced}
                    balance={store.balance}
                    onBuy={() => {
                      markSeasonalSeen(item.id);
                      setSeasonalSeen(getSeasonalSeen());
                      handleBuyDecoration(item.id);
                    }}
                    onEquip={() => handleEquipDecoration(item.id)}
                    onUnequip={handleUnequipDecoration}
                    onSelect={() => {
                      markSeasonalSeen(item.id);
                      setSeasonalSeen(getSeasonalSeen());
                      setSelectedItem(item);
                      clearCardError();
                    }}
                  />
                ))}
              </div>
            </motion.section>
          )}

          {/* ─── Poção de Moedas em Dobro (sem seção sazonal visível) ─── */}
          {(!displaySeason || !hasSeasonalItems) && nextEventSeason && (
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="glass-card mb-8 relative overflow-hidden p-6 backdrop-blur-xl sm:p-8"
            >
              <SectionHeader icon={<FlaskConical size={14} />} color={COIN_BOOST_ITEM.accent} title={t("store.coinBoost.name", COIN_BOOST_ITEM.name)} delay={0.05} />
              {coinBoostCard}
            </motion.section>
          )}

          {/* ─── Section 1: Banners de Perfil ─────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="glass-card mb-8 relative overflow-hidden p-6 backdrop-blur-xl sm:p-8"
          >
            <div
              aria-hidden
              className="pointer-events-none absolute -top-16 left-1/2 h-40 w-72 -translate-x-1/2 rounded-full opacity-50"
              style={{ background: "radial-gradient(ellipse, rgba(113,212,255,.25), transparent 70%)", filter: "blur(20px)" }}
            />
            <SectionHeader icon={<ImageIcon size={14} />} color="#71d4ff" title={t("store.sections.banners", "Banners de Perfil")} delay={0.05} />

            <input ref={bannerFileRef} type="file" accept="image/*" onChange={handleBannerUpload} className="sr-only" />

            {!store.banner.unlocked ? (
              <>
                <div className="relative mb-4 aspect-[3/1] w-full overflow-hidden rounded-xl">
                  <div
                    className="flex h-full w-full items-center justify-center"
                    style={{
                      background: "linear-gradient(135deg, rgba(113,212,255,0.1), rgba(182,156,255,0.1), rgba(255,184,107,0.1))",
                      filter: "blur(8px)",
                    }}
                  >
                    <span className="text-xs text-white/20">???</span>
                  </div>
                </div>
                <p className="mb-4 text-sm text-[var(--text-muted)]">
                  {t("store.banner.unlockHint", "Desbloqueie um banner personalizado para seu perfil")}
                </p>

                {cardError?.id === "banner" && (
                  <motion.p
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-3 flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300"
                  >
                    <AlertCircle size={12} /> {cardError.message}
                  </motion.p>
                )}

                <PriceButton
                  price={1500}
                  state={
                    processing === "banner-unlock"
                      ? "loading"
                      : store.balance < 1500
                        ? "unaffordable"
                        : "affordable"
                  }
                  onClick={handleUnlockBanner}
                  itemName={t("store.items.profileBanner", "Banner de perfil")}
                  balance={store.balance}
                  disabled={!!processing}
                  preview={<ImageIcon size={24} className="text-[var(--accent)]" />}
                />
              </>
            ) : store.banner.bannerImageUrl ? (
              <>
                <div className="mb-4 aspect-[3/1] w-full overflow-hidden rounded-xl">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={store.banner.bannerImageUrl} alt={t("store.banner.alt", "Banner do perfil")} className="h-full w-full object-cover" />
                </div>
                <button
                  onClick={() => bannerFileRef.current?.click()}
                  disabled={processing === "banner-upload"}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] py-3 text-xs text-[var(--text-muted)] transition hover:bg-white/[0.06]"
                >
                  {processing === "banner-upload" ? <Loader2 size={13} className="animate-spin" /> : <><Upload size={13} /> {t("store.banner.change", "Trocar banner")}</>}
                </button>
              </>
            ) : (
              <>
                <div className="mb-4 aspect-[3/1] w-full overflow-hidden rounded-xl">
                  <div className="flex h-full w-full items-center justify-center" style={{ background: "linear-gradient(135deg, rgba(113,212,255,0.06), rgba(182,156,255,0.06))" }}>
                    <ImageIcon size={24} className="text-white/10" />
                  </div>
                </div>
                <button
                  onClick={() => bannerFileRef.current?.click()}
                  disabled={processing === "banner-upload"}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] py-3 text-xs text-[var(--text-muted)] transition hover:bg-white/[0.06]"
                >
                  {processing === "banner-upload" ? <Loader2 size={13} className="animate-spin" /> : <><Upload size={13} /> {t("store.banner.upload", "Enviar banner")}</>}
                </button>
              </>
            )}
          </motion.section>

          {/* ─── Section 2: Molduras de Avatar ─────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="glass-card mb-8 relative overflow-hidden p-6 backdrop-blur-xl sm:p-8"
          >
            <SectionHeader icon={<Frame size={14} />} color="#b69cff" title={t("store.sections.frames", "Molduras de Avatar")} delay={0.1} />

            {regularFrames.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                {t("store.empty.frames", "Nenhuma moldura disponível ainda.")}
              </p>
            ) : (
              <motion.div
                variants={reduced ? {} : stagger}
                initial="hidden"
                animate="visible"
                className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4"
              >
                {regularFrames.map((item) => (
                  <StoreItemCard
                    key={item.id}
                    item={item}
                    processing={processing}
                    error={cardError?.id === item.id ? cardError.message : null}
                    justPurchased={justPurchased === item.id}
                    reduced={!!reduced}
                    onBuy={() => handleBuyDecoration(item.id)}
                    onEquip={() => handleEquipDecoration(item.id)}
                    onUnequip={handleUnequipDecoration}
                    onSelect={() => { setSelectedItem(item); clearCardError(); }}
                    balance={store.balance}
                  />
                ))}
              </motion.div>
            )}
          </motion.section>

          {/* ─── Section 3: Escudo de Streak ─────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="glass-card mb-8 relative overflow-hidden p-6 backdrop-blur-xl sm:p-8"
          >
            <div
              aria-hidden
              className="pointer-events-none absolute -top-16 left-1/2 h-40 w-72 -translate-x-1/2 rounded-full opacity-50"
              style={{ background: "radial-gradient(ellipse, rgba(74,222,128,.2), transparent 70%)", filter: "blur(20px)" }}
            />
            <SectionHeader icon={<Shield size={14} />} color="#4ade80" title={t("store.sections.shield", "Proteção de Streak")} delay={0.2} />

            <p className="mb-5 max-w-prose text-sm leading-relaxed text-[var(--text-muted)]">
              {t("store.shield.description", "Proteja sua sequência! Se você esquecer de completar tarefas em um dia, o escudo mantém sua streak automaticamente.")}
            </p>

            <div className="mb-5 flex items-center gap-3">
              <div className="flex gap-1.5">
                {(() => {
                  const maxSlots = store.maxShieldSlots ?? MAX_SHIELDS;
                  const totalSlots = Math.max(SHIELD_SLOTS_PREMIUM, store.shieldCount);
                  return Array.from({ length: totalSlots }, (_, i) => {
                    const filled = i < store.shieldCount;
                    const premiumLocked = !filled && i >= maxSlots && i >= SHIELD_SLOTS_FREE;
                    return (
                      <Link
                        key={i}
                        href={premiumLocked ? "/premium" : "#"}
                        aria-label={premiumLocked ? `Espaço Premium ${i + 1} — assine o Premium` : undefined}
                        title={premiumLocked ? t("store.shield.premiumSlotTitle", "Espaço Premium — assine para desbloquear") : undefined}
                        className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition ${premiumLocked ? "hover:border-violet-300/40" : ""}`}
                        style={{
                          background: filled ? "rgba(74,222,128,0.15)" : premiumLocked ? "rgba(139,92,246,0.08)" : "rgba(255,255,255,0.04)",
                          border: filled ? "1px solid rgba(74,222,128,0.3)" : premiumLocked ? "1px dashed rgba(139,92,246,0.45)" : "1px dashed rgba(255,255,255,0.1)",
                        }}
                      >
                        {filled && equippedShieldIconUrl ? (
                          <img
                            src={equippedShieldIconUrl}
                            alt={t("store.shield.alt", "Escudo")}
                            className="h-6 w-6 object-contain"
                            draggable={false}
                          />
                        ) : premiumLocked ? (
                          <PremiumIcon size={20} alt="" />
                        ) : (
                          <Shield
                            size={14}
                            style={{
                              color: filled ? "var(--green)" : "var(--text-faint)",
                              fill: filled ? "var(--green)" : "transparent",
                            }}
                          />
                        )}
                      </Link>
                    );
                  });
                })()}
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                {store.shieldCount} {t("store.shield.of", "de")} {(store.maxShieldSlots ?? MAX_SHIELDS)} {t("store.shield.shields", "escudos")}
                {(store.maxShieldSlots ?? MAX_SHIELDS) < SHIELD_SLOTS_PREMIUM && (
                  <Link href="/premium" className="ml-1 inline-flex items-center gap-1 align-middle text-violet-300 underline-offset-2 hover:underline"><PremiumIcon size={14} alt="" /> Premium: 5</Link>
                )}
              </span>
            </div>

            <p className="mb-3 text-xs leading-relaxed text-[var(--text-faint)]">{SHIELD_COST} {t("store.coinsEach", "moedas cada")}</p>

            {cardError?.id === "shield" && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-3 flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300"
              >
                <AlertCircle size={12} /> {cardError.message}
              </motion.p>
            )}

            <div className="w-full">
              <PriceButton
                price={SHIELD_COST}
                state={
                  processing === "shield-buy"
                    ? "loading"
                    : store.balance < SHIELD_COST
                      ? "unaffordable"
                      : "affordable"
                }
                onClick={handleBuyShield}
                itemName={t("store.items.streakShield", "Escudo de streak")}
                balance={store.balance}
                disabled={!!processing || store.shieldCount >= (store.maxShieldSlots ?? MAX_SHIELDS)}
                preview={<Shield size={24} className="text-[var(--green)]" />}
              />
            </div>
          </motion.section>

          {/* ─── Section: Poção de XP Duplo ─────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.25 }}
            className="glass-card mb-8 relative overflow-hidden p-6 backdrop-blur-xl sm:p-8"
          >
            <div
              aria-hidden
              className="pointer-events-none absolute -top-16 left-1/2 h-40 w-72 -translate-x-1/2 rounded-full opacity-50"
              style={{ background: `radial-gradient(ellipse, ${XP_BOOST_ITEM.glow}, transparent 70%)`, filter: "blur(20px)" }}
            />
            <SectionHeader icon={<FlaskConical size={14} />} color={XP_BOOST_ITEM.accent} title={t("store.xpBoost.title", XP_BOOST_ITEM.name)} delay={0.25} />

            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              {/* Icon */}
              <div className="relative flex h-[88px] w-[88px] shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]"
                style={{ boxShadow: `0 0 28px -6px ${XP_BOOST_ITEM.glow}` }}>
                <Image
                  src={XP_BOOST_ITEM.iconPath}
                  alt={XP_BOOST_ITEM.name}
                  width={64}
                  height={64}
                  className="object-contain"
                  unoptimized
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                  }}
                />
                <FlaskConical size={40} className="absolute text-[var(--text-faint)]" style={{ display: "none" }} />
                <XpIcon size={16} variant="double" className="absolute -right-1 -top-1" />
              </div>

              <div className="min-w-0 flex-1">
                <p className="mb-2 text-sm text-[var(--text-muted)]">{XP_BOOST_ITEM.description}</p>

                {/* Owned count + active boost */}
                <div className="mb-3 flex items-center gap-3">
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t("store.xpBoost.youHave", "Você possui:")} <strong className="text-[#b69cff]">{store.xpBoostQuantity} / {store.maxXpBoostSlots ?? XP_BOOST_MAX_HELD}</strong>
                  </span>
                  {xpBoostActive && (
                    <motion.span
                      animate={{ opacity: [0.7, 1, 0.7] }}
                      transition={{ duration: 2, repeat: Infinity }}
                      className="flex items-center gap-1 rounded-full border border-[#b69cff]/40 bg-[#b69cff]/10 px-2 py-0.5 text-[10px] font-semibold text-[#b69cff]"
                    >
                      <XpIcon size={11} variant="double" /> {t("store.xpBoost.active", "2x XP ativo")}
                      {boostRemaining > 0 && (
                        <span className="font-mono font-medium text-[#b69cff]/80">
                          · {formatRemaining(boostRemaining)}
                        </span>
                      )}
                    </motion.span>
                  )}
                </div>

                <p className="mb-4 text-xs text-[var(--text-faint)]">
                  {formatCoins(XP_BOOST_ITEM.price)} {t("store.coinsEach", "moedas cada")} · {t("store.xpBoost.lasts", "dura")} {Math.round(XP_BOOST_DURATION_MS / 60000)} {t("store.xpBoost.minutes", "minutos")}
                </p>

                {cardError?.id === "xp-boost" && (
                  <motion.p
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-3 flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300"
                  >
                    <AlertCircle size={12} /> {cardError.message}
                  </motion.p>
                )}

                <div className="flex flex-wrap gap-2">
                  {/* Use button */}
                  <button
                    onClick={handleUseXpBoost}
                    disabled={xpBoostUseDisabled}
                    title={xpBoostActive ? t("store.xpBoost.alreadyActive", "Poção já ativa") : undefined}
                    aria-label={xpBoostActive ? t("store.xpBoost.alreadyActive", "Poção já ativa") : t("store.xpBoost.use", "Usar poção")}
                    className="flex items-center justify-center gap-2 rounded-xl bg-[#b69cff]/20 px-4 py-2.5 text-xs font-semibold text-[#b69cff] transition hover:bg-[#b69cff]/30 disabled:opacity-40"
                  >
                    {processing === "xp-boost-use" ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : xpBoostActive ? (
                      <>{t("store.xpBoost.alreadyActive", "Poção já ativa")}</>
                    ) : (
                      <><XpIcon size={14} /> {t("store.xpBoost.use", "Usar poção")}</>
                    )}
                  </button>

                  {/* Buy button — cap-aware (per-plan slots) */}
                  {store.xpBoostQuantity >= (store.maxXpBoostSlots ?? XP_BOOST_MAX_HELD) ? (
                    <span className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs font-semibold text-[var(--text-faint)]">
                      <Lock size={13} /> {t("store.xpBoost.inventoryFull", "Inventário cheio")} ({store.maxXpBoostSlots ?? XP_BOOST_MAX_HELD}/{store.maxXpBoostSlots ?? XP_BOOST_MAX_HELD})
                    </span>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <PriceButton
                        price={XP_BOOST_ITEM.price}
                        state={
                          processing === "xp-boost-buy"
                            ? "loading"
                            : store.balance < XP_BOOST_ITEM.price
                              ? "unaffordable"
                              : "affordable"
                        }
                        onClick={handleBuyXpBoost}
                        itemName={XP_BOOST_ITEM.name}
                        balance={store.balance}
                        disabled={!!processing}
                        preview={
                          <Image
                            src={XP_BOOST_ITEM.iconPath}
                            alt=""
                            width={40}
                            height={40}
                            className="object-contain"
                            unoptimized
                          />
                        }
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.section>

          {/* ─── Section 4: Auras ─────────────── */}
          <motion.section
            id="loja-auras"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.3 }}
            className="glass-card mb-8 relative overflow-hidden p-6 backdrop-blur-xl sm:p-8"
          >
            <SectionHeader icon={<Sparkles size={14} />} color="#ffd76b" title={t("store.sections.auras", "Auras")} delay={0.3} />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {regularAuraTypes.map((type) => {
                const info = AURA_DEFS[type];
                const rc = AURA_RARITY_COLORS[info.rarity];
                const rarity = rarityOf(info.rarity);
                const storedRarity = RARITY_COLORS[rarity];
                const auraOwned = isOwned(type, ownedItemIds);
                const isProcessing = processing === `aura-${type}`;
                const err = cardError?.id === `aura-${type}` ? cardError.message : null;
                const purchased = justPurchased === type;
                return (
                  <motion.div
                    key={type}
                    variants={reduced ? {} : fadeUp}
                    className="relative h-full"
                  >
                    <div
                      aria-hidden
                      className="pointer-events-none absolute -inset-1 rounded-2xl opacity-60"
                      style={{ background: `radial-gradient(ellipse at 50% 0%, ${storedRarity.glow}, transparent 70%)` }}
                    />
                    <TiltCard reduced={!!reduced} className="h-full">
                      <motion.div
                        whileHover={reduced ? undefined : { boxShadow: `0 14px 40px -12px ${storedRarity.glow}` }}
                        animate={
                          purchased
                            ? { boxShadow: [`0 0 0px ${storedRarity.glow}`, `0 0 30px ${storedRarity.glow}`, `0 14px 40px -12px ${storedRarity.glow}`], opacity: [1, 1, 1] }
                            : undefined
                        }
                        transition={purchased ? { duration: 0.9, times: [0, 0.4, 1] } : undefined}
                        className="relative flex h-full w-full flex-col items-center gap-2 overflow-hidden rounded-2xl border p-4 text-center backdrop-blur-md"
                        style={{
                          borderColor: auraOwned ? `${storedRarity.border}33` : "var(--border-subtle)",
                          background: auraOwned ? storedRarity.bg : "rgba(255,255,255,0.03)",
                        }}
                      >
                        <div className="relative flex h-16 w-16 items-center justify-center">
                          <BreathingGlow color={storedRarity.glow} size={72} />
                          <AuraStageImage
                            auraId={type}
                            stage="full"
                            cfg={ENERGY_CONFIGS[type]}
                            label={info.label}
                            size={56}
                            style={{ opacity: auraOwned ? 1 : 0.35, position: "relative" }}
                          />
                          {!auraOwned && (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <Lock size={18} className="text-[var(--text-faint)]" />
                            </div>
                          )}
                          {purchased && (
                            <motion.div
                              initial={{ scale: 0, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              className="absolute -right-1 -top-1 z-20 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--green)]"
                            >
                              <Check size={12} className="text-black" strokeWidth={3} />
                            </motion.div>
                          )}
                        </div>
                        <span className="text-xs font-medium text-[var(--text-secondary)]">{info.label}</span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{ background: storedRarity.bg, color: storedRarity.border, border: `1px solid ${storedRarity.border}33` }}
                          data-rarity={info.rarity}
                        >
                          {t(`store.rarity.${info.rarity}`, AURA_RARITY_LABELS[info.rarity])}
                        </span>

                        {err && (
                          <motion.span
                            initial={{ opacity: 0, y: -4, x: 0 }}
                            animate={{ opacity: 1, y: 0, x: [0, -5, 5, -5, 5, 0] }}
                            transition={{ duration: 0.45 }}
                            className="flex w-full items-center justify-center gap-1 rounded-md bg-red-500/10 px-2 py-1 text-center text-[9px] text-red-300"
                          >
                            <AlertCircle size={9} /> {err}
                          </motion.span>
                        )}

                        {auraOwned ? (
                          <div className="mt-auto w-full">
                            <PriceButton price={info.price} state="owned" onClick={() => {}} itemName={info.label} />
                          </div>
                        ) : (
                          <div className="mt-auto w-full">
                            <PriceButton
                              price={info.price}
                              state={isProcessing ? "loading" : store.balance < info.price ? "unaffordable" : "affordable"}
                              onClick={() => handleBuyAura(type)}
                              itemName={info.label}
                              balance={store.balance}
                              disabled={!!processing}
                              preview={
                                <AuraStageImage
                                  auraId={type}
                                  stage="full"
                                  cfg={ENERGY_CONFIGS[type]}
                                  label={info.label}
                                  size={40}
                                  style={{ position: "relative" }}
                                />
                              }
                            />
                          </div>
                        )}
                      </motion.div>
                    </TiltCard>
                  </motion.div>
                );
              })}
            </div>

            {store.balance < 500 && (
              <p className="mt-4 text-center text-[10px] text-[var(--text-faint)]">
                {t("store.auras.earnHint", "Complete sessões de foco para ganhar moedas.")}
              </p>
            )}
          </motion.section>
        </div>
      </main>

      {/* ─── XP Boost Celebration ──────────────────────────────── */}
      {xpCelebration && (
        <XpBoostCelebration
          expiresAt={xpCelebration.expiresAt}
          extended={xpCelebration.extended}
          onClose={() => setXpCelebration(null)}
          reduced={!!reduced}
        />
      )}

      {/* ─── Decoration Preview Modal ────────────────────────────── */}
      {selectedItem && user && (
        <DecorationModal
          item={selectedItem}
          user={{ photoUrl: profilePhotoUrl, displayName: profileDisplayName }}
          onClose={() => setSelectedItem(null)}
          error={cardError?.id === selectedItem.id ? cardError.message : null}
          onBuy={() => {
            handleBuyDecoration(selectedItem.id);
            setSelectedItem(null);
          }}
          onEquip={() => {
            handleEquipDecoration(selectedItem.id);
            setSelectedItem(null);
          }}
          onUnequip={() => {
            handleUnequipDecoration();
            setSelectedItem(null);
          }}
          processing={processing}
          balance={store.balance}
        />
      )}
    </AppShell>
  );
}
