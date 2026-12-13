"use client";

import { memo, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { motion, AnimatePresence, type Variants } from "framer-motion";
import { useAuthRedirect } from "@/lib/auth-context";
import {
  Plus,
  X,
  Check,
  Clock,
  Users,
  Play,
  Pause,
  Copy,
  Share2,
  CheckCircle,
  Loader2,
  ChevronLeft,
  Sparkles,
  Trash2,
  UserPlus,
  Square,
  Eye,
  DoorOpen,
} from "lucide-react";
import Image from "next/image";
import { AppShell } from "@/components/app-shell";
import { CoinIcon } from "@/components/coin-icon";
import { useLanguage } from "@/lib/language-context";
import { EnergyPickerModal } from "@/components/energy-picker-modal";
import { EnergyRingCenter } from "@/components/energy-ring-center";
import { AuraStageImage } from "@/components/aura-stage-image";
import { AvatarWithFrame } from "@/components/avatar";
import { GrowingEnergyIcon } from "@/components/growing-energy-icon";
import { Modal } from "@/components/modal";
import { ShareRoomModal } from "@/components/share-room-modal";
import { api } from "@/lib/api-client";
import { isOwned } from "@/lib/item-ownership";
import { claimFocusAdSession } from "@/lib/focus-post-ad";
import { FocusPostAdModal } from "@/components/dashboard/focus-post-ad-modal";
import type { FocusRoom } from "@/lib/db/focus-rooms";
import { ENERGY_CONFIGS, ENERGY_TYPES, resolveDefaultEnergy, type EnergyType, type EnergyConfig } from "@/lib/energy-assets";
import { CircularDurationPicker, FocusDurationReadout } from "@/components/dashboard/circular-duration-picker";
import {
  FOCUS_DURATION_DEFAULT_MINUTES,
  FOCUS_DURATION_MAX_MINUTES,
  FOCUS_DURATION_MIN_MINUTES,
  FOCUS_DURATION_SNAP_MINUTES,
  formatCountdownMmSs,
} from "@/lib/focus-duration";
import {
  countFocusRoomsByFilter,
  focusRoomRemainingMs,
  formatFocusRoomDurationLabel,
  isExpiredFocusRoom,
  selectFocusRooms,
  type FocusRoomListFilter,
} from "@/lib/focus-room-timer";
import {
  playCompletionSound,
  primeCompletionSound,
  restoreTabTitle,
  sendSystemCompletionNotification,
  startCompletionTitleFlash,
} from "@/lib/session-alerts";
import {
  focusPhaseAt,
  GRACE_PERIOD_SECONDS,
} from "@/../apps/mobile/src/shared/focus-session-state";

type PageState = "list" | "create" | "join" | "room";

const DEFAULT_DURATION = FOCUS_DURATION_DEFAULT_MINUTES;
const CREATE_RING_SIZE = 210;
const JOIN_RING_SIZE = 120;
const POLL_INTERVAL_MS = 2000;
const ROOM_SESSION_KEY = (roomId: number) => `energyos_room_session_${roomId}`;

interface PersistedRoomSession {
  sessionId: number;
  created: string;
  startedAt?: string;
  finalized: boolean;
}

function saveRoomSession(roomId: number, s: PersistedRoomSession) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(ROOM_SESSION_KEY(roomId), JSON.stringify(s)); } catch { /* ignore */ }
}
function loadRoomSession(roomId: number): PersistedRoomSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(ROOM_SESSION_KEY(roomId));
    return raw ? JSON.parse(raw) as PersistedRoomSession : null;
  } catch { return null; }
}

function formatTime(totalSeconds: number): string {
  return formatCountdownMmSs(totalSeconds);
}

// ─── List-view animation + status helpers ───────────────────────────────────

const listStagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } },
};

const roomCard: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.25, ease: "easeOut" } },
  exit: { opacity: 0, y: -8, transition: { duration: 0.15, ease: "easeOut" } },
};

const ROOM_STATUS_META: Record<string, { label: string; pill: string; dot: string }> = {
  waiting:   { label: "Aguardando",    pill: "border-cyan-400/25 bg-cyan-400/5  text-cyan-200/90",   dot: "bg-cyan-300" },
  active:    { label: "Em andamento",  pill: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300", dot: "bg-emerald-400" },
  paused:    { label: "Pausada",       pill: "border-amber-400/30 bg-amber-400/10 text-amber-300",     dot: "bg-amber-400" },
  completed: { label: "Concluída",     pill: "border-emerald-400/25 bg-emerald-400/5  text-emerald-300/80", dot: "bg-emerald-400" },
  restarting:{ label: "Reiniciando",   pill: "border-amber-400/30 bg-amber-400/10 text-amber-300",     dot: "bg-amber-400" },
  confirming:{ label: "Confirmando",   pill: "border-amber-400/30 bg-amber-400/10 text-amber-300",     dot: "bg-amber-400" },
};

const ROOM_STATUS_FALLBACK = { label: "Expirada", pill: "border-white/10 bg-white/5 text-[var(--text-faint)]", dot: "bg-[var(--text-faint)]" };

function energyConfigFor(type: string | null | undefined): EnergyConfig {
  return ENERGY_CONFIGS[(type as EnergyType) ?? "flame"] ?? ENERGY_CONFIGS.flame;
}

// ─── Small avatar with optional energy badge ─────────────────────────────────

function RoomAvatar({
  profile,
  energyType,
  size = 40,
  muted = false,
  dimmed = false,
}: {
  profile?: { id: string; displayName: string; photoUrl?: string; equippedDecorationId?: string };
  energyType?: string | null;
  size?: number;
  muted?: boolean;
  dimmed?: boolean;
}) {
  const displayName = profile?.displayName || "Anônimo";
  const cfg = energyType ? ENERGY_CONFIGS[energyType as EnergyType] : null;
  const opacity = dimmed ? 0.45 : 1;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size, opacity }}>
      <AvatarWithFrame
        photoUrl={profile?.photoUrl}
        name={displayName}
        size={size}
        equippedDecorationId={profile?.equippedDecorationId}
        className="border-2 border-[var(--bg-primary)] rounded-full"
      />
      {cfg && (
        <div
          className="absolute -bottom-0.5 -right-0.5 bg-[var(--bg-primary)] rounded-full border border-[var(--border-subtle)] flex items-center justify-center"
          style={{ width: Math.round(size * 0.42), height: Math.round(size * 0.42), opacity: muted ? 0.5 : 1 }}
        >
          <AuraStageImage
            auraId={energyType as string}
            stage="full"
            cfg={cfg}
            label={cfg.label}
            size={Math.round(size * 0.3)}
          />
        </div>
      )}
      {muted && (
        <div
          className="absolute inset-0 rounded-full flex items-center justify-center"
          style={{ background: "rgba(7,17,31,0.6)" }}
        >
          <X size={Math.round(size * 0.4)} className="text-[var(--text-muted)]" />
        </div>
      )}
    </div>
  );
}

// ─── Compact room card (responsive listing grid) ─────────────────────────────
// Memoized so the listing's 1s clock tick only re-renders cards whose
// `remainingMs` actually changed (live rooms); waiting/expired cards bail out.
// All text is truncated with min-w-0 guards so long codes/labels can never
// stretch a card beyond its grid cell.

const RoomListCard = memo(function RoomListCard({
  room,
  isHost,
  pendingCount,
  remainingMs,
  onView,
  onDeleteRequest,
}: {
  room: FocusRoom;
  isHost: boolean;
  pendingCount: number;
  remainingMs: number | null;
  onView: (room: FocusRoom) => void;
  onDeleteRequest: (room: FocusRoom) => void;
}) {
  const { t } = useLanguage();
  const energyCfg = energyConfigFor(room.energyType);
  const energyLabel = room.energyType ? energyCfg.label : t("rooms.energyFocus", "Foco");
  const status = ROOM_STATUS_META[room.status] ?? ROOM_STATUS_FALLBACK;
  const statusLabel = t(`rooms.status.${room.status}`, status.label);
  const live = room.status === "active" || room.status === "paused";
  const expired = isExpiredFocusRoom(room);
  const durationLabel = formatFocusRoomDurationLabel(room.durationMinutes);
  const totalMs = room.durationMinutes * 60 * 1000;
  const progress =
    live && remainingMs != null && totalMs > 0
      ? Math.max(0, Math.min(100, ((totalMs - remainingMs) / totalMs) * 100))
      : null;
  const timeLabel =
    room.status === "active" && remainingMs != null
      ? `${formatTime(Math.ceil(remainingMs / 1000))} ${t("rooms.card.remaining", "restantes")}`
      : room.status === "paused" && remainingMs != null
        ? `${formatTime(Math.ceil(remainingMs / 1000))} ${t("rooms.card.paused", "pausada")}`
        : durationLabel;
  const cardShadow = expired
    ? "0 14px 36px -16px rgba(0,0,0,0.55)"
    : `0 16px 44px -16px rgba(0,0,0,0.55), 0 0 24px -10px ${energyCfg.glow}`;
  const hoverShadow = expired
    ? "0 22px 48px -18px rgba(0,0,0,0.65)"
    : `0 24px 56px -18px rgba(0,0,0,0.65), 0 0 34px -8px ${energyCfg.accent}55`;

  return (
    <motion.div
      variants={roomCard}
      exit="exit"
      whileHover={{ y: -4, boxShadow: hoverShadow }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="glass-card group relative flex h-full min-w-0 flex-col overflow-hidden rounded-2xl"
      style={{ borderColor: `${energyCfg.accent}30`, boxShadow: cardShadow }}
    >
      {/* energy-tinted top hairline + soft corner glow */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${energyCfg.accent}80, transparent)` }} />
      <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full blur-2xl" style={{ background: energyCfg.accent, opacity: expired ? 0.03 : 0.07 }} />

      <div className="relative flex items-start justify-between gap-2 p-4 pb-0">
        <span
          className="inline-block max-w-[10rem] truncate rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tracking-[0.18em]"
          title={room.code}
          style={{ color: energyCfg.accent, borderColor: `${energyCfg.accent}28`, background: `${energyCfg.accent}12` }}
        >
          {room.code}
        </span>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${status.pill}`}>
          <span
            className={`h-1.5 w-1.5 rounded-full ${status.dot} ${live ? "animate-pulse" : ""}`}
            style={{ boxShadow: live ? `0 0 8px ${energyCfg.accent}` : undefined }}
          />
          {statusLabel}
        </span>
      </div>

      <div className="relative flex min-w-0 items-center gap-2 px-4 pt-2.5">
        <span className="shrink-0">
          <AuraStageImage
            auraId={room.energyType ?? "flame"}
            stage="full"
            cfg={energyCfg}
            label={energyLabel}
            size={22}
            style={{ filter: `drop-shadow(0 0 8px ${energyCfg.glow})` }}
          />
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold leading-tight text-[var(--text)]" title={energyLabel}>
          {energyLabel}
        </p>
        <span className="shrink-0 text-xs font-medium text-[var(--text-secondary)]">{durationLabel}</span>
      </div>

      <div className="relative flex min-w-0 items-center gap-1.5 px-4 pt-1.5 text-[11px] text-[var(--text-faint)]">
        <Clock size={11} className="shrink-0" />
        <span className="truncate tabular-nums" title={timeLabel}>{timeLabel}</span>
      </div>

      {/* Fixed-height slot: live rooms fill it, others keep the groove so
          every card in a row has the same intrinsic height. */}
      <div className="relative mx-4 mb-3 mt-3 h-1 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden={progress == null || undefined}>
        {progress != null && (
          <div
            role="progressbar"
            aria-valuenow={Math.round(progress)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso da sala"
            className="h-full rounded-full transition-[width] duration-1000 ease-linear"
            style={{
              width: `${progress}%`,
              background: `linear-gradient(90deg, ${energyCfg.accent}80, ${energyCfg.accent})`,
              boxShadow: `0 0 8px ${energyCfg.glow}`,
            }}
          />
        )}
      </div>

      <div className="relative mt-auto flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.04] px-2.5 py-1.5 text-[10px] text-[var(--text-faint)] backdrop-blur-md"
            title="Participantes"
            aria-label={`${room.participants.length} participantes`}
          >
            <Users size={12} className="shrink-0 text-[var(--text-muted)]" />
            <span className="tabular-nums">{room.participants.length}</span>
          </span>

          {isHost && pendingCount > 0 && (
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={() => onView(room)}
              title="Solicitações de entrada pendentes"
              aria-label={`${pendingCount} solicitações de entrada pendentes`}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-[10px] font-medium text-amber-300 backdrop-blur-md transition-colors hover:bg-amber-400/15"
            >
              <UserPlus size={12} className="shrink-0" />
              <span className="tabular-nums">{pendingCount}</span>
            </motion.button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Delete — host only, disabled while a session is live */}
          {isHost && (
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={() => onDeleteRequest(room)}
              disabled={live}
              title={live ? t("rooms.card.deleteDisabled", "Sala em andamento") : t("rooms.card.deleteTitle", "Excluir sala")}
              aria-label={t("rooms.card.deleteTitle", "Excluir sala")}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-transparent text-[var(--text-faint)] transition-colors hover:border-red-400/25 hover:bg-red-500/10 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 size={14} />
            </motion.button>
          )}
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => onView(room)}
            title={t("rooms.card.viewRoom", "Ver sala")}
            aria-label={t("rooms.card.viewRoom", "Ver sala")}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.04] px-2.5 text-[11px] font-medium text-[var(--text-muted)] backdrop-blur-md transition-colors hover:border-[var(--accent)]/30 hover:bg-[var(--accent-bg)] hover:text-[var(--accent)]"
          >
            <Eye size={13} className="shrink-0" />
            {t("rooms.card.view", "Ver")}
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
});

// ─── Shared focus ring (centerpiece) ─────────────────────────────────────────

const RING_SIZE = 240;

function SharedRing({
  room,
  isHost,
  onDurationChange,
  onDurationCommit,
  disabled,
  remainingMs,
  myEnergy,
}: {
  room: FocusRoom;
  isHost: boolean;
  onDurationChange: (m: number) => void;
  onDurationCommit: (m: number) => void;
  disabled: boolean;
  remainingMs: number | null;
  myEnergy: string;
}) {
  const cfg = ENERGY_CONFIGS[myEnergy as EnergyType] || ENERGY_CONFIGS.flame;

  // idle / waiting / completed — host can drag, others see live-updated read-only circle
  if (room.status === "waiting" || room.status === "completed") {
    if (isHost) {
      return (
        <CircularDurationPicker
          value={room.durationMinutes}
          onChange={onDurationChange}
          onCommit={onDurationCommit}
          maxDurationMinutes={FOCUS_DURATION_MAX_MINUTES}
          snapIncrement={FOCUS_DURATION_SNAP_MINUTES}
          minMinutes={FOCUS_DURATION_MIN_MINUTES}
          size={RING_SIZE}
          accentColor={cfg.accent}
          disabled={disabled}
          centerContent={null}
        />
      );
    }

    return (
      <CircularDurationPicker
        value={room.durationMinutes}
        onChange={() => {}}
        maxDurationMinutes={FOCUS_DURATION_MAX_MINUTES}
        snapIncrement={FOCUS_DURATION_SNAP_MINUTES}
        minMinutes={FOCUS_DURATION_MIN_MINUTES}
        size={RING_SIZE}
        accentColor={cfg.accent}
        disabled
        centerContent={null}
      />
    );
  }

  // active / completed — synchronized countdown ring
  const totalMs = room.durationMinutes * 60 * 1000;
  const remaining = remainingMs ?? totalMs;
  const progress = Math.max(0, Math.min(100, ((totalMs - remaining) / totalMs) * 100));
  const radius = (RING_SIZE - 16) / 2;
  const circumference = 2 * Math.PI * radius;
  const arc = (progress / 100) * circumference;

  return (
    <svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} style={{ maxWidth: "100%", height: "auto", display: "block" }}>
      <defs>
        <filter id="countdown-ring-glow">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={radius} fill="none" stroke="var(--border-subtle)" strokeWidth={8} opacity={0.35} />
      <circle
        cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={radius} fill="none"
        stroke={cfg.accent} strokeWidth={8} strokeLinecap="round"
        strokeDasharray={`${arc} ${circumference - arc}`}
        transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
        style={{ filter: "url(#countdown-ring-glow)", transition: "stroke-dasharray 1s linear, stroke 0.3s" }}
      />
    </svg>
  );
}

export default function FocusRoomsPage() {
  const { user, loading } = useAuthRedirect({ ifGuest: "/" });
  const { t } = useLanguage();
  const [pageState, setPageState] = useState<PageState>("list");
  const [rooms, setRooms] = useState<FocusRoom[]>([]);
  const [currentRoom, setCurrentRoom] = useState<FocusRoom | null>(null);
  const pendingDurationRef = useRef<number | null>(null);
  const [roomCode, setRoomCode] = useState("");
  const [selectedEnergyType, setSelectedEnergyType] = useState<string>("flame");
  const [selectedDuration, setSelectedDuration] = useState<number>(DEFAULT_DURATION);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [roomConnectionLost, setRoomConnectionLost] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [roomToDelete, setRoomToDelete] = useState<FocusRoom | null>(null);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [pendingJoinRequest, setPendingJoinRequest] = useState<import("@/lib/db/focus-rooms").RoomJoinRequest | null>(null);
  const [ownerRequests, setOwnerRequests] = useState<import("@/lib/db/focus-rooms").RoomJoinRequest[]>([]);
  const [pendingCounts, setPendingCounts] = useState<Record<number, number>>({});
  const [roomFilter, setRoomFilter] = useState<FocusRoomListFilter>("all");

  // Post-focus ad state
  const [showRoomAd, setShowRoomAd] = useState(false);
  const [watchingAdCount, setWatchingAdCount] = useState(0);
  const [isPremium, setIsPremium] = useState(false);
  const [premiumBannerDismissed, setPremiumBannerDismissed] = useState(false);

  // Countdown clock
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [showCompletion, setShowCompletion] = useState(false);
  const [lastCoins, setLastCoins] = useState(0);
  const [showEnergyPicker, setShowEnergyPicker] = useState(false);
  const [ownedAuras, setOwnedAuras] = useState<string[]>(["flame", "water"]);
  const [ownedAurasLoaded, setOwnedAurasLoaded] = useState(false);
  // The user's app-level profile id (Firebase UID hashed the same way the
  // server derives profile ids). Server comparisons such as hostProfileId are
  // done against THIS value, never against the raw Firebase user.uid.
  const [myProfileId, setMyProfileId] = useState<string | null>(null);

  const selectedEnergyCfg = ENERGY_CONFIGS[selectedEnergyType as EnergyType] || ENERGY_CONFIGS.flame;
  const energyPickerCurrent = useMemo(() => {
    if (pageState === "room" && currentRoom && myProfileId) {
      const mine = currentRoom.participants.find((p) => p.profileId === myProfileId);
      return mine?.selectedEnergyType || selectedEnergyType;
    }
    return selectedEnergyType;
  }, [pageState, currentRoom, myProfileId, selectedEnergyType]);

  const roomSessionRef = useRef<PersistedRoomSession | null>(null);

  const fetchRooms = useCallback(async () => {
    setLoadingRooms(true);
    setError(null);
    try {
      const data = await api.getFocusRooms();
      setRooms(data.rooms);
    } catch {
      setError(t("rooms.errors.loadRooms", "Erro ao carregar salas"));
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  // Poll rooms list on mount
  useEffect(() => {
    if (!loading && user) {
      fetchRooms();
      // Lazy stale-room sweep: runs the cleanup job on load so stale rooms get
      // expired even without an external cron.
      api.cleanupFocusRooms().then(() => {}).catch(() => {});
      // If the user arrived via a shared invite link (?join=CODE), pre-fill the
      // join screen so they only need to tap "Entrar".
      const params = new URLSearchParams(window.location.search);
      const joinCode = params.get("join");
      if (joinCode) {
        setRoomCode(joinCode.trim().toUpperCase().slice(0, 6));
        setPageState("join");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user]);

  useEffect(() => {
    if (loading || !user) return;
    api.getStore()
      .then((data) => {
        const owned = data.ownedAuras;
        setOwnedAuras(owned);
        setOwnedAurasLoaded(true);
        const def = resolveDefaultEnergy(owned);
        // Restaura a aura persistida (mesma precedência do dashboard): Neon →
        // default. Sem isso a sala sempre iniciava em "flame", ignorando a
        // escolha do usuário mesmo quando ela estava salva no banco.
        api.getSettings()
          .then((s) => {
            const saved = s.lastSelectedAura as EnergyType | undefined;
            const next = saved && isOwned(saved, owned) && ENERGY_CONFIGS[saved] ? saved : def;
            setSelectedEnergyType(next);
            selectEnergyRef.current = next;
          })
          .catch((err: unknown) => {
            console.warn("[salas] falha ao carregar a aura persistida:", err);
            setSelectedEnergyType(def);
            selectEnergyRef.current = def;
          });
      })
      .catch((err: unknown) => {
        console.warn("[salas] falha ao carregar auras owned:", err);
        setError(t("rooms.errors.loadEnergies", "Não foi possível verificar suas energias. Recarregue a página para tentar novamente."));
      });
  }, [loading, user]);

  // Resolve this user's profile id (the hashed form the server stores in
  // host_profile_id / participant profileId). Every ownership comparison in
  // this page must use this value, not the raw Firebase uid.
  useEffect(() => {
    if (!user) return;
    let active = true;
    api.getProfile()
      .then(({ user: profile }) => { if (active && profile?.id) setMyProfileId(profile.id); })
      .catch(() => { /* room view is gated on myProfileId, so it just keeps loading */ });
    return () => { active = false; };
  }, [user]);

  // Load premium status once so we know whether to show ads or the banner.
  useEffect(() => {
    if (!user) return;
    let active = true;
    api.getPremiumStatus()
      .then((s) => { if (active) setIsPremium(s.entitlements.isPremium); })
      .catch(() => {});
    return () => { active = false; };
  }, [user]);

  // ── Room detail polling ────────────────────────────────────────────────────
  const pollRoom = useCallback(async () => {
    if (!currentRoom) return;
    try {
      const data = await api.getFocusRoomById(currentRoom.id);
      setRoomConnectionLost(false);
      const next = data.room;
      // Update watching-ad count for the premium banner
      const newCount = data.watchingAdCount ?? 0;
      setWatchingAdCount(newCount);
      if (newCount === 0) setPremiumBannerDismissed(false);
      if (!next) {
        pendingDurationRef.current = null;
        setCurrentRoom(null);
        setPageState("list");
        fetchRooms();
        return;
      }
      if (data.serverTime) {
        setServerOffsetMs(new Date(data.serverTime).getTime() - Date.now());
      }

      setCurrentRoom(() => {
        const pendingDuration = pendingDurationRef.current;
        if (pendingDuration !== null && next.durationMinutes !== pendingDuration) {
          return { ...next, durationMinutes: pendingDuration };
        }
        if (pendingDuration !== null) pendingDurationRef.current = null;
        return next;
      });

      // If the room disappeared (deleted), fall back to list
      if (currentRoom.status === "confirming" && next.status === "active") {
        // Everyone confirmed the host's "Play Again" request → the room flipped
        // back to active with elapsed_seconds=0 (fresh shared countdown) and
        // every confirmed participant was reset to "focusing" server-side.
        setShowCompletion(false);
        setLastCoins(0);
        setNowMs(Date.now());
        setSuccessMessage(t("rooms.toasts.allConfirmed", "Todos confirmaram — nova sessão iniciada. Bora focar!"));
      }
    } catch {
      // Retry on the normal polling cycle and make the interruption visible.
      setRoomConnectionLost(true);
    }
  }, [currentRoom, fetchRooms]);

  // Poll while in a waiting, active, paused, completed, confirming or restarting room view.
  // Completed rooms keep being polled so participants waiting for the host to
  // restart ("Play Again") receive the confirm/cancel prompt; confirming rooms
  // keep being polled so the host sees confirmations arriving and everyone
  // transitions into the new round the moment the last confirmation lands.
  useEffect(() => {
    if (pageState !== "room" || !currentRoom) return;
    if (currentRoom.status !== "waiting" && currentRoom.status !== "active" && currentRoom.status !== "paused" && currentRoom.status !== "completed" && currentRoom.status !== "confirming" && currentRoom.status !== "restarting") return;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      pollRoom();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [pageState, currentRoom?.id, currentRoom?.status, pollRoom]);

  useEffect(() => {
    if (pageState !== "room" || currentRoom?.status !== "active" || !myProfileId) return;
    const participant = currentRoom.participants.find((item) => item.profileId === myProfileId);
    if (participant?.sessionStatus !== "focusing") return;

    let cancelled = false;
    const heartbeat = async () => {
      try {
        const result = await api.heartbeatFocusRoomPresence(currentRoom.id);
        if (!cancelled && result.unlockedGroupAchievements.length > 0) {
          setSuccessMessage(
            t("rooms.toasts.groupAchievement", "Conquista de grupo desbloqueada: ") + result.unlockedGroupAchievements.map((item) => item.title).join(", ") + "!",
          );
        }
      } catch (error) {
        console.error("[salas] failed to update room presence", error);
      }
    };
    void heartbeat();
    const interval = window.setInterval(() => { void heartbeat(); }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [pageState, currentRoom?.id, currentRoom?.status, myProfileId]);

  useEffect(() => {
    if (!user) return;
    const poll = async () => {
      try {
        const data = pendingJoinRequest
          ? { requests: [pendingJoinRequest] }
          : await api.getMyFocusRoomRequests();
        const request = data.requests[0];
        if (!request) { setPendingJoinRequest(null); return; }
        const status = (await api.getFocusRoomRequest(request.id)).request;
        if (status.status === "accepted") {
          const room = await api.getFocusRoomById(request.roomId);
          setCurrentRoom(room.room);
          setPageState("room");
          setSuccessMessage(t("rooms.toasts.joinAccepted", "Sua entrada foi aceita!"));
          setPendingJoinRequest(null);
        } else if (status.status === "rejected") {
          setPendingJoinRequest(null);
          setSuccessMessage(t("rooms.toasts.joinRejected", "O ADM recusou sua entrada nesta sala."));
        } else setPendingJoinRequest(status);
      } catch { /* transient polling failure */ }
    };
    poll();
    const id = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [user, pendingJoinRequest]);

  useEffect(() => {
    if (pageState !== "room" || !currentRoom || !myProfileId || currentRoom.hostProfileId !== myProfileId) return;
    const poll = () => api.getFocusRoomPendingRequests(currentRoom.id).then((data) => setOwnerRequests(data.requests)).catch(() => {});
    poll();
    const id = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [pageState, currentRoom?.id, currentRoom?.hostProfileId, myProfileId]);

  // Host badge counts on the list view: surface pending join requests outside
  // the room screen so the host doesn't have to be watching the room to spot
  // an approval request.
  useEffect(() => {
    if (pageState !== "list" || !user || !myProfileId) return;
    let active = true;
    const poll = () => api.getPendingJoinRequestCounts()
      .then((data) => {
        if (!active) return;
        const next: Record<number, number> = {};
        for (const item of data.rooms) next[item.roomId] = item.pendingCount;
        setPendingCounts(next);
      })
      .catch(() => {});
    poll();
    const id = setInterval(poll, POLL_INTERVAL_MS);
    return () => { active = false; clearInterval(id); };
  }, [pageState, user, myProfileId]);

  // 1-second clock for the shared countdown while the session is running.
  // The countdown itself is always wall-clock derived (see sharedRemainingMs),
  // so throttling of this interval in background tabs can't drift it — but we
  // also re-sync the clock the moment the tab regains focus so the display and
  // any completion logic update instantly instead of on the next (possibly
  // suspended) tick.
  useEffect(() => {
    if (pageState !== "room") return;
    if (currentRoom?.status !== "active" && currentRoom?.status !== "paused") return;
    const refresh = () => setNowMs(Date.now());
    const id = setInterval(refresh, 1000);
    const resync = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("focus", resync);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("focus", resync);
    };
  }, [pageState, currentRoom?.status, currentRoom?.id]);

  // Listing clock: while the list shows a live (active) room, tick every
  // second so its "remaining" label stays wall-clock accurate. Gated on a
  // live room existing so an all-waiting/expired list never re-renders.
  const hasLiveListRoom = rooms.some((room) => room.status === "active");
  useEffect(() => {
    if (pageState !== "list" || !hasLiveListRoom) return;
    const refresh = () => { if (document.visibilityState === "visible") setNowMs(Date.now()); };
    refresh();
    const id = setInterval(refresh, 1000);
    return () => clearInterval(id);
  }, [pageState, hasLiveListRoom]);

  // ── Initialize this participant's focus session when the room goes active ──
  const sessionCreatingRef = useRef(false);
  useEffect(() => {
    if (!user) return;
    if (pageState !== "room" || !currentRoom) return;
    if (currentRoom.status !== "active" && currentRoom.status !== "paused") return;

    const persisted = loadRoomSession(currentRoom.id);
    const myParticipant = currentRoom.participants.find((p) => p.profileId === myProfileId);

    if (!myParticipant || myParticipant.sessionStatus !== "focusing") return;

    if (persisted && persisted.sessionId && !persisted.finalized) {
      roomSessionRef.current = persisted;
      return;
    }
    if (roomSessionRef.current?.sessionId && !roomSessionRef.current.finalized) return;
    if (sessionCreatingRef.current) return;

    // Create my session for XP/quest crediting, driven by the room startedAt
    sessionCreatingRef.current = true;
    let cancelled = false;
    api.startFocus(currentRoom.durationMinutes, undefined, selectEnergyRef.current, currentRoom.id)
      .then(({ session }) => {
        if (cancelled) return;
        const created = new Date().toISOString();
        const state: PersistedRoomSession = {
          sessionId: session.id,
          created,
          startedAt: session.startedAt,
          finalized: false,
        };
        roomSessionRef.current = state;
        saveRoomSession(currentRoom.id, state);
        setLastCoins(0);
      })
      .catch(() => { /* keep waiting for next poll */ })
      .finally(() => { sessionCreatingRef.current = false; });

    return () => { cancelled = true; };
  }, [user, myProfileId, pageState, currentRoom?.id, currentRoom?.status, currentRoom?.durationMinutes]);

  // ── Shared countdown derivation ────────────────────────────────────────────
  const isRunningRoom = currentRoom?.status === "active" || currentRoom?.status === "paused";
  const startedAtMs = currentRoom?.startedAt ? new Date(currentRoom.startedAt).getTime() : null;
  const totalMs = currentRoom ? currentRoom.durationMinutes * 60 * 1000 : 0;
  const myRoomParticipant = currentRoom?.participants.find((participant) => participant.profileId === myProfileId);
  const roomGraceStartedAt = currentRoom?.startedAt;
  const roomGracePeriod = Boolean(
    isRunningRoom &&
    currentRoom?.status === "active" &&
    myRoomParticipant?.sessionStatus === "focusing" &&
    roomGraceStartedAt &&
    focusPhaseAt(new Date(roomGraceStartedAt).getTime(), nowMs + serverOffsetMs) === "grace_period",
  );
  const roomGraceSecondsRemaining = roomGraceStartedAt
    ? Math.max(0, Math.ceil(
        (GRACE_PERIOD_SECONDS * 1000 -
          ((nowMs + serverOffsetMs) - new Date(roomGraceStartedAt).getTime())) / 1000,
      ))
    : 0;

  // Pause-aware remaining time. The server keeps `elapsedSeconds` (accumulated
  // focused time before the current run segment) plus `lastResumedAt` (when the
  // current active segment began). While paused, only `elapsedSeconds` counts.
  const sharedRemainingMs = useMemo(() => {
    if (!currentRoom || !isRunningRoom) return null;
    const serverNowMs = nowMs + serverOffsetMs;

    // Prefer the absolute server-side endsAt whenever present: this is the
    // single source of truth and survives refreshes/clock skew.
    if (currentRoom.status === "active" && currentRoom.endsAt) {
      return Math.max(0, new Date(currentRoom.endsAt).getTime() - serverNowMs);
    }
    if (currentRoom.status === "paused" && typeof currentRoom.remainingSeconds === "number") {
      return Math.max(0, currentRoom.remainingSeconds * 1000);
    }

    // Legacy fallback for rooms created before endsAt was stored.
    const totalSec = currentRoom.durationMinutes * 60;
    let elapsed = currentRoom.elapsedSeconds ?? 0;
    if (currentRoom.status === "active") {
      const resumeAt =
        currentRoom.lastResumedAt
          ? new Date(currentRoom.lastResumedAt).getTime()
          : startedAtMs ?? nowMs;
      elapsed += Math.floor((nowMs - resumeAt) / 1000);
    }
    return Math.max(0, (totalSec - elapsed) * 1000);
  }, [currentRoom, isRunningRoom, startedAtMs, nowMs, serverOffsetMs]);

  // ── Finalize my session on completion ───────────────────────────────────────
  const finalizingRef = useRef(false);
  const finalizeSession = useCallback(async (room: FocusRoom, focusedSeconds: number, addGarden: boolean, endedAt?: string | Date) => {
    if (finalizingRef.current) return;
    if (!user) return;
    const sess = roomSessionRef.current;
    if (!sess || sess.finalized) return;

    finalizingRef.current = true;
    let endFocusSucceeded = false;
    try {
      // When the room already ended server-side (e.g. the user got back the
      // next day), the session must be billed at the room's REAL end instant so
      // the streak and daily missions land on the day the focus happened.
      const endedAtIso = typeof endedAt === "string" ? endedAt : endedAt ? endedAt.toISOString() : undefined;
      const end = await api.endFocus(sess.sessionId, focusedSeconds, true, undefined, endedAtIso);
      endFocusSucceeded = true;
      setLastCoins(end.coinsAwarded);
      if (end.unlockedGroupAchievements.length > 0) {
        setSuccessMessage(
          t("rooms.toasts.groupAchievement", "Conquista de grupo desbloqueada: ") + end.unlockedGroupAchievements.map((item) => item.title).join(", ") + "!",
        );
      }
      // Surface any achievement tier-up (e.g. Companheiro de Foco) immediately.
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("energyos:achievements-changed"));
      }

      if (addGarden) {
        setShowCompletion(true);
        // Multi-layered completion alerts — same as the dashboard countdown
        // timer: the chime always plays, and when the session ended out of view
        // the user also gets a native notification + a flashing tab title so a
        // background room completion is never silent.
        restoreTabTitle();
        playCompletionSound();
        if (typeof document !== "undefined" && document.hidden) {
          sendSystemCompletionNotification(end.coinsAwarded);
          startCompletionTitleFlash();
        }
        // Mark room completed (idempotent — first finisher wins)
        await api.completeFocusRoom(room.id).catch((err: unknown) => {
          console.error("[salas] não foi possível sincronizar a conclusão da sala", err);
          setRoomConnectionLost(true);
        });
      }
    } catch (err) {
      console.error("[salas] não foi possível finalizar a sessão", err);
      setRoomConnectionLost(true);
      // The session is only marked finalized
      // when endFocus itself succeeded: marking it on a transient error would
      // silently drop the streak, missions and coins for this session forever.
    } finally {
      if (endFocusSucceeded) {
        const s = roomSessionRef.current;
        if (s) {
          const updated = { ...s, finalized: true };
          roomSessionRef.current = updated;
          saveRoomSession(room.id, updated);
        }
      }
      finalizingRef.current = false;
    }
  }, [user]);

  // Watch for countdown reaching zero → finalize (full completion)
  useEffect(() => {
    if (!currentRoom || !isRunningRoom) return;
    if (sharedRemainingMs == null) return;
    if (sharedRemainingMs <= 0) {
      // Award this participant's XP/quest/jardim and mark the room completed.
      finalizeSession(currentRoom, currentRoom.durationMinutes * 60, true);
      // Show post-focus ad for free users (once per session, same rules as solo).
      const sess = roomSessionRef.current;
      if (sess && !isPremium && claimFocusAdSession(sess.sessionId)) {
        setShowRoomAd(true);
        api.setRoomWatchingAd(currentRoom.id, true).catch(() => {});
      }
      // Also transition the local view immediately
      setCurrentRoom((prev) => prev ? { ...prev, status: "completed" } : prev);
    }
  }, [isRunningRoom, sharedRemainingMs, currentRoom, finalizeSession, isPremium]);

  // When the room becomes COMPLETED server-side while my own session is still
  // unfinalized — another participant's timer hit zero first, or the host
  // stopped the room early — finalize here. This guarantees every participant
  // present for the full session gets paid (equal payout) instead of being
  // skipped because their local countdown never reached zero, and that a
  // stopped-early participant is recorded as a give-up rather than a win.
  useEffect(() => {
    if (!user || !currentRoom) return;
    if (pageState !== "room" || currentRoom.status !== "completed") return;
    const sess = roomSessionRef.current;
    if (!sess || sess.finalized) return;
    const mine = currentRoom.participants.find((p) => p.profileId === myProfileId);
    if (!mine) return;
    if (mine.sessionStatus === "completed") {
      // Bill at the room's real end time: if the user closed the tab and the
      // room finished while they were away, the streak/missions belong to the
      // day the focus happened, not the day they came back to finalize.
      finalizeSession(currentRoom, currentRoom.durationMinutes * 60, true, currentRoom.endedAt);
    } else if (mine.sessionStatus === "left") {
      finalizeSession(currentRoom, 0, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageState, currentRoom?.id, currentRoom?.status, user, myProfileId, finalizeSession]);

  // Keep selected energy in a ref so completion closure reads latest
  const selectEnergyRef = useRef<string>(selectedEnergyType);

  // Close the room ad and clear the server-side watching flag.
  const closeRoomAd = useCallback(() => {
    setShowRoomAd(false);
    if (currentRoom) api.setRoomWatchingAd(currentRoom.id, false).catch(() => {});
  }, [currentRoom]);

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleCreateRoom = useCallback(async () => {
    setLoadingAction("creating");
    setError(null);
    try {
      selectEnergyRef.current = selectedEnergyType;
      const room = await api.createFocusRoom(selectedDuration, selectedEnergyType);
      setCurrentRoom(room.room);
      setRoomCode(room.room.code);
      setPageState("room");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.createRoom", "Erro ao criar sala"));
    } finally {
      setLoadingAction(null);
    }
  }, [selectedDuration, selectedEnergyType]);

  const handleJoinRoom = useCallback(async () => {
    if (!roomCode.trim()) { setError(t("rooms.errors.enterCode", "Digite o código da sala")); return; }
    setLoadingAction("joining");
    setError(null);
    try {
      selectEnergyRef.current = selectedEnergyType;
      const result = await api.joinFocusRoom(roomCode, selectedEnergyType);
      setPendingJoinRequest(result.request ?? null);
      setSuccessMessage(t("rooms.toasts.requestSent", "Solicitação enviada ao anfitrião."));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.joinRoom", "Erro ao entrar na sala"));
    } finally {
      setLoadingAction(null);
    }
  }, [roomCode, selectedEnergyType]);

  const handleStartRoom = useCallback(async () => {
    if (!currentRoom || loadingAction !== null) return;
    setLoadingAction("starting");
    setError(null);
    // Unlock the audio context inside this host gesture so the room completion
    // chime is allowed to play later — even from a background tab.
    primeCompletionSound();
    try {
      const result = await api.startFocusRoom(currentRoom.id);
      setCurrentRoom(result.room);
      if (result.serverTime) setServerOffsetMs(new Date(result.serverTime).getTime() - Date.now());
      setNowMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.startRoom", "Erro ao iniciar sala"));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom, loadingAction]);

  const handleTogglePause = useCallback(async () => {
    if (!currentRoom) return;
    setLoadingAction(currentRoom.status === "active" ? "pausing" : "resuming");
    setError(null);
    try {
      const result =
        currentRoom.status === "active"
          ? await api.pauseFocusRoom(currentRoom.id)
          : await api.resumeFocusRoom(currentRoom.id);
      setCurrentRoom(result.room);
      if (result.serverTime) setServerOffsetMs(new Date(result.serverTime).getTime() - Date.now());
      setNowMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.pauseResume", "Erro ao pausar/retomar sala"));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom]);

  const handleLeaveRoom = useCallback(async () => {
    if (!currentRoom) return;
    setLoadingAction("leaving");
    setError(null);
    // Clear any in-progress ad flag before leaving
    setShowRoomAd(false);
    api.setRoomWatchingAd(currentRoom.id, false).catch(() => {});
    try {
      if (currentRoom.status === "active" || currentRoom.status === "paused") {
        // Active/paused: mark as gave up instead of removing from history
        await api.giveUpFocusRoom(currentRoom.id);
        await finalizeSession(currentRoom, 0, false);
        setShowStopConfirm(false);
        setSuccessMessage(t("rooms.toasts.nextTime", "Você consegue mais na próxima."));
        setError(null);
      } else {
        await api.leaveFocusRoom(currentRoom.id);
      }
      setPageState("list");
      fetchRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.leaveRoom", "Erro ao sair da sala"));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom, fetchRooms, finalizeSession]);

  const handleGiveUp = useCallback(() => {
    setShowStopConfirm(true);
  }, []);

  const confirmGiveUp = useCallback(async () => {
    if (!currentRoom) return;
    setLoadingAction("givingup");
    setError(null);
    // Clear any in-progress ad flag
    setShowRoomAd(false);
    api.setRoomWatchingAd(currentRoom.id, false).catch(() => {});
    try {
      await api.giveUpFocusRoom(currentRoom.id);
      await finalizeSession(currentRoom, 0, false);
      // Mark locally as left in the room view
      setCurrentRoom((prev) => prev ? {
        ...prev,
        participants: prev.participants.map((p) => p.profileId === myProfileId ? { ...p, sessionStatus: "left" } : p),
      } : prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.giveUp", "Erro ao desistir"));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom, myProfileId, finalizeSession]);

  const handleCancelRoomGrace = useCallback(async () => {
    if (!currentRoom || !roomGracePeriod) return;
    setLoadingAction("cancelling");
    setError(null);
    try {
      const result = await api.cancelFocusRoomGrace(currentRoom.id);
      setCurrentRoom(result.room);
      const session = roomSessionRef.current;
      if (session) {
        const finalized = { ...session, finalized: true };
        roomSessionRef.current = finalized;
        saveRoomSession(currentRoom.id, finalized);
      }
      setSuccessMessage(t("rooms.toasts.sessionCancelled", "Sessão cancelada."));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.cancelSession", "Não foi possível cancelar a sessão."));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom, roomGracePeriod]);

  const handlePreviewDuration = useCallback((minutes: number) => {
    pendingDurationRef.current = minutes;
    setCurrentRoom((room) => room ? { ...room, durationMinutes: minutes } : room);
  }, []);

  const handleUpdateDuration = useCallback(async (minutes: number) => {
    if (!currentRoom || loadingAction !== null) return;
    setLoadingAction("updating-duration");
    try {
      const result = await api.updateRoomDuration(currentRoom.id, minutes);
      pendingDurationRef.current = null;
      setCurrentRoom(result.room);
    } catch (err) {
      pendingDurationRef.current = null;
      setError(err instanceof Error ? err.message : t("rooms.errors.syncDuration", "Não foi possível sincronizar a duração da sala."));
    }
    finally { setLoadingAction(null); }
  }, [currentRoom, loadingAction]);

  const handleSelectEnergy = useCallback(async (energyType: string) => {
    if (!currentRoom || !user) return;
    setSelectedEnergyType(energyType);
    selectEnergyRef.current = energyType;
    try {
      const result = await api.selectEnergy(currentRoom.id, energyType);
      setCurrentRoom(result.room);
    } catch {
      // silent
    }
  }, [currentRoom, user]);

  const handleOpenEnergyPicker = useCallback(() => {
    if (!ownedAurasLoaded) return;
    setShowEnergyPicker(true);
  }, [ownedAurasLoaded]);

  const copyToClipboard = useCallback(() => {
    if (!currentRoom) return;
    navigator.clipboard.writeText(currentRoom.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [currentRoom]);

  const shareRoom = useCallback(() => {
    if (!currentRoom) return;
    setShowShare(true);
  }, [currentRoom]);

  const handleDeleteRoom = useCallback(async () => {
    if (!roomToDelete) return;
    setLoadingAction("deleting");
    setError(null);
    try {
      await api.deleteFocusRoom(roomToDelete.id);
      setRooms((prev) => prev.filter((r) => r.id !== roomToDelete.id));
      if (currentRoom?.id === roomToDelete.id) {
        setCurrentRoom(null);
        setPageState("list");
      }
      setSuccessMessage(t("rooms.toasts.roomDeleted", "Sala excluída com sucesso."));
      setShowDeleteConfirm(false);
      setRoomToDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.deleteRoom", "Erro ao excluir sala"));
    } finally {
      setLoadingAction(null);
    }
  }, [roomToDelete, currentRoom]);

  const handleStopRoom = useCallback(async () => {
    if (!currentRoom) return;
    setLoadingAction("stopping");
    setError(null);
    try {
      const result = await api.stopFocusRoom(currentRoom.id);
      setCurrentRoom(result.room);
      setNowMs(Date.now());
      setShowStopConfirm(false);
      // "Parar" is scoped to the host's own outcome: finalize ONLY the host's
      // session as a give-up (no energy planted, no completion reward). The
      // shared room timer keeps running for everyone else.
      await finalizeSession(currentRoom, 0, false);
      setSuccessMessage(t("rooms.toasts.stoppedHost", "Você consegue mais na próxima. A sala continua para os outros participantes."));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.stopSession", "Erro ao encerrar a sessão"));
      setShowStopConfirm(false);
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom, finalizeSession]);

  const handleRestartRoom = useCallback(async () => {
    if (!currentRoom) return;
    setLoadingAction("restarting");
    setError(null);
    try {
      const result = await api.restartFocusRoom(currentRoom.id);
      // The room enters the "restarting" state: every still-present participant
      // gets a Confirm/Cancel prompt and the room only flips back to active
      // (fresh countdown, elapsed_seconds=0) once EVERYONE confirms — done
      // server-side in respondToRestart → maybeFinalizeRestart.
      setCurrentRoom(result.room);
      setSuccessMessage(t("rooms.toasts.restartRequested", "Pedido enviado! Aguardando a confirmação dos participantes..."));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.restartRoom", "Erro ao reiniciar a sala"));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom]);

  // Participant answers the host's "Play Again" prompt: confirm joins the next
  // round (the room restarts automatically once everyone confirmed); cancel
  // marks the user as left and takes them back to the room list.
  const handleRespondRestart = useCallback(async (accepted: boolean) => {
    if (!currentRoom) return;
    setLoadingAction(accepted ? "restart-accept" : "restart-decline");
    setError(null);
    try {
      await api.respondToRestart(currentRoom.id, accepted);
      if (accepted) {
        setSuccessMessage(t("rooms.toasts.restartConfirmed", "Confirmado! A nova sessão começa quando todos confirmarem."));
      } else {
        setCurrentRoom(null);
        setPageState("list");
        fetchRooms();
        setSuccessMessage(t("rooms.toasts.youLeft", "Você saiu da sala."));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.respondRestart", "Erro ao responder ao reinício"));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom, fetchRooms]);

  // Host aborts a pending "Play Again" request: the room returns to 'completed'
  // and every answer is reset, so the host can ask again later.
  const handleCancelRestart = useCallback(async () => {
    if (!currentRoom) return;
    setLoadingAction("restart-cancel");
    setError(null);
    try {
      const result = await api.cancelRestart(currentRoom.id);
      setCurrentRoom(result.room);
      setSuccessMessage(t("rooms.toasts.restartCancelled", "Reinício cancelado. A sala continua concluída."));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rooms.errors.cancelRestart", "Erro ao cancelar o reinício"));
    } finally {
      setLoadingAction(null);
    }
  }, [currentRoom]);

  const handleViewRoom = useCallback((room: FocusRoom) => {
    setShowCompletion(false);
    setLastCoins(0);
    setCurrentRoom(room);
    setPageState("room");
  }, []);

  const handleRequestDeleteRoom = useCallback((room: FocusRoom) => {
    if (room.status === "active" || room.status === "paused") {
      setError(t("rooms.errors.deleteActive", "Não é possível excluir uma sala em andamento"));
      return;
    }
    setRoomToDelete(room);
    setShowDeleteConfirm(true);
  }, []);

  // Listing derivation: counts per filter bucket + active-first ordering.
  // Pure and non-mutating — `rooms` state (and server data) is untouched.
  const roomFilterCounts = useMemo(() => countFocusRoomsByFilter(rooms), [rooms]);
  const visibleRooms = useMemo(() => selectFocusRooms(rooms, roomFilter), [rooms, roomFilter]);
  const roomFilterOptions: { value: FocusRoomListFilter; label: string; count: number }[] = [
    { value: "all", label: t("rooms.filter.all", "Todas"), count: roomFilterCounts.all },
    { value: "active", label: t("rooms.filter.active", "Ativas"), count: roomFilterCounts.active },
    { value: "expired", label: t("rooms.filter.expired", "Expiradas"), count: roomFilterCounts.expired },
  ];

  // ═══════════════════════ VIEWS ═══════════════════════
  const renderListView = () => (
    <motion.div variants={listStagger} initial="hidden" animate="show" className="space-y-6">
      {/* Primary actions — glass buttons */}
      <motion.div variants={roomCard} className="flex flex-wrap items-center gap-3">
        <motion.button
          onClick={() => setPageState("create")}
          whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-medium text-[var(--text)] backdrop-blur-md transition-[border-color,background-color,box-shadow] duration-200 hover:border-[var(--accent)]/30 hover:bg-white/[0.08] hover:shadow-[0_0_20px_rgba(113,212,255,0.3)]"
        >
          <Plus size={16} className="text-[var(--accent)]" /> {t("rooms.actions.createRoom", "Criar sala")}
        </motion.button>
        <motion.button
          onClick={() => setPageState("join")}
          whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-medium text-[var(--text)] backdrop-blur-md transition-[border-color,background-color,box-shadow] duration-200 hover:border-[var(--accent)]/30 hover:bg-white/[0.08] hover:shadow-[0_0_20px_rgba(113,212,255,0.3)]"
        >
          <UserPlus size={16} className="text-[var(--accent)]" /> {t("rooms.actions.joinRoom", "Entrar em sala")}
        </motion.button>
      </motion.div>

      {/* Filter tabs — counts follow the loaded rooms; filtering is view-only */}
      {!loadingRooms && rooms.length > 0 && (
        <motion.div variants={roomCard} className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar salas">
          {roomFilterOptions.map((option) => {
            const selected = roomFilter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                onClick={() => setRoomFilter(option.value)}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium backdrop-blur-md transition-[border-color,background-color,box-shadow,color] duration-200 ${
                  selected
                    ? "border-[var(--accent)]/40 bg-[var(--accent-bg)] text-[var(--accent)] shadow-[0_0_16px_rgba(113,212,255,0.18)]"
                    : "border-white/10 bg-white/[0.04] text-[var(--text-muted)] hover:border-white/20 hover:text-[var(--text)]"
                }`}
              >
                {option.label}
                <span
                  className={`rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums ${
                    selected ? "bg-[var(--accent)]/20 text-[var(--accent)]" : "bg-white/[0.06] text-[var(--text-faint)]"
                  }`}
                >
                  {option.count}
                </span>
              </button>
            );
          })}
        </motion.div>
      )}

      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {loadingRooms ? (
          <>
            <span className="sr-only" role="status">Carregando salas…</span>
            {[0, 1, 2].map((skeleton) => (
              <div key={skeleton} aria-hidden className="glass-card flex h-full min-h-[148px] flex-col gap-3 rounded-2xl p-4">
                <div className="h-5 w-16 rounded-md bg-white/[0.07]" />
                <div className="h-4 w-2/3 rounded bg-white/[0.06]" />
                <div className="h-3 w-1/3 rounded bg-white/[0.05]" />
                <div className="mt-auto h-8 rounded-lg bg-white/[0.05]" />
              </div>
            ))}
          </>
        ) : visibleRooms.length > 0 ? (
          <AnimatePresence initial={false}>
            {visibleRooms.map((room) => (
              <RoomListCard
                key={room.id}
                room={room}
                isHost={room.hostProfileId === myProfileId}
                pendingCount={pendingCounts[room.id] ?? 0}
                remainingMs={
                  room.status === "active" || room.status === "paused"
                    ? focusRoomRemainingMs(room, nowMs)
                    : null
                }
                onView={handleViewRoom}
                onDeleteRequest={handleRequestDeleteRoom}
              />
            ))}
          </AnimatePresence>
        ) : (
          <motion.div variants={roomCard} className="glass-card col-span-full flex flex-col items-center justify-center gap-4 px-6 py-10 text-center">
            <div className="relative">
              <div className="absolute inset-0 rounded-full bg-[var(--accent-glow)] blur-2xl" />
              <div className="relative grid h-14 w-14 place-items-center rounded-2xl border border-white/10 bg-white/5 backdrop-blur-lg">
                <DoorOpen size={24} className="text-[var(--accent)]" />
              </div>
            </div>
            {rooms.length === 0 ? (
              <>
                <div>
                  <p className="text-sm font-semibold text-[var(--text)]">{t("rooms.empty.noneActiveTitle", "Nenhuma sala ativa no momento")}</p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">{t("rooms.empty.noneActiveBody", "Crie uma sala ou junte-se a um código compartilhado por um amigo.")}</p>
                </div>
                <motion.button
                  onClick={() => setPageState("create")}
                  whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                  className="primary-button"
                >
                  <Plus size={16} /> {t("rooms.actions.createRoom", "Criar sala")}
                </motion.button>
              </>
            ) : (
              <>
                <div>
                  <p className="text-sm font-semibold text-[var(--text)]">
                    {roomFilter === "active" ? t("rooms.empty.noActiveTitle", "Nenhuma sala ativa") : t("rooms.empty.noExpiredTitle", "Nenhuma sala expirada")}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {roomFilter === "active"
                      ? t("rooms.empty.noActiveBody", "Nenhuma das suas salas está em andamento agora.")
                      : t("rooms.empty.noExpiredBody", "Nenhuma sala foi concluída ou expirou ainda.")}
                  </p>
                </div>
                <motion.button
                  onClick={() => setRoomFilter("all")}
                  whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-[var(--text)] backdrop-blur-md transition-colors hover:border-[var(--accent)]/30 hover:bg-white/[0.08]"
                >
                  {t("rooms.actions.viewAll", "Ver todas as salas")}
                </motion.button>
              </>
            )}
          </motion.div>
        )}
      </div>
    </motion.div>
  );

  const renderCreateView = () => (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex items-center gap-2">
        <button onClick={() => setPageState("list")} className="flex items-center gap-1 text-[var(--text-faint)] hover:text-[var(--text)] transition-colors">
          <ChevronLeft size={16} /> {t("rooms.actions.back", "Voltar")}
        </button>
      </div>
      <div className="panel p-6">
        <h2 className="font-display text-xl mb-6">{t("rooms.create.title", "Criar Sala de Foco")}</h2>
        <div className="space-y-5">
          <div className="flex flex-col items-center">
            <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2">{t("rooms.create.durationEnergy", "Duração e energia")}</label>
            <div className="relative mx-auto pt-2" style={{ width: CREATE_RING_SIZE, maxWidth: "100%", aspectRatio: "1 / 1" }}>
              <CircularDurationPicker
                value={selectedDuration}
                onChange={setSelectedDuration}
                maxDurationMinutes={FOCUS_DURATION_MAX_MINUTES}
                snapIncrement={FOCUS_DURATION_SNAP_MINUTES}
                minMinutes={FOCUS_DURATION_MIN_MINUTES}
                size={CREATE_RING_SIZE}
                accentColor={selectedEnergyCfg.accent}
                centerContent={<></>}
              />
              <EnergyRingCenter
                energyType={selectedEnergyType}
                ringSize={CREATE_RING_SIZE}
                stage="full"
                onPick={handleOpenEnergyPicker}
              />
            </div>
            <FocusDurationReadout
              minutes={selectedDuration}
              fontSize={34}
            />
            <span className="mt-2 text-[9px] uppercase tracking-[0.08em] text-[var(--text-faint)]">
              {t("rooms.create.tapEnergy", "toque no centro para trocar a energia")}
            </span>
          </div>
          <div className="pt-4">
            <motion.button onClick={handleCreateRoom} disabled={loadingAction === "creating"} whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} className="primary-button w-full">
              {loadingAction === "creating" ? <Loader2 size={16} className="animate-spin" /> : <><Play size={16} /> {t("rooms.create.submit", "Criar Sala")}</>}
            </motion.button>
          </div>
        </div>
      </div>
    </motion.div>
  );

  const renderJoinView = () => (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex items-center gap-2">
        <button onClick={() => setPageState("list")} className="flex items-center gap-1 text-[var(--text-faint)] hover:text-[var(--text)] transition-colors">
          <ChevronLeft size={16} /> {t("rooms.actions.back", "Voltar")}
        </button>
      </div>
      <div className="panel p-6">
        <h2 className="font-display text-xl mb-6">{t("rooms.join.title", "Entrar em Sala")}</h2>
        <div className="space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2">{t("rooms.join.codeLabel", "Código da Sala (6 caracteres)")}</label>
            <div className="flex gap-2">
              <input value={roomCode} onChange={(e) => setRoomCode(e.target.value.toUpperCase().slice(0, 6))} placeholder="ABC123" className="auth-input flex-1 text-center text-lg tracking-widest" />
            </div>
          </div>
          <div className="flex flex-col items-center">
            <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-3">{t("rooms.join.energyOptional", "Sua energia (opcional)")}</label>
            <div
              className="relative rounded-full"
              style={{
                width: JOIN_RING_SIZE,
                height: JOIN_RING_SIZE,
                boxShadow: `0 0 24px ${selectedEnergyCfg.glow}`,
                border: `2px solid ${selectedEnergyCfg.accent}44`,
              }}
            >
              <EnergyRingCenter
                energyType={selectedEnergyType}
                ringSize={JOIN_RING_SIZE}
                stage="full"
                onPick={handleOpenEnergyPicker}
              />
            </div>
            <span className="mt-2 text-[10px] font-medium" style={{ color: selectedEnergyCfg.accent }}>
              {selectedEnergyCfg.label}
            </span>
            <span className="mt-1 text-[9px] uppercase tracking-[0.08em] text-[var(--text-faint)]">
              {t("rooms.join.tapToChange", "toque para trocar")}
            </span>
          </div>
          <div className="pt-4">
            <motion.button onClick={handleJoinRoom} disabled={loadingAction === "joining" || !roomCode.trim()} whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} className="primary-button w-full">
              {loadingAction === "joining" ? <Loader2 size={16} className="animate-spin" /> : <><Users size={16} /> {t("rooms.join.submit", "Entrar na Sala")}</>}
            </motion.button>
          </div>
        </div>
      </div>
    </motion.div>
  );

  // ── Room detail view ───────────────────────────────────────────────────────

  const renderRoomView = () => {
    if (!currentRoom || !user) return null;
    if (!myProfileId) {
      return (
        <div className="flex items-center justify-center py-16">
          <Loader2 size={20} className="animate-spin text-[var(--accent)]" />
        </div>
      );
    }
    const room = currentRoom;
    const isHost = room.hostProfileId === myProfileId;
    const myParticipant = room.participants.find((p) => p.profileId === myProfileId);
    const myEnergy = myParticipant?.selectedEnergyType || selectedEnergyType;
    const myProgress = sharedRemainingMs != null
      ? Math.max(0, Math.min(100, ((totalMs - sharedRemainingMs) / totalMs) * 100))
      : room.status === "completed" ? 100 : 0;
    const totalFocusedSec = room.durationMinutes * 60;
    const elapsedFocusedSec = myProgress > 0 ? Math.round((myProgress / 100) * totalFocusedSec) : 0;
    const running = room.status === "active" || room.status === "paused";
    const paused = room.status === "paused";
    const completed = room.status === "completed";

    return (
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
        {/* Header: back + room code + copy/share */}
        <div className="sticky top-0 z-20 -mx-2 flex items-center gap-2 bg-[var(--bg-primary)]/95 px-2 py-3 backdrop-blur-md">
          <button onClick={() => { setCurrentRoom(null); setPageState("list"); }} className="flex items-center gap-1 text-[var(--text-faint)] hover:text-[var(--text)] transition-colors">
            <ChevronLeft size={16} /> {t("rooms.actions.back", "Voltar")}
          </button>
          <div className="ml-auto flex items-center gap-2">
            <span className="px-3 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] font-mono text-[var(--text)] tracking-widest">
              {room.code}
            </span>
            <button onClick={copyToClipboard} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] text-[10px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? t("rooms.room.copied", "Copiado!") : t("rooms.room.copy", "Copiar")}
            </button>
            <button onClick={shareRoom} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] text-[10px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors" title={t("rooms.room.share", "Compartilhar")}>
              <Share2 size={12} /> {t("rooms.room.share", "Compartilhar")}
            </button>
            {isHost && (
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  if (room.status === "active" || room.status === "paused") {
                    setError(t("rooms.errors.deleteActive", "Não é possível excluir uma sala em andamento"));
                    return;
                  }
                  setRoomToDelete(room);
                  setShowDeleteConfirm(true);
                }}
                disabled={loadingAction === "deleting" || room.status === "active" || room.status === "paused"}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-500/25 bg-red-500/10 text-[10px] text-red-400 hover:bg-red-500/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title={room.status === "active" || room.status === "paused" ? t("rooms.card.deleteDisabled", "Sala em andamento") : t("rooms.card.deleteTitle", "Excluir sala")}
              >
                {loadingAction === "deleting" ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} {t("rooms.room.delete", "Excluir")}
              </motion.button>
            )}
          </div>
        </div>

        <div className="panel p-6">
          {/* Status */}
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-display text-xl">
              {room.status === "waiting" ? t("rooms.room.statusWaiting", "Sala de Foco") :
               room.status === "active" ? t("rooms.room.statusActive", "Foco em Grupo") :
               room.status === "paused" ? t("rooms.room.statusPaused", "Sessão Pausada") :
               room.status === "confirming" ? t("rooms.room.statusConfirming", "Confirmando Reinício") :
               room.status === "restarting" ? t("rooms.room.statusRestarting", "Reiniciando") : t("rooms.room.statusCompleted", "Sessão Concluída")}
            </h2>
            <span className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
              {room.status === "waiting" && <><Clock size={12} /> {t("rooms.room.pillWaiting", "Aguardando início")}</>}
              {room.status === "active" && <motion.span animate={{ opacity: [1, 0.5, 1] }} transition={{ duration: 1.5, repeat: Infinity }} className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-green-400" /> {t("rooms.room.pillActive", "Em andamento")}</motion.span>}
              {room.status === "paused" && <motion.span animate={{ opacity: [1, 0.5, 1] }} transition={{ duration: 1.5, repeat: Infinity }} className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" /> {t("rooms.room.pillPaused", "Pausada")}</motion.span>}
              {room.status === "confirming" && <motion.span animate={{ opacity: [1, 0.5, 1] }} transition={{ duration: 1.5, repeat: Infinity }} className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" /> {t("rooms.status.confirming", "Confirmando")}</motion.span>}
              {room.status === "restarting" && <motion.span animate={{ opacity: [1, 0.5, 1] }} transition={{ duration: 1.5, repeat: Infinity }} className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" /> {t("rooms.status.restarting", "Reiniciando")}</motion.span>}
              {room.status === "completed" && <><CheckCircle size={12} className="text-green-400" /> {t("rooms.status.completed", "Concluída")}</>}
            </span>
          </div>

          {/* Participants row + invite slot */}
          <div className="mb-6">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-3 block">{t("rooms.room.participants", "Participantes")}</span>
            <div className="flex items-center gap-3 flex-wrap">
              {room.participants.map((p) => {
                return (
                  <div key={p.id} className="flex flex-col items-center gap-1">
                    <RoomAvatar profile={p.profile} energyType={p.selectedEnergyType} size={44} muted={p.sessionStatus === "left"} dimmed={p.sessionStatus === "left"} />
                    <span className="text-[9px] text-[var(--text-muted)] max-w-[52px] truncate">{p.profile?.displayName || "Anônimo"}</span>
                    {(p.sessionStatus === "completed") && <span className="text-[9px] text-green-400">{t("rooms.room.doneShort", "Concluiu")}</span>}
                    {p.sessionStatus === "left" && <span className="text-[9px] text-red-400">{t("rooms.room.leftShort", "Saiu")}</span>}
                    {p.sessionStatus === "focusing" && <span className="text-[9px] text-cyan-200">{paused ? t("rooms.room.pausedShort", "Pausado") : t("rooms.room.focusingShort", "Focando")}</span>}
                  </div>
                );
              })}
              {/* "+" invite slot — only meaningful while the room is live */}
              {(room.status === "waiting" || room.status === "active" || room.status === "paused" || room.status === "confirming") && (
                <button onClick={shareRoom} className="flex flex-col items-center gap-1" title={t("rooms.room.invite", "Convidar")}>
                  <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                    className="w-11 h-11 rounded-full border-2 border-dashed border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors">
                    <UserPlus size={18} />
                  </motion.div>
                  <span className="text-[9px] text-[var(--text-faint)]">{t("rooms.room.invite", "Convidar")}</span>
                </button>
              )}
              {room.participants.length === 0 && (
                <p className="text-[10px] text-[var(--text-muted)] mt-1">{t("rooms.room.shareCodeHint", "Compartilhe o código com seus amigos para começar.")}</p>
              )}
            </div>
          </div>

          {isHost && ownerRequests.length > 0 && (
            <div className="mb-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] p-4">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-3 block">{t("rooms.room.joinRequests", "Solicitações de entrada")}</span>
              <div className="space-y-2">
                {ownerRequests.map((joinRequest) => (
                  <div key={joinRequest.id} className="flex items-center gap-3">
                    <RoomAvatar profile={joinRequest.requester} size={34} />
                    <span className="text-sm text-[var(--text)] flex-1 truncate">{joinRequest.requester?.displayName || "Anônimo"}</span>
                    <button onClick={() => api.respondToFocusRoomRequest(room.id, joinRequest.id, "accept").then(() => setOwnerRequests((items) => items.filter((item) => item.id !== joinRequest.id))).catch((err: unknown) => setError(err instanceof Error ? err.message : t("rooms.errors.accept", "Erro ao aceitar")))} className="rounded-lg bg-green-500/15 px-3 py-1.5 text-xs text-green-400">{t("rooms.actions.accept", "Aceitar")}</button>
                    <button onClick={() => api.respondToFocusRoomRequest(room.id, joinRequest.id, "reject").then(() => setOwnerRequests((items) => items.filter((item) => item.id !== joinRequest.id))).catch((err: unknown) => setError(err instanceof Error ? err.message : t("rooms.errors.decline", "Erro ao recusar")))} className="rounded-lg bg-red-500/15 px-3 py-1.5 text-xs text-red-400">{t("rooms.actions.decline", "Recusar")}</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Shared circle */}
          <div className="flex flex-col items-center">
            <div className="relative" style={{ width: RING_SIZE, maxWidth: "100%" }}>
              <SharedRing
                room={room}
                isHost={isHost}
                onDurationChange={handlePreviewDuration}
                onDurationCommit={handleUpdateDuration}
                disabled={loadingAction !== null}
                remainingMs={running ? sharedRemainingMs : null}
                myEnergy={myEnergy}
              />

              {/* Center energy image */}
              <GrowingEnergyIcon
                energyType={myEnergy}
                ringSize={RING_SIZE}
                elapsedSeconds={elapsedFocusedSec}
                totalSeconds={totalFocusedSec}
                previewFullStage={room.status === "waiting"}
                extinguished={myParticipant?.sessionStatus === "left"}
                dimmed={running && myParticipant?.sessionStatus === "left"}
                onPick={
                  room.status !== "completed" && myParticipant?.sessionStatus !== "left"
                    ? handleOpenEnergyPicker
                    : undefined
                }
              />
            </div>

            {/* Countdown / duration label */}
            <div className="flex flex-col items-center">
              <FocusDurationReadout
                minutes={room.durationMinutes}
                remainingSeconds={Math.ceil((sharedRemainingMs ?? 0) / 1000)}
                active={running}
                paused={paused}
                pausedLabel={t("rooms.room.pausedLabel", "pausada")}
                runningLabel={roomGracePeriod ? t("rooms.room.graceLabel", "PERÍODO DE CANCELAMENTO") : t("rooms.room.runningLabel", "em andamento")}
              />
              {paused && (
                <span className="mt-1 flex items-center gap-1 text-[10px] text-amber-400">
                  <Pause size={11} /> {t("rooms.room.hostPaused", "O anfitrião pausou a sessão")}
                </span>
              )}
              {room.status === "waiting" && !isHost && (
                <span className="mt-1 text-[10px] text-[var(--text-muted)]">{t("rooms.room.hostDuration", "Duração definida pelo anfitrião")}</span>
              )}
            </div>

            <div className="mt-4 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <span className="italic">{t("rooms.room.tapCircle", "toque no círculo para trocar sua energia")}</span>
            </div>
          </div>

          {/* Live progress panel — active/paused session */}
          {(room.status === "active" || room.status === "paused" || room.status === "confirming") && room.participants.length > 0 && (
            <div className="mt-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] p-4">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-3 block">{t("rooms.room.progress", "Progresso da sala")}</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {room.participants.map((p) => {
                  const isMe = p.profileId === myProfileId;
                  const prog = p.sessionStatus === "left" ? 0 : p.sessionStatus === "completed" ? 100 : myProgress;
                  const size = 48;
                  const r = (size - 8) / 2;
                  const c = 2 * Math.PI * r;
                  const arc = (prog / 100) * c;
                  const color = p.sessionStatus === "left" ? "#ff5a5a" : p.sessionStatus === "completed" ? "#4ade80" : (ENERGY_CONFIGS[p.selectedEnergyType as EnergyType]?.accent ?? "var(--accent)");
                  return (
                    <div key={p.id} className="flex items-center gap-2.5">
                      <div className="relative" style={{ width: size, height: size }}>
                        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }}>
                          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border-subtle)" strokeWidth={4} opacity={0.4} />
                          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" strokeDasharray={`${arc} ${c - arc}`} />
                        </svg>
                        <div className="absolute inset-[6px] rounded-full overflow-hidden">
                          {p.profile?.photoUrl ? (
                            <Image src={p.profile.photoUrl} alt={p.profile.displayName} width={size} height={size} className="w-full h-full object-cover" unoptimized />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[var(--accent)] to-[var(--orange)]">
                              <span className="text-[10px] font-bold text-white">{p.profile?.displayName?.charAt(0) || "?"}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-medium text-[var(--text)] truncate">{p.profile?.displayName || "Anônimo"}{isMe ? " (você)" : ""}</p>
                        <p className="text-[8px]" style={{ color }}>
                          {p.sessionStatus === "left" ? t("rooms.room.gaveUp", "Desistiu") : p.sessionStatus === "completed" ? t("rooms.room.done", "Concluído") : room.status === "confirming" ? (p.restartChoice === "confirmed" ? t("rooms.room.confirmed", "Confirmado") : t("rooms.room.awaiting", "Aguardando")) : `${Math.round(prog)}%`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Completion celebration */}
          <AnimatePresence>
            {showCompletion && completed && (
              <motion.div
                initial={{ opacity: 0, y: 16, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12, scale: 0.95 }}
                transition={{ type: "spring", stiffness: 340, damping: 24 }}
                className="mt-6 rounded-2xl border p-4 flex flex-col items-center gap-3 text-center"
                style={{ borderColor: `${ENERGY_CONFIGS[myEnergy as EnergyType].accent}33`, background: `${ENERGY_CONFIGS[myEnergy as EnergyType].accent}0f` }}
              >
                <span className="text-xs uppercase tracking-widest text-[var(--text-faint)]">{t("rooms.completion.title", "Sessão concluída!")}</span>
                <div className="flex items-center gap-2">
                  <CoinIcon size={18} />
                  <span className="font-mono font-bold text-[#ffb86b] text-lg">{"+" + lastCoins + " " + t("rooms.completion.coins", "moedas")}</span>
                </div>
                <p className="text-[10px] text-[var(--text-muted)]">{t("rooms.completion.planted", "Sua energia foi plantada no seu Meu Jardim e conta para seus objetivos e quests diárias.")}</p>
                <button onClick={() => setShowCompletion(false)} className="rounded-full px-6 py-2 text-sm font-bold text-[var(--bg-primary)] hover:opacity-90 transition-opacity"
                  style={{ background: ENERGY_CONFIGS[myEnergy as EnergyType].accent }}>
                  {t("rooms.completion.claim", "Resgatar moedas")}
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Controls */}
          <div className="mt-8 space-y-3">
            {/* Host while waiting: primary "Iniciar sessão para todos" + a
                secondary Sair so the host can back out before starting. */}
            {room.status === "waiting" && isHost && (
              <div className="space-y-2">
                <motion.button onClick={handleStartRoom} disabled={loadingAction !== null} whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} className="primary-button w-full">
                  {loadingAction === "starting" ? <Loader2 size={16} className="animate-spin" /> : <><Play size={16} /> {t("rooms.room.startForAll", "Iniciar sessão para todos")}</>}
                </motion.button>
                <button onClick={handleLeaveRoom} disabled={loadingAction === "leaving"} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-red-400 transition-colors">
                  {loadingAction === "leaving" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.leave", "Sair da Sala")}
                </button>
              </div>
            )}
            {room.status === "waiting" && !isHost && myParticipant && (
              <div className="flex flex-col items-center gap-2 py-3">
                <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.6, repeat: Infinity }} className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                  <Loader2 size={14} className="animate-spin" /> {t("rooms.room.waitingHost", "Aguardando o anfitrião iniciar...")}
                </motion.div>
              </div>
            )}

            {(room.status === "active" || room.status === "paused" || room.status === "completed") && myParticipant?.sessionStatus !== "left" && (
              <>
                {myParticipant?.sessionStatus === "completed" && (
                  <div className="text-center text-[10px] text-green-400 flex items-center gap-1 justify-center">
                    <CheckCircle size={12} /> {t("rooms.room.youCompleted", "Você concluiu esta sessão")}
                  </div>
                )}
                {(room.status === "active" || room.status === "paused") && myParticipant?.sessionStatus === "focusing" && (
                  <button
                    onClick={() => roomGracePeriod ? void handleCancelRoomGrace() : handleGiveUp()}
                    disabled={loadingAction === "givingup" || loadingAction === "cancelling"}
                    className={`w-full rounded-xl border px-4 py-3 text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 ${
                      roomGracePeriod
                        ? "border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] text-[var(--text)]"
                        : "border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                    }`}
                  >
                    {loadingAction === "givingup" || loadingAction === "cancelling"
                      ? <Loader2 size={16} className="animate-spin" />
                      : roomGracePeriod
                        ? <>
                            <span>{t("rooms.room.cancelGrace", "Cancelar") + ` (${roomGraceSecondsRemaining}s)`}</span>
                            <svg aria-hidden="true" className="-rotate-90" width="18" height="18" viewBox="0 0 24 24">
                              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".22" strokeWidth="2" />
                              <circle
                                cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2"
                                strokeDasharray={`${2 * Math.PI * 9 * (roomGraceSecondsRemaining / GRACE_PERIOD_SECONDS)} ${2 * Math.PI * 9}`}
                                strokeLinecap="round"
                              />
                            </svg>
                          </>
                        : <><X size={15} /> {t("rooms.room.giveUpSession", "Desistir da sessão")}</>}
                  </button>
                )}
              </>
            )}

            {/* Completed → "Play Again". Only the host can restart; everyone
                else waits for the admin and can leave the room. Everyone still
                present gets reset to "focusing" when the host restarts, and the
                timer restarts from the full duration. */}
            {room.status === "completed" && myParticipant?.sessionStatus !== "left" && (
              isHost ? (
                <div className="space-y-2">
                  <motion.button
                    onClick={handleRestartRoom}
                    disabled={loadingAction === "restarting"}
                    whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
                    className="primary-button w-full"
                  >
                    {loadingAction === "restarting" ? <Loader2 size={16} className="animate-spin" /> : <><Play size={16} /> {t("rooms.room.playAgain", "Jogar novamente")}</>}
                  </motion.button>
                  <button onClick={handleLeaveRoom} disabled={loadingAction === "leaving"} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-red-400 transition-colors">
                    {loadingAction === "leaving" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.leave", "Sair da Sala")}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.6, repeat: Infinity }} className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                    <Loader2 size={14} className="animate-spin" /> {t("rooms.room.waitingHostRestart", "Aguardando o anfitrião iniciar outra sessão...")}
                  </motion.div>
                  <button onClick={handleLeaveRoom} disabled={loadingAction === "leaving"} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-red-400 transition-colors">
                    {loadingAction === "leaving" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.leave", "Sair da Sala")}
                  </button>
                </div>
              )
            )}

            {/* Confirming → the host asked to "Play Again": every still-present
                participant must Confirm (join the next round) or Cancel (leave
                the room). The room flips back to active — with the countdown
                reset — only after EVERYONE confirms; the host sees live
                progress and can abort the request. */}
            {room.status === "confirming" && myParticipant?.sessionStatus !== "left" && (
              isHost ? (
                <div className="space-y-2">
                  <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.6, repeat: Infinity }} className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                    <Loader2 size={14} className="animate-spin" />
                    {t("rooms.room.awaitingConfirmations", "Aguardando confirmações") + ` (${room.participants.filter((p) => p.sessionStatus !== "left" && p.restartChoice === "confirmed").length}/${room.participants.filter((p) => p.sessionStatus !== "left").length})...`}
                  </motion.div>
                  <button onClick={handleCancelRestart} disabled={loadingAction === "restart-cancel"} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-red-400 transition-colors">
                    {loadingAction === "restart-cancel" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.cancelRestart", "Cancelar reinício")}
                  </button>
                </div>
              ) : myParticipant?.restartChoice === "confirmed" ? (
                <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.6, repeat: Infinity }} className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                  <Loader2 size={14} className="animate-spin" /> {t("rooms.room.confirmedWaitingOthers", "Confirmado! Aguardando os demais participantes...")}
                </motion.div>
              ) : (
                <div className="space-y-2">
                  <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-3 text-sm text-[var(--text)]">
                    {t("rooms.restartPrompt.prefix", "O anfitrião quer jogar novamente — nova sessão de ") + room.durationMinutes + t("rooms.restartPrompt.suffix", " min. Confirme para participar ou cancele para sair da sala.")}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <motion.button
                      onClick={() => handleRespondRestart(true)}
                      disabled={loadingAction !== null}
                      whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
                      className="primary-button"
                    >
                      {loadingAction === "restart-accept" ? <Loader2 size={16} className="animate-spin" /> : <><Check size={16} /> {t("rooms.actions.confirm", "Confirmar")}</>}
                    </motion.button>
                    <button
                      onClick={() => handleRespondRestart(false)}
                      disabled={loadingAction !== null}
                      className="w-full rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-400 font-medium flex items-center justify-center gap-2 transition-colors hover:bg-red-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loadingAction === "restart-decline" ? <Loader2 size={16} className="animate-spin" /> : <><X size={16} /> {t("rooms.room.cancelAndLeave", "Cancelar e sair")}</>}
                    </button>
                  </div>
                </div>
              )
            )}

            {/* Restarting → the host asked to "Play Again": every still-present
                participant must Confirm (join the next round) or Cancel (leave
                the room). The room flips back to active — with the countdown
                reset — only after EVERYONE confirms; the host sees live
                progress and can abort the request. */}
            {room.status === "restarting" && myParticipant?.sessionStatus !== "left" && (
              isHost ? (
                <div className="space-y-2">
                  <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.6, repeat: Infinity }} className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                    <Loader2 size={14} className="animate-spin" />
                    {t("rooms.room.awaitingConfirmations", "Aguardando confirmações") + ` (${room.participants.filter((p) => p.sessionStatus !== "left" && p.restartChoice === "confirmed").length}/${room.participants.filter((p) => p.sessionStatus !== "left").length})...`}
                  </motion.div>
                  <button onClick={handleCancelRestart} disabled={loadingAction === "restart-cancel"} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-red-400 transition-colors">
                    {loadingAction === "restart-cancel" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.cancelRestart", "Cancelar reinício")}
                  </button>
                </div>
              ) : myParticipant?.restartChoice === "confirmed" ? (
                <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.6, repeat: Infinity }} className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                  <Loader2 size={14} className="animate-spin" /> {t("rooms.room.confirmedWaitingOthers", "Confirmado! Aguardando os demais participantes...")}
                </motion.div>
              ) : (
                <div className="space-y-2">
                  <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-3 text-sm text-[var(--text)]">
                    {t("rooms.restartPrompt.prefix", "O anfitrião quer jogar novamente — nova sessão de ") + room.durationMinutes + t("rooms.restartPrompt.suffix", " min. Confirme para participar ou cancele para sair da sala.")}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <motion.button
                      onClick={() => handleRespondRestart(true)}
                      disabled={loadingAction !== null}
                      whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
                      className="primary-button"
                    >
                      {loadingAction === "restart-accept" ? <Loader2 size={16} className="animate-spin" /> : <><Check size={16} /> {t("rooms.actions.confirm", "Confirmar")}</>}
                    </motion.button>
                    <button
                      onClick={() => handleRespondRestart(false)}
                      disabled={loadingAction !== null}
                      className="w-full rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-400 font-medium flex items-center justify-center gap-2 transition-colors hover:bg-red-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loadingAction === "restart-decline" ? <Loader2 size={16} className="animate-spin" /> : <><X size={16} /> {t("rooms.room.cancelAndLeave", "Cancelar e sair")}</>}
                    </button>
                  </div>
                </div>
              )
            )}

            {/* Host-only room controls — Pausar/Retomar (shared countdown) and Parar
                (host's OWN give-up; the room keeps running for everyone else).
                Non-hosts see no room controls here; they get the passive status
                indicator up top and their own synced countdown. */}
            {(room.status === "active" || room.status === "paused") && isHost && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <motion.button
                    onClick={handleTogglePause}
                    disabled={roomGracePeriod || loadingAction === "pausing" || loadingAction === "resuming"}
                    whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
                    className="w-full rounded-xl px-4 py-3 text-sm font-medium flex items-center justify-center gap-2 transition-colors"
                    style={{
                      background: paused ? "linear-gradient(180deg, var(--accent), var(--orange))" : "var(--bg-surface-hover)",
                      color: paused ? "#fff" : "var(--text)",
                      border: paused ? "none" : "1px solid var(--border-subtle)",
                    }}
                  >
                    {(loadingAction === "pausing" || loadingAction === "resuming") ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : paused ? (
                      <><Play size={15} /> {t("rooms.room.resume", "Retomar sessão")}</>
                    ) : (
                      <><Pause size={15} /> {t("rooms.room.pause", "Pausar sessão")}</>
                    )}
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => roomGracePeriod ? void handleCancelRoomGrace() : setShowStopConfirm(true)}
                    disabled={loadingAction !== null}
                    className="w-full rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-400 font-medium flex items-center justify-center gap-2 transition-colors hover:bg-red-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loadingAction === "stopping" || loadingAction === "cancelling"
                      ? <Loader2 size={15} className="animate-spin" />
                      : roomGracePeriod
                        ? <><X size={14} /> {t("rooms.room.cancelGrace", "Cancelar") + ` (${roomGraceSecondsRemaining}s)`}</>
                        : <><Square size={14} /> {t("rooms.room.giveUp", "Desistir")}</>}
                  </button>
                </div>
                <p className="text-center text-[10px] text-[var(--text-faint)]">
                  {t("rooms.room.hostNote", "Você é o anfitrião. Pausar/retomar afeta todos na sala; parar encerra apenas a sua própria sessão — a sala continua para os outros participantes.")}
                </p>
              </div>
            )}

            {room.status === "waiting" && !isHost && (
              <button onClick={handleLeaveRoom} disabled={loadingAction === "leaving"} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-red-400 transition-colors">
                {loadingAction === "leaving" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.leave", "Sair da Sala")}
              </button>
            )}
          </div>
        </div>
      </motion.div>
    );
  };

  const renderCurrentView = () => {
    switch (pageState) {
      case "list": return renderListView();
      case "create": return renderCreateView();
      case "join": return renderJoinView();
      case "room": return renderRoomView();
      default: return renderListView();
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen theme-bg flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
      </div>
    );
  }

  return (
    <AppShell>
      <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12 lg:py-10">
        {pageState === "list" && (
          <motion.header
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: "easeOut" }}
            className="mb-8 flex items-center gap-3"
          >
            <Sparkles size={18} className="text-[var(--accent)]" />
            <span className="font-display text-xl font-semibold tracking-[-0.04em]">{t("rooms.title", "Salas de Foco")}</span>
          </motion.header>
        )}

        <AnimatePresence mode="wait">{renderCurrentView()}</AnimatePresence>

        {error && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}
            className="mt-4 rounded-lg border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-400">
            {error}
          </motion.div>
        )}
        {roomConnectionLost && pageState === "room" && (
          <motion.div role="status" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
            {t("rooms.errors.connectionLost", "A sala perdeu a conexão. Reconectando e sincronizando o estado…")}
          </motion.div>
        )}
        {successMessage && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}
            className="mt-4 rounded-lg border border-green-500/20 bg-green-500/8 px-4 py-3 text-sm text-green-400">
            {successMessage}
          </motion.div>
        )}

        {showDeleteConfirm && roomToDelete && (
          <Modal onClose={() => { setShowDeleteConfirm(false); setRoomToDelete(null); }}>
            <div className="glass-card w-full max-w-sm p-6">
              <h3 className="font-display text-lg mb-2">{t("rooms.deleteModal.title", "Excluir sala?")}</h3>
              <p className="text-sm text-[var(--text-muted)] mb-1">
                {t("rooms.deleteModal.confirmPrefix", "Tem certeza que deseja excluir a sala")} <span className="font-mono font-medium text-[var(--text)]">{roomToDelete.code}</span>?
              </p>
              <p className="text-xs text-[var(--text-faint)] mb-6">
                {t("rooms.deleteModal.warning", "Todos os participantes serão removidos. Esta ação é permanente.")}
              </p>
              <div className="flex gap-3">
                <button onClick={() => { setShowDeleteConfirm(false); setRoomToDelete(null); }}
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-sm text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] transition-colors">
                  {t("rooms.actions.cancel", "Cancelar")}
                </button>
                <button onClick={handleDeleteRoom} disabled={loadingAction === "deleting"}
                  className="flex-1 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-400 font-medium hover:bg-red-500/20 transition-colors disabled:opacity-50">
                  {loadingAction === "deleting" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.delete", "Excluir")}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {showStopConfirm && currentRoom && (
          <Modal onClose={() => setShowStopConfirm(false)}>
            <div className="glass-card w-full max-w-sm p-6">
              <h3 className="font-display text-lg mb-2 text-center">
                {t("rooms.stopModal.title", "Tem certeza que quer desistir? Sua energia vai se apagar. 💔")}
              </h3>
              <p className="text-sm text-[var(--text-muted)] mb-6">
                {t("rooms.stopModal.body", "A sala continua para os outros participantes, mas esta sessão ficará registrada como desistência sem recompensas.")}
              </p>
              <div className="flex gap-3">
                <button onClick={() => setShowStopConfirm(false)}
                  className="flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-[var(--bg-primary)] transition-colors"
                  style={{ background: "var(--accent)" }}>
                  {t("rooms.stopModal.keepFocusing", "Continuar focando")}
                </button>
                <button onClick={currentRoom.hostProfileId === myProfileId ? handleStopRoom : confirmGiveUp} disabled={loadingAction === "stopping" || loadingAction === "givingup"}
                  className="flex-1 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-400 font-medium hover:bg-red-500/20 transition-colors disabled:opacity-50">
                  {loadingAction === "stopping" || loadingAction === "givingup" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.room.giveUp", "Desistir")}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {/* "Play Again" warn: while the host's restart request is pending, every
            still-present participant gets a forced confirm/cancel prompt. The
            modal can't be dismissed (onClose is a no-op) — it only disappears
            when the user answers, the host cancels, or the room restarts. */}
        {currentRoom && (currentRoom.status === "confirming" || currentRoom.status === "restarting") && myProfileId && currentRoom.hostProfileId !== myProfileId &&
          currentRoom.participants.find((p) => p.profileId === myProfileId && p.sessionStatus !== "left")?.restartChoice === "pending" && (
          <Modal onClose={() => { /* must be answered via Confirmar/Cancelar */ }}>
            <div className="glass-card w-full max-w-sm p-6">
              <h3 className="font-display text-lg mb-2">{t("rooms.playAgainModal.title", "Jogar novamente?")}</h3>
              <p className="text-sm text-[var(--text-muted)] mb-6">
                {t("rooms.playAgainModal.bodyPrefix", "O anfitrião quer iniciar outra sessão de ") + currentRoom.durationMinutes + t("rooms.playAgainModal.bodySuffix", " min nesta sala. Confirme para participar ou cancele para sair.")}
              </p>
              <div className="flex gap-3">
                <button onClick={() => handleRespondRestart(false)} disabled={loadingAction !== null}
                  className="flex-1 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-400 font-medium hover:bg-red-500/20 transition-colors disabled:opacity-50">
                  {loadingAction === "restart-decline" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.actions.cancel", "Cancelar")}
                </button>
                <button onClick={() => handleRespondRestart(true)} disabled={loadingAction !== null}
                  className="flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-[var(--bg-primary)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{ background: "var(--accent)" }}>
                  {loadingAction === "restart-accept" ? <Loader2 size={16} className="animate-spin mx-auto" /> : t("rooms.actions.confirm", "Confirmar")}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {showShare && currentRoom && (
          <ShareRoomModal
            open={showShare}
            onClose={() => setShowShare(false)}
            roomCode={currentRoom.code}
            roomName={t("rooms.room.defaultName", "Sala de Foco")}
          />
        )}

        {showEnergyPicker && ownedAurasLoaded && (
          <EnergyPickerModal
            current={energyPickerCurrent}
            ownedAuras={ownedAuras}
            onSelect={(type) => {
              // Persiste a escolha GLOBALMENTE (Neon) além do escopo da sala —
              // antes, seleção feita aqui valia só para a sessão atual e o
              // dashboard voltava para flame no reload.
              api.updateLastSelectedAura(type).catch((err: unknown) => {
                console.warn("[salas] não foi possível persistir a aura escolhida:", err);
              });
              if (pageState === "room" && currentRoom) {
                void handleSelectEnergy(type);
              } else {
                setSelectedEnergyType(type);
                selectEnergyRef.current = type;
              }
            }}
            onClose={() => setShowEnergyPicker(false)}
          />
        )}

        {/* Post-focus ad modal — free users only, once per round */}
        <FocusPostAdModal
          open={showRoomAd}
          onClose={closeRoomAd}
        />

        {/* Premium "others watching" banner — non-blocking, dismissible */}
        {isPremium && !showRoomAd && !premiumBannerDismissed && watchingAdCount > 0 && pageState === "room" && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="fixed bottom-24 left-1/2 z-30 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-violet-400/25 bg-[#101427]/95 px-4 py-2.5 text-xs text-violet-200 shadow-xl backdrop-blur lg:bottom-4"
          >
            <span>{t("rooms.ad.othersWatching", "Some people are watching an ad. They'll be back shortly.")}</span>
            <button
              type="button"
              onClick={() => setPremiumBannerDismissed(true)}
              aria-label={t("common.close", "Close")}
              className="ml-1 shrink-0 text-violet-300 hover:text-white"
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </main>
    </AppShell>
  );
}
