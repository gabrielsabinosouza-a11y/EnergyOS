"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import Image from "next/image";
import {
  ArrowLeft, ArrowUp, ArrowDown, Check, Loader2,
  MessageCircle, Plus, Timer, Trophy,
  TrendingUp, Users, X as XIcon, Zap, Settings,
  Image as ImageIcon,
  Trash2, UserMinus,
  Ban, MoreVertical, UserCheck,
  Sparkles, Mail,
  Search, Lock, Globe, Hash, ArrowRight,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ChatThread, ChatComposer, ConversationContextMenu, convActions } from "@/components/chat";
import { AvatarWithFrame } from "@/components/avatar";
import { groupPinnedToChatMessage, groupToChatMessage } from "@/types";
import { useAuthRedirect } from "@/lib/auth-context";
import { useProfile } from "@/lib/profile-context";
import { streakIconSource } from "@/lib/energy-assets";
import { api } from "@/lib/api-client";
import { PremiumBadge } from "@/components/premium-badge";
import type { FriendSummary, GroupDetail, GroupInvite, GroupMember, GroupMemberPreview, GroupSummary, GroupMessage, GroupPinnedMessage } from "@/types";
import type { GroupLeaderboardEntry, MemberContribution } from "@/lib/db/group-leaderboard";
import type { GroupMilestoneStatus, GroupWeeklyQuestStatus } from "@/lib/db/group-milestones";
import type { GroupAchievementStatus } from "@/lib/db/group-achievements";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

type Period = "WEEK" | "MONTH" | "YEAR" | "ALL_TIME";

const PERIOD_LABELS: Record<Period, string> = {
  WEEK: "Semana",
  MONTH: "Mês",
  YEAR: "Ano",
  ALL_TIME: "Total",
};

/** Periods offered by the in-group stats widgets (excludes TODAY). */
const STATS_PERIODS = ["WEEK", "MONTH", "YEAR", "ALL_TIME"] as const;
type StatsPeriod = (typeof STATS_PERIODS)[number];

const MEDAL_IMAGES = ["/places/first_place.png", "/places/second_place.png", "/places/third_place.png"] as const;

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function fmtMinutes(m: number): string {
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}min` : `${h}h`;
}

type MemberAction =
  | { type: "ban"; member: GroupMember }
  | { type: "unban"; member: GroupMember }
  | { type: "kick"; member: GroupMember }
  | { type: "promote"; member: GroupMember }
  | { type: "demote"; member: GroupMember };

function MemberActionMenu({
  anchor, actions, busy, onAction, onClose,
}: {
  anchor: { x: number; y: number };
  actions: MemberAction[];
  busy: boolean;
  onAction: (a: MemberAction) => void;
  onClose: () => void;
}) {
  const icons: Record<MemberAction["type"], React.ReactNode> = {
    ban: <Ban size={13} />,
    unban: <UserCheck size={13} />,
    kick: <UserMinus size={13} />,
    promote: <ArrowUp size={13} />,
    demote: <ArrowDown size={13} />,
  };
  const labels: Record<MemberAction["type"], string> = {
    ban: "Banir do grupo",
    unban: "Desbanir",
    kick: "Expulsar",
    promote: "Promover a admin",
    demote: "Rebaixar a membro",
  };
  return (
    <>
      <div className="fixed inset-0 z-50" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="glass-card fixed z-50 w-52 overflow-hidden rounded-xl border-[var(--border)] p-1 shadow-xl"
        style={{ left: anchor.x, top: anchor.y }}
      >
        {actions.map((a) => (
          <button
            key={a.type}
            disabled={busy}
            onClick={() => onAction(a)}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-[var(--text)] transition hover:bg-[var(--accent-bg)] disabled:opacity-40"
          >
            {icons[a.type]}
            {labels[a.type]}
          </button>
        ))}
      </motion.div>
    </>
  );
}

function UserAvatar({ user, size = 40 }: { user: { displayName: string; photoUrl?: string; equippedDecorationId?: string }; size?: number }) {
  return (
    <AvatarWithFrame
      photoUrl={user.photoUrl}
      name={user.displayName}
      size={size}
      equippedDecorationId={user.equippedDecorationId}
    />
  );
}

/** Compress an image file to a small data-URL (used for group avatars). */
async function imageToDataUrl(file: File): Promise<string> {
  const MAX = 400;
  let bitmap: ImageBitmap;
  if (typeof createImageBitmap === "function") {
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      // fall through to the FileReader path below (e.g. Safari parity issues)
      return readAsDataUrl(file);
    }
  } else {
    return readAsDataUrl(file);
  }
  const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas não suportado");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** Fallback: re-encode via an <img> element when createImageBitmap is unavailable. */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new globalThis.Image();
    img.onload = () => {
      const MAX = 400;
      const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error("Canvas não suportado")); return; }
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Não foi possível ler a imagem")); };
    img.src = url;
  });
}

const ROLE_ORDER: Record<string, number> = { OWNER: 0, ADMIN: 1, MEMBER: 2 };

/* ------------------------------------------------------------------ */
/*  Animations                                                         */
/* ------------------------------------------------------------------ */

const stagger = { hidden: {}, visible: { transition: { staggerChildren: 0.05 } } };
const fadeUp = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.3, ease: "easeOut" as const } } };
const slideLeft = {
  hidden: { x: "100%", opacity: 0 },
  visible: { x: 0, opacity: 1, transition: { type: "spring" as const, stiffness: 300, damping: 30 } },
  exit: { x: "100%", opacity: 0, transition: { duration: 0.2 } },
};

/* ------------------------------------------------------------------ */
/*  Leaderboard sub-components                                         */
/* ------------------------------------------------------------------ */

function PeriodFilter({ value, onChange }: { value: StatsPeriod; onChange: (p: StatsPeriod) => void }) {
  return (
    <div className="flex overflow-hidden rounded-xl border border-[var(--border-subtle)]">
      {STATS_PERIODS.map((p) => (
        <button
          key={p}
          onClick={() => onChange(p)}
          className={`px-3 py-1.5 text-xs transition ${
            value === p
              ? "bg-[var(--accent-bg)] text-[var(--accent)]"
              : "text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          {PERIOD_LABELS[p]}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Milestone progress bar                                             */
/* ------------------------------------------------------------------ */

function MilestoneBar({ milestones, totalMinutes }: { milestones: GroupMilestoneStatus[]; totalMinutes: number }) {
  // Live completion: a milestone is complete when it was unlocked OR current
  // progress already reached/passed its threshold (covers stale label rows).
  const isComplete = (m: GroupMilestoneStatus) => !!m.unlockedAt || totalMinutes >= m.thresholdMinutes;
  const next = milestones.find((m) => !isComplete(m));
  const prev = milestones.filter((m) => isComplete(m)).at(-1);

  if (!next) {
    return (
      <div className="glass-card p-4 text-center text-xs text-[var(--text-muted)]">
        🏆 Todos os marcos desbloqueados!
      </div>
    );
  }

  const base = prev?.thresholdMinutes ?? 0;
  const progress = Math.min(((totalMinutes - base) / (next.thresholdMinutes - base)) * 100, 100);

  return (
    <div className="glass-card p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">
          Próximo marco
        </span>
        <span className="text-[10px] text-[var(--accent)]">+{next.coinsPerMember} moedas/membro</span>
      </div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="text-[var(--text)]">{next.label}</span>
        <span className="font-mono text-[var(--text-faint)]">
          {fmtMinutes(totalMinutes)} / {fmtMinutes(next.thresholdMinutes)}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-hover)]">
        <motion.div
          className="h-full rounded-full bg-[var(--accent)]"
          initial={{ width: 0 }}
          animate={{ width: `${progress}%` }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        />
      </div>
      {progress >= 90 && (
        <p className="mt-1.5 text-[10px] text-amber-400">Quase lá! 🔥</p>
      )}

      {/* Unlocked milestones */}
      {milestones.filter((m) => isComplete(m)).length > 0 && (
        <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
          <p className="mb-2 text-[9px] uppercase tracking-widest text-[var(--text-faint)]">Marcos conquistados</p>
          <div className="flex flex-wrap gap-2">
            {milestones.filter((m) => isComplete(m)).map((m) => (
              <div key={m.thresholdMinutes}
                className="flex items-center gap-1 rounded-full border border-[var(--accent)]/20 bg-[var(--accent-bg)] px-2 py-0.5 text-[9px] text-[var(--accent)]">
                <Trophy size={9} /> {m.label}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Weekly group quest widget                                          */
/* ------------------------------------------------------------------ */

function WeeklyQuestWidget({ groupId }: { groupId: number }) {
  const [quest, setQuest] = useState<GroupWeeklyQuestStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getGroupWeeklyQuest(groupId)
      .then((d) => setQuest(d.quest))
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar missão."));
  }, [groupId]);

  if (!quest) return null;

  const progress = Math.min((quest.currentMinutes / quest.targetMinutes) * 100, 100);
  const isComplete = !!quest.completedAt;
  const isCredited = !!quest.claimedAt;

  return (
    <div className={`glass-card p-4 ${isComplete && !isCredited ? "border-amber-400/30" : ""}`}>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Zap size={14} className="text-amber-400" />
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">
            Missão Semanal do Grupo
          </span>
        </div>
        {isComplete && <Check size={14} className="text-green-400" />}
      </div>

      <p className="mb-2 text-xs text-[var(--text)]">
        Foquem {fmtMinutes(quest.targetMinutes)} combinados esta semana
      </p>

      <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--text-faint)]">
        <span>{fmtMinutes(quest.currentMinutes)} / {fmtMinutes(quest.targetMinutes)}</span>
        <span>+{quest.coinsPerMember} moedas</span>
      </div>

      <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-hover)]">
        <motion.div
          className={`h-full rounded-full ${isComplete ? "bg-green-400" : "bg-[var(--accent)]"}`}
          initial={{ width: 0 }}
          animate={{ width: `${progress}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>

      {quest.contributedMinutes > 0 && (
        <p className="mb-2 text-[9px] text-[var(--text-faint)]">
          Sua contribuição: {fmtMinutes(quest.contributedMinutes)}
        </p>
      )}

      {isCredited && (
        <p className="text-center text-[10px] text-green-400">✓ Recompensa resgatada!</p>
      )}

      {isComplete && !isCredited && quest.contributedMinutes > 0 && (
        <p className="text-center text-[10px] text-green-400">✓ Recompensa creditada automaticamente!</p>
      )}

      {isComplete && quest.contributedMinutes === 0 && (
        <p className="mt-1 text-center text-[10px] text-[var(--text-faint)]">
          Contributors receberam +{quest.coinsPerMember} moedas. Participe com foco para ganhar as próximas.
        </p>
      )}

      {error && <p className="mt-1 text-[10px] text-[var(--red)]">{error}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Group achievements                                                  */
/* ------------------------------------------------------------------ */

function GroupAchievementsWidget({ groupId }: { groupId: number }) {
  const [achievements, setAchievements] = useState<GroupAchievementStatus[] | null>(null);

  useEffect(() => {
    api.getGroupAchievements(groupId)
      .then((d) => setAchievements(d.achievements))
      .catch(() => { /* silent */ });
  }, [groupId]);

  if (!achievements || achievements.length === 0) return null;

  return (
    <div className="space-y-4">
      {achievements.map((status) => <GroupAchievementCard key={status.id} status={status} />)}
    </div>
  );
}

function GroupAchievementCard({ status }: { status: GroupAchievementStatus }) {
  const unlocked = !!status.unlockedAt;

  return (
    <div className={`glass-card p-4 ${unlocked ? "border-[var(--accent)]/40" : ""}`}>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className={unlocked ? "text-[var(--accent)]" : "text-[var(--text-muted)]"} />
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">
            Conquista de Grupo
          </span>
        </div>
        {unlocked && <Check size={14} className="text-green-400" />}
      </div>

      <p className="mb-1 text-xs font-medium text-[var(--text)]">{status.title}</p>
      <p className="text-[10px] text-[var(--text-faint)]">{status.description}</p>
      <p className="mt-2 text-[10px] font-mono text-[var(--text-muted)]">{status.progressLabel}</p>
      <p className="mt-2 text-[10px]">
        {unlocked ? (
          <span className="text-[var(--accent)]">
            Conquistada! +{status.coinsPerMember} moedas por membro 🎉
          </span>
        ) : (
          <span className="text-[var(--text-muted)]">🔒 {status.requirement}</span>
        )}
      </p>
      {status.unlockedAt && (
        <p className="mt-1 text-[10px] text-[var(--text-faint)]">
          Desbloqueada em {new Date(status.unlockedAt).toLocaleDateString("pt-BR")}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Member contributions list                                          */
/* ------------------------------------------------------------------ */

function MemberContributions({ groupId, period }: { groupId: number; period: StatsPeriod }) {
  const [data, setData] = useState<{ members: MemberContribution[]; groupTotal: number } | null>(null);
  const {
    profileId: currentProfileId,
    displayName: currentDisplayName,
    photoUrl: currentPhotoUrl,
    equippedDecorationId: currentEquippedDecorationId,
  } = useProfile();

  useEffect(() => {
    api.getGroupMemberContributions(groupId, period).then(setData).catch(() => {});
  }, [groupId, period]);

  if (!data) return <div className="flex justify-center py-4"><Loader2 size={18} className="animate-spin text-[var(--accent)]" /></div>;

  return (
    <div className="space-y-2">
      {data.members.map((m, i) => {
        const isMe = currentProfileId !== null && m.profileId === currentProfileId;
        const displayName = isMe ? (currentDisplayName ?? m.displayName) : m.displayName;
        const photoUrl = isMe ? (currentPhotoUrl ?? m.photoUrl) : m.photoUrl;
        const equippedDecorationId = isMe ? (currentEquippedDecorationId ?? m.equippedDecorationId) : m.equippedDecorationId;
        return (
        <div key={m.profileId} className="flex items-center gap-3">
          <span className="w-4 text-center font-mono text-[10px] text-[var(--text-faint)]">{i + 1}</span>
          <UserAvatar user={{ displayName, photoUrl, equippedDecorationId }} size={28} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] text-[var(--text)]">{displayName}</p>
            <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-surface-hover)]">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${m.percentage}%` }} />
            </div>
          </div>
          <span className="font-mono text-[10px] text-[var(--accent)]">{fmtMinutes(m.minutes)}</span>
          <span className="text-[9px] text-[var(--text-faint)]">{m.percentage.toFixed(0)}%</span>
        </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Premium list-view building blocks                                  */
/* ------------------------------------------------------------------ */

/** Relative time in PT-BR ("agora", "5min", "2h", "3d"). */
function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

/** Deterministic accent hue per group so each card has its own LED color. */
function groupAccent(id: number): number {
  return (id * 47) % 360;
}

function accentColor(id: number, alpha = 1): string {
  return `hsl(${groupAccent(id)} 85% 62% / ${alpha})`;
}

function AvatarStack({ members, total, size = 26 }: { members: GroupMemberPreview[]; total: number; size?: number }) {
  const { profileId, displayName: currentDisplayName, photoUrl: currentPhotoUrl } = useProfile();
  const shown = members.slice(0, 4);
  const extra = Math.max(0, total - shown.length);
  return (
    <div className="flex items-center" aria-label={`${total} membros`}>
      {shown.map((m, i) => {
        const isMe = profileId !== null && m.id === profileId;
        const displayName = isMe ? (currentDisplayName ?? m.displayName) : m.displayName;
        const photoUrl = isMe ? (currentPhotoUrl ?? m.photoUrl) : m.photoUrl;
        return (
        <span
          key={m.id}
          title={displayName}
          className="relative rounded-full ring-2 ring-[#0b1220] transition-transform hover:z-10 hover:scale-110"
          style={{ marginLeft: i === 0 ? 0 : -size / 3.2, zIndex: shown.length - i }}
        >
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt={displayName} width={size} height={size}
              className="rounded-full object-cover" style={{ width: size, height: size }} />
          ) : (
            <span className="flex items-center justify-center rounded-full bg-[var(--accent-bg)] font-semibold text-[var(--accent)]"
              style={{ width: size, height: size, fontSize: size * 0.42 }}>
              {displayName.slice(0, 1).toUpperCase()}
            </span>
          )}
        </span>
        );
      })}
      {extra > 0 && (
        <span className="flex items-center justify-center rounded-full bg-[var(--bg-surface-hover)] font-mono font-semibold text-[var(--text-muted)] ring-2 ring-[#0b1220]"
          style={{ width: size, height: size, fontSize: size * 0.36, marginLeft: -size / 3.2 }}>
          +{extra}
        </span>
      )}
    </div>
  );
}

/** Primary CTA with animated shine sweep + soft glow. */
function CreateGroupButton({ onClick, className = "" }: { onClick: () => void; className?: string }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={reduced ? undefined : { y: -2 }}
      whileTap={reduced ? undefined : { scale: 0.97 }}
      className={`group/create relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#2563eb] via-[#38bdf8] to-[#2563eb] bg-[length:200%_100%] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(56,189,248,.35),inset_0_1px_0_rgba(255,255,255,.25)] transition-[background-position] duration-500 hover:bg-[position:100%_0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 ${className}`}
    >
      <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover/create:translate-x-full" />
      <Plus size={16} strokeWidth={2.5} />
      Criar grupo
    </motion.button>
  );
}

/** Page header: eyebrow, title, subtitle, live stat chips and the primary CTA. */
function GroupsPageHeader({
  groupCount, focusingNow, inviteCount, onCreate,
}: {
  groupCount: number; focusingNow: number; inviteCount: number; onCreate: () => void;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#71d4ff]">Comunidade</p>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
          Grupos<span className="text-[#ffb86b]">.</span>
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-muted)]">Foque junto, evolua junto.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="glass-card flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-[var(--text-muted)]">
          <Users size={13} className="text-[var(--accent)]" />
          <span className="font-mono font-semibold text-[var(--text)]">{groupCount}</span> {groupCount === 1 ? "grupo" : "grupos"}
        </div>
        <div className="glass-card flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-[var(--text-muted)]">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          <span className="font-mono font-semibold text-[var(--text)]">{focusingNow}</span> focando agora
        </div>
        {inviteCount > 0 && (
          <div className="glass-card flex items-center gap-2 rounded-full border-[var(--accent)]/30 px-3.5 py-1.5 text-xs text-[var(--text-muted)]">
            <Mail size={13} className="text-[var(--accent)]" />
            <span className="font-mono font-semibold text-[var(--text)]">{inviteCount}</span> {inviteCount === 1 ? "convite" : "convites"}
          </div>
        )}
        <CreateGroupButton onClick={onCreate} />
      </div>
    </div>
  );
}

type GroupsTab = "meus" | "inbox" | "ranking";

const GROUPS_TABS: { id: GroupsTab; label: string; icon?: React.ReactNode }[] = [
  { id: "meus", label: "Meus grupos" },
  { id: "inbox", label: "Caixa de Entrada" },
  { id: "ranking", label: "Ranking", icon: <Trophy size={13} /> },
];

/** Premium segmented control: glass track, sliding layoutId indicator, LED glow, keyboard nav. */
function PremiumTabs({
  tab, onChange, inviteCount,
}: {
  tab: GroupsTab; onChange: (t: GroupsTab) => void; inviteCount: number;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;

  function onKeyDown(e: React.KeyboardEvent) {
    const idx = GROUPS_TABS.findIndex((t) => t.id === tab);
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % GROUPS_TABS.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + GROUPS_TABS.length) % GROUPS_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = GROUPS_TABS.length - 1;
    if (next >= 0) {
      e.preventDefault();
      onChange(GROUPS_TABS[next].id);
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    }
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Seções de grupos"
      onKeyDown={onKeyDown}
      className="glass-card relative mb-6 inline-flex items-center gap-1 rounded-2xl p-1.5"
    >
      {GROUPS_TABS.map((t) => {
        const active = tab === t.id;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            aria-controls={`groups-panel-${t.id}`}
            id={`groups-tab-${t.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={`relative flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 ${
              active ? "text-white" : "text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            {active && (
              <motion.span
                layoutId="groups-tab-pill"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 32 }}
                className="absolute inset-0 rounded-xl bg-gradient-to-r from-[rgba(37,99,235,.55)] to-[rgba(56,189,248,.45)] shadow-[0_0_18px_rgba(56,189,248,.35),inset_0_1px_0_rgba(255,255,255,.15)]"
              />
            )}
            {active && (
              <motion.span
                layoutId="groups-tab-led"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 32 }}
                className="absolute inset-x-4 -bottom-px h-[2px] rounded-full bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,.9)]"
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {t.icon}
              {t.label}
              {t.id === "inbox" && inviteCount > 0 && (
                <motion.span
                  key={inviteCount}
                  initial={reduced ? false : { scale: 0.6 }}
                  animate={{ scale: 1 }}
                  className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-black shadow-[0_0_10px_rgba(113,212,255,.6)]"
                >
                  {inviteCount > 99 ? "99+" : inviteCount}
                </motion.span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Animated orbital illustration for the empty state: glowing core + orbiting orbs. */
function OrbitalHero({ reduced }: { reduced: boolean }) {
  const orbs = [
    { size: 54, orbit: 96, duration: 9, color: "#38bdf8", delay: 0 },
    { size: 38, orbit: 122, duration: 12, color: "#34d399", delay: -4 },
    { size: 30, orbit: 148, duration: 15, color: "#fbbf24", delay: -8 },
    { size: 22, orbit: 170, duration: 18, color: "#c084fc", delay: -2 },
  ];
  return (
    <div className="relative mx-auto h-44 w-44 sm:h-52 sm:w-52" aria-hidden="true">
      {/* ambient glow */}
      <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,.22),transparent_65%)] blur-2xl" />
      {/* orbit rings */}
      {[96, 122, 148, 170].map((d) => (
        <div key={d} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[.06]"
          style={{ width: d * 2, height: d * 2 }} />
      ))}
      {/* core */}
      <motion.div
        animate={reduced ? undefined : { scale: [1, 1.06, 1] }}
        transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
        className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
        style={{
          background: "radial-gradient(circle at 35% 30%, rgba(125,211,252,.5), rgba(37,99,235,.35) 55%, rgba(8,13,24,.9))",
          boxShadow: "0 0 40px rgba(56,189,248,.45), inset 0 0 24px rgba(103,232,249,.25)",
          border: "1px solid rgba(103,232,249,.35)",
        }}
      >
        <Zap size={30} className="text-cyan-200" fill="currentColor" />
      </motion.div>
      {/* orbiting orbs */}
      {orbs.map((o, i) => (
        <motion.div
          key={i}
          className="absolute left-1/2 top-1/2"
          animate={reduced ? undefined : { rotate: 360 }}
          transition={{ duration: o.duration, repeat: Infinity, ease: "linear", delay: o.delay }}
          style={{ width: 0, height: 0 }}
        >
          <motion.div
            className="absolute rounded-full"
            style={{
              width: o.size, height: o.size,
              left: -o.size / 2, top: -o.orbit,
              background: `radial-gradient(circle at 35% 30%, ${o.color}, ${o.color}55 60%, transparent)`,
              boxShadow: `0 0 ${o.size}px ${o.color}66`,
            }}
            animate={reduced ? undefined : { y: [0, 6, 0] }}
            transition={{ duration: 2.4 + i * 0.4, repeat: Infinity, ease: "easeInOut" }}
          />
        </motion.div>
      ))}
      {/* particles */}
      {!reduced && [0, 1, 2, 3, 4, 5].map((i) => (
        <motion.span
          key={`p${i}`}
          className="absolute h-1 w-1 rounded-full bg-cyan-200/70"
          style={{ left: `${12 + i * 15}%`, top: `${8 + (i % 3) * 42}%` }}
          animate={{ opacity: [0.15, 0.8, 0.15], y: [0, -8, 0] }}
          transition={{ duration: 2.8 + i * 0.5, repeat: Infinity, ease: "easeInOut", delay: i * 0.4 }}
        />
      ))}
    </div>
  );
}

const GROUP_BENEFITS = [
  { icon: <Users size={16} />, title: "Foco em conjunto", desc: "Veja quem está focando agora" },
  { icon: <Trophy size={16} />, title: "Ranking do grupo", desc: "Disputa saudável toda semana" },
  { icon: <MessageCircle size={16} />, title: "Chat privado", desc: "Converse sem sair do app" },
];

/** Rich empty state: orbital hero, headline, dual CTAs and benefit tiles. */
function EmptyGroupsHero({ reduced, inviteCount, onCreate, onShowInbox }: {
  reduced: boolean; inviteCount: number; onCreate: () => void; onShowInbox: () => void;
}) {
  return (
    <motion.section
      initial={reduced ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="glass-card relative overflow-hidden px-6 py-10 text-center sm:px-12 sm:py-14"
    >
      {/* subtle top accent line */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/50 to-transparent" />
      <OrbitalHero reduced={reduced} />
      <h2 className="mt-2 font-display text-2xl font-bold text-[var(--text)] sm:text-3xl">
        Seu primeiro grupo começa aqui
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--text-muted)]">
        Crie um grupo para focar junto com seus amigos, acompanhar o ranking do grupo
        e conversar em um chat privado.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <CreateGroupButton onClick={onCreate} className="px-6 py-3 text-[15px]" />
        <button
          type="button"
          onClick={onShowInbox}
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-white/[.03] px-5 py-3 text-sm font-medium text-[var(--text)] transition hover:border-[var(--accent)]/40 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
        >
          <Mail size={15} className="text-[var(--accent)]" />
          Ver convites{inviteCount > 0 ? ` (${inviteCount})` : ""}
        </button>
      </div>
      <div className="mx-auto mt-9 grid max-w-2xl gap-3 sm:grid-cols-3">
        {GROUP_BENEFITS.map((b, i) => (
          <motion.div
            key={b.title}
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 + i * 0.08, duration: 0.35 }}
            className="glass-card flex flex-col items-center gap-1.5 rounded-2xl px-4 py-4 transition-transform duration-200 hover:-translate-y-1"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent)]">
              {b.icon}
            </span>
            <p className="text-xs font-semibold text-[var(--text)]">{b.title}</p>
            <p className="text-[10px] text-[var(--text-faint)]">{b.desc}</p>
          </motion.div>
        ))}
      </div>
    </motion.section>
  );
}

/** Premium group card for the "Meus grupos" grid. */
function GroupCard({ group, reduced, onOpen, onContextMenu }: {
  group: GroupSummary; reduced: boolean;
  onOpen: () => void; onContextMenu: (e: React.MouseEvent) => void;
}) {
  const hue = groupAccent(group.id);
  const preview = group.membersPreview ?? [];
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      onContextMenu={onContextMenu}
      initial={reduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      whileHover={reduced ? undefined : { y: -4 }}
      whileTap={reduced ? undefined : { scale: 0.985 }}
      className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-white/[.07] bg-gradient-to-b from-white/[.05] to-white/[.02] text-left shadow-[0_10px_30px_rgba(0,0,0,.35)] backdrop-blur-md transition-colors duration-300 hover:border-[var(--accent)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
      style={{ ["--glow" as string]: accentColor(group.id, 0.5) } as React.CSSProperties}
      onMouseEnter={(e) => { e.currentTarget.style.boxShadow = `0 14px 40px rgba(0,0,0,.45), 0 0 28px ${accentColor(group.id, 0.22)}`; }}
      onMouseLeave={(e) => { e.currentTarget.style.boxShadow = ""; }}
    >
      {/* Cover band tinted by the group's accent */}
      <div className="relative h-16 w-full shrink-0 overflow-hidden"
        style={{ background: `linear-gradient(120deg, hsl(${hue} 70% 30% / .55), hsl(${(hue + 40) % 360} 75% 22% / .35))` }}>
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_20%,rgba(255,255,255,.14),transparent_55%)]" />
        {/* unread / mention badges */}
        <div className="absolute right-3 top-3 flex items-center gap-1.5">
          {group.mentionCount > 0 && (
            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--purple)] px-1.5 text-[10px] font-bold text-white" title="Você foi mencionado">@</span>
          )}
          {group.unreadCount > 0 && (
            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-bold text-black shadow-[0_0_10px_rgba(113,212,255,.6)]">
              {group.unreadCount > 99 ? "99+" : group.unreadCount}
            </span>
          )}
        </div>
      </div>

      {/* Icon medallion overlapping the cover, with LED ring */}
      <div className="relative -mt-7 flex justify-center px-4">
        <span
          className="relative flex h-14 w-14 items-center justify-center rounded-2xl text-2xl"
          style={{
            background: `linear-gradient(145deg, hsl(${hue} 60% 22%), hsl(${hue} 65% 14%))`,
            boxShadow: `0 0 0 2px hsl(${hue} 85% 60% / .8), 0 0 18px hsl(${hue} 85% 60% / .45), 0 6px 16px rgba(0,0,0,.5)`,
          }}
        >
          {group.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={group.avatarUrl} alt={group.name} className="h-full w-full rounded-2xl object-cover" />
          ) : (
            group.avatarEmoji
          )}
        </span>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-2 px-4 pb-4 pt-3">
        <div className="min-w-0 text-center">
          <p className="truncate font-display text-[15px] font-semibold text-[var(--text)] transition-colors group-hover:text-[var(--accent)]">
            {group.name}
          </p>
          {group.description ? (
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--text-faint)]">{group.description}</p>
          ) : (
            <p className="mt-0.5 text-[11px] text-[var(--text-faint)]/60">Sem descrição</p>
          )}
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <AvatarStack members={preview} total={group.memberCount} size={24} />
          <span className="flex items-center gap-1 text-[10px] text-[var(--text-faint)]">
            <Users size={11} />{group.memberCount}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/[.06] pt-2.5">
          <span className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
            {(group.focusNowCount ?? 0) > 0 ? (
              <>
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                  <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
                </span>
                <span className="font-semibold text-emerald-300">{group.focusNowCount} focando</span>
              </>
            ) : (
              <span className="text-[var(--text-faint)]">ninguém focando</span>
            )}
          </span>
          <span className="flex items-center gap-1 font-mono text-[10px] text-[var(--text-muted)]" title="Foco hoje">
            <Timer size={11} className="text-[var(--accent)]" />
            {fmtMinutes(group.todayFocusMinutes ?? 0)}
          </span>
        </div>

        {group.myRank != null && (
          <div className="flex justify-center">
            <span className="rounded-full border border-amber-300/25 bg-amber-300/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
              #{group.myRank} hoje
            </span>
          </div>
        )}
      </div>
    </motion.button>
  );
}

function GroupCardSkeleton() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/[.06] bg-white/[.03]">
      <div className="h-16 w-full animate-pulse bg-white/[.05]" />
      <div className="relative mx-auto -mt-7 h-14 w-14 animate-pulse rounded-2xl bg-white/[.07]" />
      <div className="flex flex-1 flex-col gap-2 px-4 pb-4 pt-3">
        <div className="mx-auto h-3.5 w-2/3 animate-pulse rounded bg-white/[.07]" />
        <div className="mx-auto h-2.5 w-4/5 animate-pulse rounded bg-white/[.05]" />
        <div className="mt-auto flex items-center justify-between pt-2">
          <div className="h-6 w-16 animate-pulse rounded-full bg-white/[.06]" />
          <div className="h-3 w-10 animate-pulse rounded bg-white/[.06]" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Inbox (pending invites)                                            */
/* ------------------------------------------------------------------ */

function InviteInbox({ invites, respondingId, onRespond, reduced }: {
  invites: GroupInvite[]; respondingId: number | null;
  onRespond: (invite: GroupInvite, response: "accepted" | "rejected") => void;
  reduced: boolean;
}) {
  if (invites.length === 0) {
    return (
      <motion.div
        initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
        className="glass-card flex flex-col items-center gap-3 px-6 py-16 text-center"
      >
        <div className="relative">
          <div className="absolute inset-0 -m-4 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,.15),transparent_70%)] blur-xl" />
          <Mail size={40} className="relative text-[var(--text-faint)]" strokeWidth={1.4} />
        </div>
        <p className="font-display text-lg font-semibold text-[var(--text)]">Nenhum convite por enquanto</p>
        <p className="max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
          Quando um amigo te convidar para um grupo, o convite aparece aqui.
        </p>
      </motion.div>
    );
  }

  return (
    <motion.div variants={stagger} initial="hidden" animate="visible" className="grid gap-3 sm:grid-cols-2">
      {invites.map((invite) => (
        <motion.div
          key={invite.id} variants={fadeUp}
          className="glass-card group flex items-center gap-4 p-4 transition hover:border-[var(--accent)]/30"
        >
          <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[var(--accent-bg)] text-2xl"
            style={{ boxShadow: "0 0 0 1px rgba(113,212,255,.2), 0 0 16px rgba(113,212,255,.12)" }}>
            {invite.groupAvatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={invite.groupAvatarUrl} alt={invite.groupName} className="h-full w-full object-cover" />
            ) : invite.groupAvatarEmoji}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-sm font-semibold text-[var(--text)]">{invite.groupName}</p>
            <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
              Convite de <span className="text-[var(--text)]">{invite.invitedBy.displayName}</span>
              <span className="mx-1.5 text-[var(--text-faint)]">·</span>
              <span className="text-[var(--text-faint)]">{timeAgo(invite.createdAt)}</span>
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => onRespond(invite, "rejected")}
              disabled={respondingId === invite.id}
              aria-label={`Recusar convite para ${invite.groupName}`}
              className="rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-muted)] transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
            >
              Recusar
            </button>
            <button
              type="button"
              onClick={() => onRespond(invite, "accepted")}
              disabled={respondingId === invite.id}
              className="btn-primary flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs disabled:opacity-40"
            >
              {respondingId === invite.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              Aceitar
            </button>
          </div>
        </motion.div>
      ))}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Global ranking (top 10, podium, today/week toggle)                 */
/* ------------------------------------------------------------------ */

function useCountUp(target: number, duration = 900, reduced = false): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const dur = reduced ? 0 : duration;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = dur === 0 ? 1 : Math.min((now - start) / dur, 1);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, reduced]);
  return value;
}

function RankingRow({ entry, index, isMine, onOpen, reduced }: {
  entry: GroupLeaderboardEntry; index: number; isMine: boolean;
  onOpen: () => void; reduced: boolean;
}) {
  const minutes = useCountUp(entry.totalMinutes, 800, reduced);
  const podium = index < 3;
  const medalGlow = ["#fbbf24", "#cbd5e1", "#d97706"][index];
  return (
    <motion.button
      type="button"
      initial={reduced ? false : { opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.04, duration: 0.3 }}
      onClick={onOpen}
      className={`group grid w-full grid-cols-[44px_1fr_auto] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition sm:grid-cols-[56px_1fr_auto_auto] ${
        isMine
          ? "border-[var(--accent)]/40 bg-[var(--accent-bg)]/30 shadow-[0_0_20px_rgba(113,212,255,.12)]"
          : "border-transparent hover:border-white/[.08] hover:bg-white/[.04]"
      }`}
    >
      {/* Rank / podium */}
      <div className="flex items-center justify-center">
        {podium ? (
          <div className="relative flex h-11 w-11 items-center justify-center">
            <div className="absolute inset-0 rounded-full blur-md" style={{ background: `${medalGlow}55` }} />
            <Image src={MEDAL_IMAGES[index]} alt={`${index + 1}º lugar`} width={40} height={40}
              className="relative h-10 w-10 object-contain drop-shadow-[0_0_8px_rgba(251,191,36,.5)]" unoptimized draggable={false} />
          </div>
        ) : (
          <span className="font-mono text-sm font-semibold text-[var(--text-faint)]">#{index + 1}</span>
        )}
      </div>

      {/* Group identity */}
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--accent-bg)] text-xl"
          style={{ boxShadow: `0 0 0 1px hsl(${groupAccent(entry.groupId)} 80% 60% / .35), 0 0 14px hsl(${groupAccent(entry.groupId)} 80% 60% / .2)` }}>
          {typeof entry.groupAvatarUrl === "string" && entry.groupAvatarUrl.trim() ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={entry.groupAvatarUrl} alt={entry.groupName} className="h-full w-full object-cover" />
          ) : (
            entry.groupAvatarEmoji
          )}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--text)]">
            {entry.groupName}
            {isMine && <span className="ml-2 rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[var(--accent)]">você</span>}
          </p>
          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-[var(--text-faint)]">
            <Users size={10} />{entry.memberCount} membros
          </p>
        </div>
      </div>

      {/* Focus time */}
      <div className="hidden text-right sm:block">
        <span className="font-mono text-sm font-bold text-[var(--accent)]">{fmtMinutes(minutes)}</span>
        <p className="text-[9px] uppercase tracking-wider text-[var(--text-faint)]">de foco</p>
      </div>
      <div className="text-right sm:hidden">
        <span className="font-mono text-xs font-bold text-[var(--accent)]">{fmtMinutes(minutes)}</span>
      </div>
    </motion.button>
  );
}

function GroupsRanking({ userGroupIds, onOpenGroup, reduced }: {
  userGroupIds: number[]; onOpenGroup: (id: number) => void; reduced: boolean;
}) {
  const [period, setPeriod] = useState<"TODAY" | "WEEK">("WEEK");
  const [entries, setEntries] = useState<GroupLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (p: "TODAY" | "WEEK") => {
    setLoading(true);
    try {
      const data = await api.getGlobalGroupsLeaderboard(p, 10);
      setEntries(data.entries.slice(0, 10));
    } catch { /* silent */ } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { Promise.resolve().then(() => void load(period)); }, [period, load]);

  return (
    <motion.div
      key={`ranking-${period}`}
      initial={reduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="glass-card overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-300/10 text-amber-300"
            style={{ boxShadow: "0 0 16px rgba(251,191,36,.2)" }}>
            <Trophy size={17} />
          </span>
          <div>
            <h3 className="font-display text-sm font-bold text-[var(--text)]">Ranking de grupos</h3>
            <p className="text-[10px] text-[var(--text-faint)]">Top 10 · foco total</p>
          </div>
        </div>
        {/* Today / week segmented toggle */}
        <div className="flex rounded-xl border border-[var(--border-subtle)] bg-white/[.03] p-1" role="tablist" aria-label="Período do ranking">
          {(["TODAY", "WEEK"] as const).map((p) => (
            <button
              key={p} role="tab" aria-selected={period === p}
              onClick={() => setPeriod(p)}
              className={`relative rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                period === p ? "text-white" : "text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              {period === p && (
                <motion.span layoutId="ranking-period-pill"
                  className="absolute inset-0 rounded-lg bg-[var(--accent-bg)] shadow-[inset_0_0_0_1px_rgba(113,212,255,.3)]" />
              )}
              <span className="relative z-10">{p === "TODAY" ? "Hoje" : "Semana"}</span>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2 p-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-2xl border border-white/[.05] px-4 py-3.5">
              <div className="h-10 w-10 animate-pulse rounded-full bg-white/[.06]" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-1/3 animate-pulse rounded bg-white/[.06]" />
                <div className="h-2.5 w-1/5 animate-pulse rounded bg-white/[.05]" />
              </div>
              <div className="h-4 w-14 animate-pulse rounded bg-white/[.06]" />
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
          <Trophy size={34} className="text-[var(--text-faint)]" strokeWidth={1.4} />
          <p className="text-sm font-medium text-[var(--text-muted)]">Nenhum grupo no ranking ainda</p>
          <p className="text-xs text-[var(--text-faint)]">Complete sessões de foco em grupo para aparecer aqui.</p>
        </div>
      ) : (
        <div className="space-y-1.5 p-3">
          {entries.map((entry, i) => (
            <RankingRow
              key={entry.groupId}
              entry={entry} index={i}
              isMine={userGroupIds.includes(entry.groupId)}
              onOpen={() => onOpenGroup(entry.groupId)}
              reduced={reduced}
            />
          ))}
        </div>
      )}

      {entries.length > 0 && (
        <p className="border-t border-[var(--border-subtle)] px-5 py-3 text-center text-[10px] text-[var(--text-faint)]">
          Exibindo os {entries.length} primeiros grupos
        </p>
      )}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Create group modal (multi-step)                                    */
/* ------------------------------------------------------------------ */

const GROUP_EMOJIS = ["⚡", "🔥", "✨", "💎", "🌙", "☀️", "🌊", "🌿", "🎯", "💜", "🌀", "⭐", "🚀", "🧠"];
const NAME_MAX = 40;
const DESC_MAX = 140;

type CreateStep = "details" | "invite" | "success";

function CreateGroupModal({ open, onClose, onCreated }: {
  open: boolean;
  onClose: () => void;
  onCreated: (group: GroupDetail) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const [step, setStep] = useState<CreateStep>("details");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [emoji, setEmoji] = useState("⚡");
  const [iconUrl, setIconUrl] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [friendsLoaded, setFriendsLoaded] = useState(false);
  const [friendQuery, setFriendQuery] = useState("");
  const [inviteIds, setInviteIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [createdGroup, setCreatedGroup] = useState<GroupDetail | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Reset when closed
  useEffect(() => {
    if (!open) {
      const t = setTimeout(() => {
        setStep("details"); setName(""); setDescription(""); setEmoji("⚡");
        setIconUrl(null); setIsPublic(false); setInviteIds([]);
        setFriendQuery(""); setError(""); setCreatedGroup(null);
      }, 250);
      return () => clearTimeout(t);
    }
  }, [open]);

  // Load friends lazily on first open of step 2
  useEffect(() => {
    if (!open || friendsLoaded) return;
    api.getFriends()
      .then(({ friends: f }) => { setFriends(f); setFriendsLoaded(true); })
      .catch(() => setFriendsLoaded(true));
  }, [open, friendsLoaded]);

  // Esc to close + focus the dialog on open
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !creating) onClose(); };
    document.addEventListener("keydown", onKey);
    dialogRef.current?.querySelector<HTMLElement>("input, button")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, creating, onClose]);

  const nameValid = name.trim().length > 0 && name.trim().length <= NAME_MAX;
  const canContinue = nameValid && !creating;

  const filteredFriends = friends.filter((f) =>
    f.displayName.toLowerCase().includes(friendQuery.trim().toLowerCase()),
  );

  async function handleIconFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 7 * 1024 * 1024) {
      setError("Escolha uma imagem de até 7 MB.");
      return;
    }
    try {
      setIconUrl(await imageToDataUrl(file));
      setError("");
    } catch {
      setError("Não foi possível ler a imagem.");
    }
  }

  async function handleCreate() {
    if (!nameValid || creating) return;
    setCreating(true);
    setError("");
    try {
      const { group } = await api.createGroup({
        name: name.trim(),
        avatarEmoji: emoji,
        avatarUrl: iconUrl ?? undefined,
        description: description.trim() || undefined,
        isPublic,
        inviteIds,
      });
      setCreatedGroup(group);
      setStep("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível criar o grupo.");
    } finally {
      setCreating(false);
    }
  }

  function finish() {
    if (createdGroup) onCreated(createdGroup);
    onClose();
  }

  if (!open) return null;

  const stepIndex = step === "details" ? 0 : step === "invite" ? 1 : 2;

  return (
    <motion.div
      className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-6"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      role="dialog" aria-modal="true" aria-labelledby="create-group-title"
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !creating && onClose()} />

      <motion.div
        ref={dialogRef}
        initial={reduced ? false : { opacity: 0, y: 32, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 320, damping: 30 }}
        className="glass-card relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-white/[.1] sm:rounded-3xl"
        style={{ boxShadow: "0 30px 80px rgba(0,0,0,.6), 0 0 60px rgba(56,189,248,.08)" }}
      >
        {/* Stepper */}
        <div className="flex items-center justify-between border-b border-white/[.06] px-6 py-4">
          <div>
            <h2 id="create-group-title" className="font-display text-base font-bold text-[var(--text)]">
              {step === "details" ? "Novo grupo" : step === "invite" ? "Convidar amigos" : "Grupo criado!"}
            </h2>
            <div className="mt-2 flex items-center gap-1.5">
              {[0, 1, 2].map((i) => (
                <span key={i} className={`h-1 rounded-full transition-all duration-300 ${
                  i === stepIndex ? "w-6 bg-[var(--accent)] shadow-[0_0_8px_rgba(113,212,255,.7)]" : i < stepIndex ? "w-3 bg-[var(--accent)]/50" : "w-3 bg-white/10"
                }`} />
              ))}
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={creating}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-white/[.06] hover:text-[var(--text)] disabled:opacity-40">
            <XIcon size={17} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <AnimatePresence mode="wait">
            {step === "details" && (
              <motion.div key="details" initial={reduced ? false : { opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={reduced ? undefined : { opacity: 0, x: -16 }} transition={{ duration: 0.2 }} className="space-y-5">
                {/* Live preview card */}
                <div className="relative overflow-hidden rounded-2xl border border-white/[.08] p-4"
                  style={{ background: "linear-gradient(135deg, rgba(37,99,235,.14), rgba(56,189,248,.07))" }}>
                  <div className="flex items-center gap-3.5">
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl text-2xl"
                      style={{
                        background: iconUrl ? "#0d1b2d" : "linear-gradient(145deg,#1e3a8a,#0f1f3d)",
                        boxShadow: "0 0 0 2px rgba(56,189,248,.45), 0 0 20px rgba(56,189,248,.25)",
                      }}>
                      {iconUrl ? <img src={iconUrl} alt="" className="h-full w-full rounded-2xl object-cover" /> : emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-bold text-[var(--text)]">
                        {name.trim() || "Nome do grupo"}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-faint)]">
                        {description.trim() || "Sua descrição aparece aqui"}
                      </p>
                      <p className="mt-1 flex items-center gap-1 text-[10px] text-[var(--text-faint)]">
                        {isPublic ? <Globe size={10} className="text-emerald-300" /> : <Lock size={10} className="text-[var(--text-faint)]" />}
                        {isPublic ? "Grupo público" : "Somente por convite"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Name */}
                <div>
                  <label htmlFor="cg-name" className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                    Nome do grupo <span className="text-red-400">*</span>
                  </label>
                  <div className="relative">
                    <Hash size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-faint)]" />
                    <input
                      id="cg-name" type="text" value={name} maxLength={NAME_MAX}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex: Time Foco Total"
                      className="glass-card w-full rounded-xl py-2.5 pl-9 pr-16 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/50"
                    />
                    <span className={`absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10px] ${name.length > NAME_MAX * 0.9 ? "text-amber-300" : "text-[var(--text-faint)]"}`}>
                      {name.length}/{NAME_MAX}
                    </span>
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label htmlFor="cg-desc" className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Descrição</label>
                  <textarea
                    id="cg-desc" value={description} maxLength={DESC_MAX} rows={2}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="O que une esse grupo?"
                    className="glass-card w-full resize-none rounded-xl px-4 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/50"
                  />
                  <p className="mt-1 text-right font-mono text-[10px] text-[var(--text-faint)]">{description.length}/{DESC_MAX}</p>
                </div>

                {/* Icon: emoji picker + image upload */}
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Ícone do grupo</span>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {GROUP_EMOJIS.map((em) => (
                      <button
                        key={em} type="button" onClick={() => { setEmoji(em); setIconUrl(null); }}
                        aria-label={`Ícone ${em}`}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg text-lg transition ${
                          !iconUrl && emoji === em
                            ? "bg-[var(--accent-bg)] shadow-[inset_0_0_0_1px_rgba(113,212,255,.5),0_0_12px_rgba(113,212,255,.25)]"
                            : "bg-white/[.04] hover:bg-white/[.08]"
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                  <input ref={fileRef} id="cg-icon" type="file" accept="image/*" className="sr-only" onChange={handleIconFile} />
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="flex w-full items-center gap-3 rounded-xl border border-dashed border-[var(--border-subtle)] p-3 text-left transition hover:border-[var(--accent)]/50">
                    <ImageIcon size={16} className="shrink-0 text-[var(--accent)]" />
                    <span className="text-xs text-[var(--text-muted)]">
                      {iconUrl ? "Imagem personalizada selecionada — clique para trocar" : "Ou envie uma imagem (PNG/JPG até 7 MB)"}
                    </span>
                  </button>
                </div>

                {/* Privacy */}
                <div className="flex items-center justify-between rounded-xl border border-white/[.06] bg-white/[.03] px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    {isPublic ? <Globe size={15} className="text-emerald-300" /> : <Lock size={15} className="text-[var(--text-muted)]" />}
                    <div>
                      <p className="text-xs font-medium text-[var(--text)]">{isPublic ? "Grupo público" : "Somente por convite"}</p>
                      <p className="text-[10px] text-[var(--text-faint)]">{isPublic ? "Qualquer um pode encontrar e entrar" : "Só membros convidados participam"}</p>
                    </div>
                  </div>
                  <button
                    type="button" role="switch" aria-checked={isPublic}
                    onClick={() => setIsPublic((v) => !v)}
                    className={`relative h-6 w-11 rounded-full transition-colors ${isPublic ? "bg-[var(--accent)]" : "bg-white/10"}`}
                  >
                    <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 32 }}
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow ${isPublic ? "right-0.5" : "left-0.5"}`} />
                  </button>
                </div>

                {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
              </motion.div>
            )}

            {step === "invite" && (
              <motion.div key="invite" initial={reduced ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={reduced ? undefined : { opacity: 0, x: 16 }} transition={{ duration: 0.2 }} className="space-y-4">
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  Convide amigos agora ou adicione depois. Você também pode pular esta etapa.
                </p>
                <div className="relative">
                  <Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-faint)]" />
                  <input
                    type="text" value={friendQuery} onChange={(e) => setFriendQuery(e.target.value)}
                    placeholder="Buscar amigos…"
                    className="glass-card w-full rounded-xl py-2.5 pl-9 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/50"
                  />
                </div>
                {inviteIds.length > 0 && (
                  <p className="text-[11px] text-[var(--accent)]">{inviteIds.length} {inviteIds.length === 1 ? "amigo selecionado" : "amigos selecionados"}</p>
                )}
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {filteredFriends.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[var(--text-faint)]">
                      {friendsLoaded ? "Nenhum amigo encontrado." : "Carregando amigos…"}
                    </p>
                  ) : filteredFriends.map((f) => {
                    const selected = inviteIds.includes(f.id);
                    return (
                      <button key={f.id} type="button"
                        onClick={() => setInviteIds((prev) => selected ? prev.filter((id) => id !== f.id) : [...prev, f.id])}
                        aria-pressed={selected}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                          selected ? "bg-[var(--accent-bg)] shadow-[inset_0_0_0_1px_rgba(113,212,255,.3)]" : "hover:bg-white/[.04]"
                        }`}>
                        <UserAvatar user={f} size={34} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-[var(--text)]">{f.displayName}</p>
                          {f.username && <p className="truncate text-[10px] text-[var(--text-faint)]">@{f.username}</p>}
                        </div>
                        <span className={`flex h-5 w-5 items-center justify-center rounded-md border transition ${
                          selected ? "border-[var(--accent)] bg-[var(--accent)] text-black" : "border-[var(--border-subtle)]"
                        }`}>
                          {selected && <Check size={12} strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
              </motion.div>
            )}

            {step === "success" && createdGroup && (
              <motion.div key="success" initial={reduced ? false : { opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 20 }} className="flex flex-col items-center gap-4 py-8 text-center">
                {/* Energy burst */}
                <div className="relative">
                  <motion.div
                    initial={reduced ? false : { scale: 0, opacity: 0.8 }}
                    animate={{ scale: 2.2, opacity: 0 }}
                    transition={{ duration: 0.9, ease: "easeOut" }}
                    className="absolute inset-0 rounded-full bg-cyan-300/30 blur-xl"
                  />
                  <motion.div
                    initial={reduced ? false : { scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 300, damping: 18, delay: 0.1 }}
                    className="relative flex h-20 w-20 items-center justify-center rounded-full"
                    style={{ background: "radial-gradient(circle at 35% 30%, rgba(125,211,252,.6), rgba(37,99,235,.5))", boxShadow: "0 0 50px rgba(56,189,248,.6)" }}
                  >
                    <Check size={36} className="text-white" strokeWidth={3} />
                  </motion.div>
                  {/* burst particles */}
                  {!reduced && [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
                    const angle = (i / 8) * Math.PI * 2;
                    return (
                      <motion.span
                        key={i}
                        className="absolute left-1/2 top-1/2 h-1.5 w-1.5 rounded-full"
                        style={{ background: i % 2 ? "#fbbf24" : "#38bdf8" }}
                        initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                        animate={{ x: Math.cos(angle) * 70, y: Math.sin(angle) * 70, opacity: 0, scale: 0.3 }}
                        transition={{ duration: 0.8, delay: 0.15, ease: "easeOut" }}
                      />
                    );
                  })}
                </div>
                <div>
                  <p className="font-display text-xl font-bold text-[var(--text)]">{createdGroup.name} criado!</p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {inviteIds.length > 0
                      ? `${inviteIds.length} ${inviteIds.length === 1 ? "convite enviado" : "convites enviados"}. O grupo já está pronto para focar.`
                      : "O grupo já está pronto para focar junto."}
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-3 border-t border-white/[.06] px-6 py-4">
          {step === "details" && (
            <>
              <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm text-[var(--text-muted)] transition hover:text-[var(--text)]">
                Cancelar
              </button>
              <button type="button" onClick={() => setStep("invite")} disabled={!canContinue}
                className="btn-primary flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm disabled:opacity-40">
                Continuar <ArrowRight size={15} />
              </button>
            </>
          )}
          {step === "invite" && (
            <>
              <button type="button" onClick={() => setStep("details")} className="flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm text-[var(--text-muted)] transition hover:text-[var(--text)]">
                <ArrowLeft size={15} /> Voltar
              </button>
              <button type="button" onClick={handleCreate} disabled={creating}
                className="btn-primary flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm disabled:opacity-40">
                {creating ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                {creating ? "Criando…" : "Criar grupo"}
              </button>
            </>
          )}
          {step === "success" && (
            <button type="button" onClick={finish}
              className="btn-primary mx-auto flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm">
              <MessageCircle size={15} /> Entrar no grupo
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Page                                                          */
/* ------------------------------------------------------------------ */

export default function GruposPage({ initialGroupId }: { initialGroupId?: number }) {
  const { user, loading: authLoading } = useAuthRedirect({ ifGuest: "/" });
  const {
    profileId: contextProfileId,
    displayName: currentDisplayName,
    photoUrl: currentPhotoUrl,
  } = useProfile();
  const reduced = useReducedMotion() ?? false;

  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [userGroupIds, setUserGroupIds] = useState<number[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GroupsTab>("meus");
  const [invites, setInvites] = useState<GroupInvite[]>([]);
  const [respondingInvite, setRespondingInvite] = useState<number | null>(null);

  /* Create modal */
  const [showCreate, setShowCreate] = useState(false);

  /* Detail view */
  const [activeGroup, setActiveGroup] = useState<GroupDetail | null>(null);
  const openedInitialGroup = useRef(false);

  /* Current user's app-level profile id (parseProfileId(uid)). All ownership
     comparisons (member.id, senderId, etc.) must use this, NEVER user.uid. */
    const [myProfileId, setMyProfileId] = useState<string | null>(null);
  const [profileIdReady, setProfileIdReady] = useState(false);

  const currentUserId = myProfileId ?? contextProfileId ?? "";
  const effectiveProfileIdReady = profileIdReady || Boolean(contextProfileId);

  useEffect(() => {
    if (contextProfileId) {
      setMyProfileId(contextProfileId);
      setProfileIdReady(true);
    }
  }, [contextProfileId]);

  /* Conversation list context menu */
  const [listMenu, setListMenu] = useState<{ x: number; y: number; group: GroupSummary } | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let attempts = 0;
    const retry = () => {
      if (!active) return;
      attempts += 1;
      if (attempts <= 3) setTimeout(attempt, 1200 * attempts);
      // never turn profileIdReady on without a resolved id: the raw uid is
      // never a valid ownership key, so the chat stays on its loading state.
    };
    const attempt = () => {
      if (!active) return;
      api.getProfile()
        .then(({ user: profile }) => {
          if (!active || !profile?.id) { retry(); return; }
          setMyProfileId(profile.id);
          setProfileIdReady(true);
        })
        .catch(() => retry());
    };
    attempt();
    return () => { active = false; };
  }, [user]);

  const loadGroups = useCallback(async () => {
    try {
      setError(null);
      const { groups: g } = await api.getGroups();
      setGroups(g);
      setUserGroupIds(g.map((x) => x.id));
    } catch {
      setError("Não foi possível carregar os grupos.");
    } finally {
      setLoadingData(false);
    }
  }, []);

  const loadInvites = useCallback(async () => {
    try {
      const { invites: pending } = await api.getGroupInvites();
      setInvites(pending);
    } catch {
      setError("Não foi possível carregar os convites.");
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      return Promise.all([loadGroups(), loadInvites()]);
    });
    return () => { cancelled = true; };
  }, [authLoading, user, loadGroups, loadInvites]);

  useEffect(() => {
    if (!initialGroupId || openedInitialGroup.current || authLoading || !user) return;
    openedInitialGroup.current = true;
    api.getGroup(initialGroupId)
      .then(({ group }) => setActiveGroup(group))
      .catch(() => setError("Não foi possível abrir o grupo."));
  }, [authLoading, initialGroupId, user]);

  // Live-refresh pending group invites so new invites appear in the Caixa de
  // Entrada without the invitee having to reload the page.
  useEffect(() => {
    if (authLoading || !user) return;
    const id = setInterval(() => { loadInvites(); }, 8000);
    return () => clearInterval(id);
  }, [authLoading, user, loadInvites]);

  async function respondToInvite(invite: GroupInvite, response: "accepted" | "rejected") {
    if (respondingInvite) return;
    setRespondingInvite(invite.id);
    try {
      await api.respondToGroupInvite(invite.id, response);
      setInvites((prev) => prev.filter((item) => item.id !== invite.id));
      if (response === "accepted") await loadGroups();
    } catch {
      setError("Não foi possível responder ao convite.");
    } finally {
      setRespondingInvite(null);
    }
  }

  const handleGroupCreated = useCallback((group: GroupDetail) => {
    setGroups((prev) => [
      {
        id: group.id, name: group.name, avatarEmoji: group.avatarEmoji,
        avatarUrl: group.avatarUrl, description: group.description,
        memberCount: group.members.length, weeklyFocusMinutes: group.weeklyFocusMinutes,
        todayFocusMinutes: 0,
        membersPreview: group.members.slice(0, 4).map((m) => {
          const isMe = m.id === currentUserId;
          return {
            id: m.id,
            displayName: isMe ? (currentDisplayName ?? m.displayName) : m.displayName,
            photoUrl: isMe ? (currentPhotoUrl ?? m.photoUrl) : m.photoUrl,
            role: m.role,
          };
        }),
        unreadCount: 0, mentionCount: 0,
      },
      ...prev.filter((g) => g.id !== group.id),
    ]);
    setUserGroupIds((prev) => (prev.includes(group.id) ? prev : [...prev, group.id]));
    setActiveGroup(group);
    setTab("meus");
  }, [contextProfileId, currentDisplayName, currentPhotoUrl, currentUserId]);

  const openGroup = useCallback((id: number) => {
    api.getGroup(id).then(({ group }) => setActiveGroup(group)).catch(() => {});
  }, []);

  if (authLoading || !user) {
    return (
      <div className="min-h-screen theme-bg flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
      </div>
    );
  }

  const focusingNow = groups.reduce((sum, g) => sum + (g.focusNowCount ?? 0), 0);

  return (
    <AppShell>
      <main className={`relative ${activeGroup ? "flex h-[calc(100dvh-126px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] min-h-0 flex-col overflow-hidden px-5 sm:px-8 lg:h-dvh lg:px-12" : "min-h-screen px-5 py-7 sm:px-8 lg:px-12 lg:py-10"}`}>
        {!activeGroup && (
          <GroupsPageHeader
            groupCount={groups.length}
            focusingNow={focusingNow}
            inviteCount={invites.length}
            onCreate={() => setShowCreate(true)}
          />
        )}

        {error && (
          <div className="glass-card mb-8 border-[var(--red)]/20 bg-[var(--red-bg)] p-4 text-sm text-[var(--red)]">
            {error}
          </div>
        )}

        <AnimatePresence mode="wait">
          {activeGroup ? (
            <GroupDetailPanel
              key={`detail-${activeGroup.id}`}
              group={activeGroup}
              currentUserId={currentUserId}
              profileIdReady={effectiveProfileIdReady}
              reduced={reduced}
              onBack={() => setActiveGroup(null)}
              onRead={(groupId) => setGroups((prev) => prev.map((g) => g.id === groupId ? { ...g, unreadCount: 0, mentionCount: 0 } : g))}
            />
          ) : (
            <motion.div key="list" initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>

              <PremiumTabs tab={tab} onChange={setTab} inviteCount={invites.length} />

              <AnimatePresence mode="wait" initial={false}>
                {tab === "ranking" && (
                  <motion.div
                    key="panel-ranking"
                    id="groups-panel-ranking"
                    role="tabpanel"
                    aria-labelledby="groups-tab-ranking"
                    initial={reduced ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -8 }}
                    transition={{ duration: 0.25, ease: "easeOut" }}
                  >
                    <GroupsRanking userGroupIds={userGroupIds} onOpenGroup={openGroup} reduced={reduced} />
                  </motion.div>
                )}

                {tab === "inbox" && (
                  <motion.div
                    key="panel-inbox"
                    id="groups-panel-inbox"
                    role="tabpanel"
                    aria-labelledby="groups-tab-inbox"
                    initial={reduced ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -8 }}
                    transition={{ duration: 0.25, ease: "easeOut" }}
                  >
                    <InviteInbox
                      invites={invites}
                      respondingId={respondingInvite}
                      onRespond={respondToInvite}
                      reduced={reduced}
                    />
                  </motion.div>
                )}

                {tab === "meus" && (
                  <motion.div
                    key="panel-meus"
                    id="groups-panel-meus"
                    role="tabpanel"
                    aria-labelledby="groups-tab-meus"
                    initial={reduced ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -8 }}
                    transition={{ duration: 0.25, ease: "easeOut" }}
                  >
                    {loadingData ? (
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {Array.from({ length: 6 }).map((_, i) => <GroupCardSkeleton key={i} />)}
                      </div>
                    ) : groups.length === 0 ? (
                      <EmptyGroupsHero
                        reduced={reduced}
                        inviteCount={invites.length}
                        onCreate={() => setShowCreate(true)}
                        onShowInbox={() => setTab("inbox")}
                      />
                    ) : (
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {groups.map((g) => (
                          <GroupCard
                            key={g.id}
                            group={g}
                            reduced={reduced}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setListMenu({ x: e.clientX, y: e.clientY, group: g });
                            }}
                            onOpen={() => {
                              api.getGroup(g.id)
                                .then(({ group }) => { setError(null); setActiveGroup(group); })
                                .catch(() => setError("Não foi possível abrir o grupo."));
                              if (g.unreadCount > 0) setGroups((prev) => prev.map((x) => x.id === g.id ? { ...x, unreadCount: 0 } : x));
                              if (g.mentionCount > 0) setGroups((prev) => prev.map((x) => x.id === g.id ? { ...x, mentionCount: 0 } : x));
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Conversation list context menu */}
        {listMenu && (
          <ConversationContextMenu
            x={listMenu.x}
            y={listMenu.y}
            onClose={() => setListMenu(null)}
            actions={[
              convActions.markAsRead(() => {
                if (listMenu.group.unreadCount > 0 || listMenu.group.mentionCount > 0) {
                  api.markGroupRead(listMenu.group.id).catch(() => {});
                  setGroups((prev) =>
                    prev.map((x) =>
                      x.id === listMenu.group.id ? { ...x, unreadCount: 0, mentionCount: 0 } : x,
                    ),
                  );
                }
              }),
              convActions.leave(() => {
                api.groupAction(listMenu.group.id, "leave")
                  .then(() => {
                    setGroups((prev) => prev.filter((x) => x.id !== listMenu.group.id));
                    setUserGroupIds((prev) => prev.filter((id) => id !== listMenu.group.id));
                  })
                  .catch(() => setError("Não foi possível sair do grupo."));
              }),
            ]}
          />
        )}

        <AnimatePresence>
          <CreateGroupModal
            open={showCreate}
            onClose={() => setShowCreate(false)}
            onCreated={handleGroupCreated}
          />
        </AnimatePresence>
      </main>
    </AppShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Group Detail Panel                                                 */
/* ------------------------------------------------------------------ */

function GroupDetailPanel({
  group: initialGroup, currentUserId, profileIdReady, reduced, onBack, onRead,
}: {
  group: GroupDetail; currentUserId: string; profileIdReady: boolean; reduced: boolean;
  onBack: () => void; onRead: (groupId: number) => void;
}) {
  const [group, setGroup] = useState<GroupDetail>(initialGroup);
  const [tab, setTab] = useState<"chat" | "members" | "stats" | "settings">("chat");
  const [statsPeriod, setStatsPeriod] = useState<StatsPeriod>("ALL_TIME");
  const [milestones, setMilestones] = useState<GroupMilestoneStatus[]>([]);
  const [totalMinutes, setTotalMinutes] = useState(0);
  const {
    displayName: ownDisplayName,
    photoUrl: ownPhotoUrl,
    equippedDecorationId: ownEquippedDecorationId,
  } = useProfile();

  const withOwnOverride = <T extends { id: string; displayName: string; photoUrl?: string; equippedDecorationId?: string }>(member: T): T => {
    if (member.id !== currentUserId) return member;
    return {
      ...member,
      displayName: ownDisplayName ?? member.displayName,
      photoUrl: ownPhotoUrl ?? member.photoUrl,
      equippedDecorationId: ownEquippedDecorationId ?? member.equippedDecorationId,
    };
  };

  /* Member/role derived */
  const rawMe = group.members.find((m) => m.id === currentUserId);
  const me = rawMe ? withOwnOverride(rawMe) : undefined;
  const myRole = me?.role ?? "MEMBER";
  const isOwner = myRole === "OWNER";
  const isAdmin = myRole === "ADMIN";

  /* Chat state */
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<GroupPinnedMessage[]>([]);
  const [replyingTo, setReplyingTo] = useState<GroupMessage | null>(null);
  const lastIdRef = useRef<number | undefined>(undefined);
  // Optimistic sends: messages shown immediately with a negative temp id while
  // the request is in flight. Merged back into every server list so polls can
  // never "lose" a message that hasn't been confirmed yet.
  const pendingRef = useRef<GroupMessage[]>([]);
  const tempIdRef = useRef(0);

  const nextTempId = useCallback(() => -(++tempIdRef.current), []);

  const applyServerMessages = useCallback((msgs: GroupMessage[]) => {
    const uniqueServer = [...new Map(msgs.map((message) => [message.id, message])).values()];
    const serverIds = new Set(uniqueServer.map((m) => m.id));
    const stillPending = pendingRef.current.filter((p) => !serverIds.has(p.id));
    const merged = [...uniqueServer, ...stillPending].sort((a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id - b.id,
    );
    setMessages(merged);
    if (msgs.length > 0) lastIdRef.current = msgs[msgs.length - 1].id;
    return merged;
  }, []);

  const confirmMessage = useCallback((tempId: number, message: GroupMessage) => {
    pendingRef.current = pendingRef.current.filter((p) => p.id !== tempId);
    setMessages((prev) => {
      const tempIndex = prev.findIndex((m) => m.id === tempId);
      const next = prev.filter((m) => m.id !== tempId && m.id !== message.id);
      next.splice(tempIndex < 0 ? next.length : Math.min(tempIndex, next.length), 0, message);
      return next;
    });
  }, []);

  const addOptimisticMessage = useCallback((message: GroupMessage) => {
    pendingRef.current = [...pendingRef.current, message];
    setMessages((prev) => [...prev, message]);
  }, []);

  /* Settings state */
  const [editName, setEditName] = useState(group.name);
  const [editDesc, setEditDesc] = useState(group.description ?? "");
  const [editPublic, setEditPublic] = useState(group.isPublic);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingIcon, setSavingIcon] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [memberMenu, setMemberMenu] = useState<{ x: number; y: number; member: GroupMember } | null>(null);
  const [confirmAction, setConfirmAction] = useState<"leave" | "delete" | null>(null);
  const [inviteIds, setInviteIds] = useState<string[]>([]);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [inviting, setInviting] = useState(false);
  const [messageError, setMessageError] = useState("");
  const [messageSuccess, setMessageSuccess] = useState("");
  const iconRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    api.markGroupRead(group.id).then(() => { if (!cancelled) onRead(group.id); }).catch(() => {});
    return () => { cancelled = true; };
  }, [group.id, onRead]);

  useEffect(() => {
    let cancelled = false;
    api.getGroupMessages(group.id)
      .then(({ messages: msgs }) => {
        if (cancelled) return;
        applyServerMessages(msgs);
      })
      .catch(() => { if (!cancelled) setMessageError("Não foi possível carregar as mensagens."); });
    api.getGroupPinnedMessages(group.id)
      .then(({ pins }) => { if (!cancelled) setPinnedMessages(pins); })
      .catch(() => { /* silent */ });
    return () => { cancelled = true; };
  }, [group.id, applyServerMessages]);

  /* Load milestones + rank when stats tab opens */
  useEffect(() => {
    if (tab !== "stats") return;
    api.getGroupMilestones(group.id).then((d) => {
      setMilestones(d.milestones);
      setTotalMinutes(d.totalMinutes);
    }).catch(() => {});
  }, [tab, group.id]);

  /* Poll messages (and pins, so expired pins leave the banner automatically) */
  useEffect(() => {
    if (tab !== "chat") return;
    const interval = setInterval(async () => {
      if (document.hidden) return;
      try {
        const [{ messages: msgs }, { pins }] = await Promise.all([
          api.getGroupMessages(group.id),
          api.getGroupPinnedMessages(group.id),
        ]);
        applyServerMessages(msgs);
        setPinnedMessages(pins);
        setMessageError("");
      } catch {
        setMessageError("A conexão do chat caiu. Reconectando e sincronizando mensagens…");
      }
      // Heartbeat while visible: refreshes group_reads so the server
      // treats this chat as open and skips bell notifications.
      void api.markGroupRead(group.id).then(() => onRead(group.id)).catch(() => {});
    }, 5000);
    return () => clearInterval(interval);
  }, [group.id, tab, applyServerMessages]);

  useEffect(() => {
    if (!tab.includes("settings")) return;
    if (friends.length > 0) return;
    api.getFriends().then(({ friends: f }) => setFriends(f)).catch(() => {});
  }, [tab, friends.length]);

  /* Composer persistence — the composer UI (upload + mic) lives in the shared
     ChatComposer; these wrappers optimistically render the message instantly,
     then swap in the server-confirmed copy. Failures restore the input + error
     by rethrowing so the composer can surface them. */

  const chatMessages = messages.map((m) => {
    const message = groupToChatMessage(m);
    if (m.senderId !== currentUserId) return message;
    return {
      ...message,
      senderName: ownDisplayName ?? message.senderName,
      senderPhotoUrl: ownPhotoUrl ?? message.senderPhotoUrl,
      senderEquippedDecorationId: ownEquippedDecorationId ?? message.senderEquippedDecorationId,
    };
  });
  const pinnedChatMessages = pinnedMessages.map(groupPinnedToChatMessage);

  function makeOptimistic(opts: { body?: string; messageType?: GroupMessage["messageType"]; replyToId?: number; mediaUrl?: string; mediaDurationSeconds?: number; mediaFileName?: string; mediaMimeType?: string; mediaSizeBytes?: number }): GroupMessage {
    return {
      id: nextTempId(),
      groupId: group.id,
      senderId: currentUserId,
      senderName: me?.displayName ?? currentUserId,
      senderPhotoUrl: me?.photoUrl,
      senderEquippedDecorationId: me?.equippedDecorationId,
      senderRole: myRole,
      body: opts.body,
      messageType: opts.messageType ?? "TEXT",
      mediaUrl: opts.mediaUrl,
      mediaDurationSeconds: opts.mediaDurationSeconds,
      mediaFileName: opts.mediaFileName,
      mediaMimeType: opts.mediaMimeType,
      mediaSizeBytes: opts.mediaSizeBytes,
      createdAt: new Date().toISOString(),
      replyToId: opts.replyToId,
      pending: true,
    };
  }

  async function handleSend(body: string) {
    const temp: GroupMessage = makeOptimistic({ body, messageType: "TEXT" });
    addOptimisticMessage(temp);
    try {
      const { message } = await api.sendGroupMessage(group.id, body);
      confirmMessage(temp.id, message);
    } catch (err) {
      pendingRef.current = pendingRef.current.filter((p) => p.id !== temp.id);
      setMessages((prev) => prev.filter((m) => m.id !== temp.id));
      throw err;
    }
  }

  async function handleReply(body: string, replyToId: number) {
    const temp: GroupMessage = makeOptimistic({ body, messageType: "TEXT", replyToId });
    addOptimisticMessage(temp);
    setReplyingTo(null);
    try {
      const { message } = await api.sendGroupMessage(group.id, body, { replyToId });
      confirmMessage(temp.id, message);
    } catch (err) {
      pendingRef.current = pendingRef.current.filter((p) => p.id !== temp.id);
      setMessages((prev) => prev.filter((m) => m.id !== temp.id));
      throw err;
    }
  }

  async function handleComposerSend(body: string) {
    setMessageError("");
    if (replyingTo) await handleReply(body, replyingTo.id);
    else await handleSend(body);
  }

  async function handleComposerSendMedia(opts: { messageType: string; mediaUrl?: string; body?: string; mediaDurationSeconds?: number; mediaFileName?: string; mediaMimeType?: string; mediaSizeBytes?: number }) {
    const temp: GroupMessage = makeOptimistic({
      body: opts.body,
      messageType: opts.messageType as GroupMessage["messageType"],
      mediaUrl: opts.mediaUrl,
      mediaDurationSeconds: opts.mediaDurationSeconds,
      mediaFileName: opts.mediaFileName,
      mediaMimeType: opts.mediaMimeType,
      mediaSizeBytes: opts.mediaSizeBytes,
    });
    addOptimisticMessage(temp);
    try {
      const { message } = await api.sendGroupMessage(group.id, opts.body ?? "", {
        messageType: opts.messageType,
        mediaUrl: opts.mediaUrl,
        mediaDurationSeconds: opts.mediaDurationSeconds,
        mediaFileName: opts.mediaFileName,
        mediaMimeType: opts.mediaMimeType,
        mediaSizeBytes: opts.mediaSizeBytes,
      });
      confirmMessage(temp.id, message);
    } catch (err) {
      pendingRef.current = pendingRef.current.filter((p) => p.id !== temp.id);
      setMessages((prev) => prev.filter((m) => m.id !== temp.id));
      throw err;
    }
  }

  async function handleEditMessage(messageId: number, newBody: string) {
    try {
      const { message } = await api.editGroupMessage(messageId, group.id, newBody);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? message : m)));
    } catch {
      setMessageError("Não foi possível editar a mensagem.");
    }
  }

  async function handleDeleteMessage(messageId: number) {
    try {
      await api.deleteGroupMessage(messageId, group.id);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch {
      setMessageError("Não foi possível apagar a mensagem.");
    }
  }

  async function handleReactMessage(messageId: number, emoji: string) {
    try {
      const { message } = await api.reactToGroupMessage(messageId, emoji);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? message : m)));
    } catch {
      setMessageError("Não foi possível reagir à mensagem.");
    }
  }

  async function handleTogglePin(messageId: number, durationDays?: 7 | 14 | 30) {
    try {
      await api.pinGroupMessage(messageId, durationDays);
      const [{ messages: msgs }, { pins }] = await Promise.all([
        api.getGroupMessages(group.id),
        api.getGroupPinnedMessages(group.id),
      ]);
      setMessages(msgs);
      setPinnedMessages(pins);
      lastIdRef.current = msgs.length > 0 ? msgs[msgs.length - 1].id : undefined;
      setMessageError("");
    } catch (e) {
      setMessageError(e instanceof Error && e.message ? e.message : "Não foi possível fixar a mensagem.");
    }
  }

  /* Members */
  async function runMemberAction(action: MemberAction) {
    setMemberMenu(null);
    if (busyMemberId) return;
    const m = action.member;
    setBusyMemberId(m.id);
    setMessageError("");
    try {
      if (action.type === "ban") {
        await api.setGroupMemberBanned(group.id, m.id, true);
        setGroup((g) => g ? { ...g, members: g.members.map((x) => x.id === m.id ? { ...x, isBanned: true } : x) } : g);
      } else if (action.type === "unban") {
        await api.setGroupMemberBanned(group.id, m.id, false);
        setGroup((g) => g ? { ...g, members: g.members.map((x) => x.id === m.id ? { ...x, isBanned: false } : x) } : g);
      } else if (action.type === "kick") {
        await api.removeGroupMember(group.id, m.id);
        setGroup((g) => g ? { ...g, members: g.members.filter((x) => x.id !== m.id) } : g);
      } else if (action.type === "promote" || action.type === "demote") {
        const role = action.type === "promote" ? "ADMIN" : "MEMBER";
        await api.updateGroupMemberRole(group.id, m.id, role);
        setGroup((g) => g ? { ...g, members: g.members.map((x) => x.id === m.id ? { ...x, role } : x) } : g);
      }
    } catch (e) {
      setMessageError(e instanceof Error ? e.message : "Operação falhou.");
    } finally {
      setBusyMemberId(null);
    }
  }

  function actionsFor(m: GroupMember): MemberAction[] {
    if (m.id === currentUserId || m.role === "OWNER") return [];
    const actions: MemberAction[] = [];
    if (m.isBanned) {
      if (isOwner || (isAdmin && m.role === "MEMBER")) actions.push({ type: "unban", member: m });
      if (isOwner) actions.push({ type: "kick", member: m });
      return actions;
    }
    if (isOwner) {
      if (m.role === "ADMIN") actions.push({ type: "demote", member: m }, { type: "ban", member: m });
      if (m.role === "MEMBER") actions.push({ type: "promote", member: m }, { type: "ban", member: m });
    }
    return actions;
  }

  async function saveSettings() {
    if (savingSettings) return;
    setSavingSettings(true);
    setMessageError("");
    try {
      await api.updateGroupDetails(group.id, { name: editName, description: editDesc, isPublic: editPublic });
      setGroup((g) => g ? { ...g, name: editName, description: editDesc, isPublic: editPublic } : g);
    } catch (e) {
      setMessageError(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleIconUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 7 * 1024 * 1024) {
      setMessageError("Escolha uma imagem de até 7 MB.");
      event.target.value = "";
      return;
    }
    setSavingIcon(true);
    setMessageError("");
    try {
      const avatarUrl = await imageToDataUrl(file);
      await api.updateGroupDetails(group.id, { avatarUrl });
      setGroup((g) => g ? { ...g, avatarUrl } : g);
    } catch {
      setMessageError("Não foi possível atualizar o ícone.");
    } finally {
      setSavingIcon(false);
      event.target.value = "";
    }
  }

  async function inviteFriends() {
    if (inviting || inviteIds.length === 0) return;
    setInviting(true);
    setMessageError("");
    setMessageSuccess("");
    try {
      const n = inviteIds.length;
      await api.inviteToGroup(group.id, inviteIds);
      const { group: fresh } = await api.getGroup(group.id, "WEEK");
      setGroup(fresh);
      setInviteIds([]);
      setMessageSuccess(`Pedido enviado com sucesso${n > 1 ? ` (${n} amigos)` : ""}!`);
      window.setTimeout(() => setMessageSuccess(""), 4000);
    } catch (e) {
      setMessageError(e instanceof Error ? e.message : "Não foi possível convidar.");
    } finally {
      setInviting(false);
    }
  }

  async function doConfirmAction() {
    if (!confirmAction) return;
    setSavingSettings(true);
    try {
      await api.groupAction(group.id, confirmAction);
      onBack();
    } catch (e) {
      setMessageError(e instanceof Error ? e.message : "Ação falhou.");
      setConfirmAction(null);
      setSavingSettings(false);
    }
  }

  const sortedMembers = group.members.slice().sort(
    (a, b) => (ROLE_ORDER[a.role] ?? 2) - (ROLE_ORDER[b.role] ?? 2) || a.displayName.localeCompare(b.displayName),
  );
  const mentionMembers = group.members.map((m) => {
    const member = withOwnOverride(m);
    return {
      id: member.id,
      displayName: member.displayName,
      username: member.username,
      photoUrl: member.photoUrl,
      equippedDecorationId: member.equippedDecorationId,
    };
  });

  return (
    <motion.div variants={slideLeft} initial="hidden" animate="visible" exit="exit"
            className="-mx-5 flex min-h-0 flex-1 flex-col overflow-hidden sm:-mx-8 lg:-mx-12">

      {/* Header */}
      <div className="flex flex-none items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg)]/80 px-5 py-3 backdrop-blur-lg sm:px-8 lg:px-12">
        <button onClick={onBack}
          className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--accent-bg)] hover:text-[var(--accent)]">
          <ArrowLeft size={20} />
        </button>
        {group.avatarUrl ? (
          <img src={group.avatarUrl} alt={group.name} className="h-9 w-9 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="text-2xl leading-none">{group.avatarEmoji}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-medium text-[var(--text)]">{group.name}</p>
          <p className="text-[11px] text-[var(--text-faint)]">
            {group.members.length} membros · {fmtMinutes(group.weeklyFocusMinutes)}/semana
          </p>
        </div>
        <div className="flex overflow-hidden rounded-xl border border-[var(--border-subtle)]">
          {(["chat", "members", "stats"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs transition ${t === tab ? "bg-[var(--accent-bg)] text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {t === "chat" && <><MessageCircle size={13} />Chat</>}
              {t === "members" && <><Users size={13} />Membros</>}
              {t === "stats" && <><TrendingUp size={13} />Stats</>}
            </button>
          ))}
          <button onClick={() => setTab((t) => (t === "settings" ? "chat" : "settings"))}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs transition ${tab === "settings" ? "bg-[var(--accent-bg)] text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
            <Settings size={13} />
          </button>
        </div>
      </div>

      {/* Message error banner */}
      {messageError && (
        <div className="border-b border-[var(--red)]/20 bg-[var(--red-bg)] px-5 py-2 text-xs text-[var(--red)] sm:px-8 lg:px-12">
          {messageError}
        </div>
      )}
      {/* Message success banner */}
      {messageSuccess && (
        <div className="border-b border-green-500/20 bg-green-500/10 px-5 py-2 text-xs text-green-400 sm:px-8 lg:px-12">
          {messageSuccess}
        </div>
      )}

      {/* Chat tab */}
      {tab === "chat" && (
        <div className="flex min-h-0 flex-1 flex-col">
        {profileIdReady ? (
        <ChatThread
          messages={chatMessages}
          currentUserId={currentUserId}
          reduced={reduced}
          conversationId={`group:${group.id}`}
          showAvatar
          showSenderName
          deleteSenderRoles={isOwner
            ? (["OWNER", "ADMIN", "MEMBER"] as const)
            : isAdmin
              ? (["MEMBER"] as const)
              : undefined}
          mentionMembers={mentionMembers}
          onSend={handleSend}
          onReply={handleReply}
          onEdit={handleEditMessage}
          onDelete={handleDeleteMessage}
          onReact={handleReactMessage}
          onTogglePin={handleTogglePin}
          pinnedMessages={pinnedChatMessages}
          onReplyMessage={(m) => {
            const gm = messages.find((x) => x.id === m.id);
            if (gm) setReplyingTo(gm);
          }}
          replyingTo={replyingTo ? groupToChatMessage(replyingTo) : null}
          onCancelReply={() => setReplyingTo(null)}
          onReachBottom={() => {
            api.markGroupRead(group.id).then(() => onRead(group.id)).catch(() => {});
          }}
          inputSlot={
            <ChatComposer
              replying={Boolean(replyingTo)}
              mentionMembers={mentionMembers}
              currentUserId={currentUserId}
              onSendText={handleComposerSend}
              onSendMedia={handleComposerSendMedia}
            />
          }
          />
        ) : (
        <div className="flex-1 min-h-0 flex items-center justify-center">
          <Loader2 size={18} className="animate-spin text-[var(--text-muted)]" />
        </div>
        )}
        </div>
      )}

      {/* Members tab */}
      {tab === "members" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 lg:px-12">
          <div className="glass-card mb-6 flex items-center gap-4 p-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--green-bg)] text-[var(--green)]">
              <Timer size={22} />
            </div>
            <div>
              <p className="text-lg font-bold text-[var(--text)]">{(() => { const m = group.weeklyFocusMinutes; const h = Math.floor(m / 60); const r = m % 60; return r > 0 ? `${h}h ${r}min` : `${h}h`; })()}<span className="ml-1 text-xs font-normal text-[var(--text-muted)]">foco</span></p>
              <p className="text-[11px] text-[var(--text-faint)]">foco total da semana</p>
            </div>
            <div className="ml-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent)]">
              <Users size={22} />
            </div>
            <div>
              <p className="text-lg font-bold text-[var(--text)]">{group.members.length}</p>
              <p className="text-[11px] text-[var(--text-faint)]">membros</p>
            </div>
          </div>
          <motion.div variants={stagger} initial="hidden" animate="visible" className="space-y-2">
            {sortedMembers.map((m) => {
              const displayMember = withOwnOverride(m);
              return (
                <motion.div key={m.id} variants={fadeUp} className="glass-card flex items-center gap-3 px-4 py-3">
                  <UserAvatar user={{ displayName: displayMember.displayName, photoUrl: displayMember.photoUrl, equippedDecorationId: displayMember.equippedDecorationId }} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-[var(--text)]">{displayMember.displayName}</p>
                      {m.isPremium && <PremiumBadge compact />}
                      {m.role === "OWNER" && <Image src="/tags/owner.png" alt="Dono do grupo" width={28} height={28} className="h-7 w-7 shrink-0 object-contain" unoptimized />}
                      {m.role === "ADMIN" && <Image src="/tags/admin.png" alt="Administrador" width={28} height={28} className="h-7 w-7 shrink-0 object-contain" unoptimized />}
                      {m.id === currentUserId && <span className="text-[9px] text-[var(--text-faint)]">(você)</span>}
                    </div>
                    {m.username && <p className="truncate text-xs text-[var(--text-muted)]">@{m.username}</p>}
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-[var(--orange)]">
                    <Image src={streakIconSource(m.currentStreak)} alt="streak" width={12} height={12} style={{ objectFit: "contain" }} unoptimized />
                    {m.currentStreak}
                  </div>
                  {m.isBanned && (
                    <span className="rounded-full bg-[var(--red-bg)] px-2 py-0.5 text-[9px] font-medium text-[var(--red)]">
                      banido
                    </span>
                  )}
                  {actionsFor(m).length > 0 && (
                    <button
                      title="Ações"
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setMemberMenu({ x: rect.right - 208, y: rect.bottom + 4, member: m });
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--accent-bg)] hover:text-[var(--accent)]"
                    >
                      <MoreVertical size={15} />
                    </button>
                  )}
                </motion.div>
              );
            })}
          </motion.div>
        </div>
      )}

      {/* Stats tab */}
      {tab === "stats" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 lg:px-12 space-y-5">
          <WeeklyQuestWidget groupId={group.id} />
          <GroupAchievementsWidget groupId={group.id} />
          {milestones.length > 0 && <MilestoneBar milestones={milestones} totalMinutes={totalMinutes} />}
          <div className="glass-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TrendingUp size={14} className="text-[var(--accent)]" />
                <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">Contribuições</span>
              </div>
              <PeriodFilter value={statsPeriod} onChange={setStatsPeriod} />
            </div>
            <MemberContributions groupId={group.id} period={statsPeriod} />
          </div>
        </div>
      )}

      {/* Settings tab */}
      {tab === "settings" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 lg:px-12 space-y-5">
          <div className="flex items-center gap-2">
            <Settings size={14} className="text-[var(--accent)]" />
            <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">Configurações do grupo</span>
          </div>

          {/* Icon / emoji */}
          <div className="glass-card flex flex-col items-center gap-4 p-5 sm:flex-row">
            {group.avatarUrl ? (
              <img src={group.avatarUrl} alt={group.name} className="h-16 w-16 rounded-2xl object-cover" />
            ) : (
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl text-4xl">{group.avatarEmoji}</span>
            )}
            <div className="flex-1 text-center sm:text-left">
              <p className="text-sm font-medium text-[var(--text)]">Ícone do grupo</p>
              <p className="text-xs text-[var(--text-faint)]">Envie uma imagem (até 7 MB)</p>
            </div>
            {isOwner && (
              <>
                <input ref={iconRef} type="file" accept="image/*" className="hidden" onChange={handleIconUpload} />
                <button onClick={() => iconRef.current?.click()} disabled={savingIcon}
                  className="btn-primary flex items-center gap-2 px-4 py-2 text-xs disabled:opacity-30">
                  {savingIcon ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
                  {savingIcon ? "Enviando..." : "Alterar ícone"}
                </button>
              </>
            )}
          </div>

          {isOwner && (
            <>
              {/* Name / description / privacy */}
              <div className="glass-card space-y-4 p-5">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Nome do grupo</label>
                  <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)}
                    className="glass-card w-full px-4 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/40" />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Descrição</label>
                  <textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} rows={3}
                    placeholder="Descreva o objetivo do grupo..."
                    className="glass-card w-full resize-none px-4 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/40" />
                </div>
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[var(--text)]">Grupo público</p>
                    <p className="text-xs text-[var(--text-faint)]">Aparece no ranking global para todos</p>
                  </div>
                  <button role="switch" aria-checked={editPublic} onClick={() => setEditPublic((v) => !v)}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition ${editPublic ? "bg-[var(--accent)]" : "bg-[var(--bg-surface-hover)]"}`}>
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${editPublic ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                </label>
                <button onClick={saveSettings} disabled={savingSettings}
                  className="btn-primary flex items-center gap-2 px-5 py-2.5 text-sm disabled:opacity-30">
                  {savingSettings ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  Salvar alterações
                </button>
              </div>
            </>
          )}

          {/* Invite */}
          {me && !me.isBanned && (
            <div className="glass-card space-y-3 p-5">
              <p className="text-sm font-medium text-[var(--text)]">Convidar amigos</p>
              {friends.length === 0 ? (
                <p className="text-xs text-[var(--text-faint)]">Nenhum amigo disponível para convidar.</p>
              ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {friends.filter((f) => !group.members.some((m) => m.id === f.id)).map((f) => {
                    const selected = inviteIds.includes(f.id);
                    return (
                      <button key={f.id}
                        onClick={() => setInviteIds((prev) => selected ? prev.filter((x) => x !== f.id) : [...prev, f.id])}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${selected ? "bg-[var(--accent-bg)] border border-[var(--accent)]/30" : "glass-card hover:brightness-110"}`}>
                        <UserAvatar user={f} size={32} />
                        <p className="truncate text-sm text-[var(--text)]">{f.displayName}</p>
                        <div className={`ml-auto flex h-5 w-5 items-center justify-center rounded-md border transition ${selected ? "border-[var(--accent)] bg-[var(--accent)] text-black" : "border-[var(--border-subtle)]"}`}>
                          {selected && <Check size={11} />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              <button onClick={inviteFriends} disabled={inviting || inviteIds.length === 0}
                className="btn-primary flex items-center gap-2 px-5 py-2.5 text-sm disabled:opacity-30">
                {inviting ? <Loader2 size={14} className="animate-spin" /> : <Users size={14} />}
                Convidar {inviteIds.length > 0 ? `(${inviteIds.length})` : ""}
              </button>
            </div>
          )}

          {/* Danger zone */}
          <div className="glass-card space-y-3 border-[var(--red)]/20 p-5">
            <p className="text-sm font-semibold text-[var(--red)]">Zona de perigo</p>
            {!isOwner && (
              <button onClick={() => setConfirmAction("leave")}
                className="flex w-full items-center justify-between rounded-xl border border-[var(--red)]/30 px-4 py-3 text-sm text-[var(--red)] transition hover:bg-[var(--red-bg)]">
                Sair do grupo
                <UserMinus size={16} />
              </button>
            )}
            {isOwner && (
              <>
                <p className="text-xs text-[var(--text-faint)]">
                  O dono não pode sair do grupo nem transferir a propriedade para outro membro.
                </p>
                <button onClick={() => setConfirmAction("delete")}
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--red)]/30 px-4 py-3 text-sm text-[var(--red)] transition hover:bg-[var(--red-bg)]">
                  Excluir grupo
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </div>

          {/* Confirm dialog */}
          <AnimatePresence>
            {confirmAction && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
                <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}
                  className="glass-card w-full max-w-sm space-y-4 p-6">
                  <p className="text-base font-semibold text-[var(--text)]">
                    {confirmAction === "delete" ? "Excluir grupo?" : "Sair do grupo?"}
                  </p>
                  <p className="text-sm text-[var(--text-muted)]">
                    {confirmAction === "delete"
                      ? "Todos os membros, mensagens e contribuições serão apagados. Esta ação não pode ser desfeita."
                      : "Você deixará de ver as mensagens e participação neste grupo."}
                  </p>
                  <div className="flex items-center justify-end gap-3">
                    <button onClick={() => setConfirmAction(null)}
                      className="rounded-xl px-4 py-2 text-sm text-[var(--text-muted)] transition hover:text-[var(--text)]">
                      Cancelar
                    </button>
                    <button onClick={doConfirmAction} disabled={savingSettings}
                      className="flex items-center gap-2 rounded-xl bg-[var(--red)] px-4 py-2 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-30">
                      {savingSettings ? <Loader2 size={14} className="animate-spin" /> : null}
                      {confirmAction === "delete" ? "Excluir" : "Sair"}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {memberMenu && (
        <MemberActionMenu
          anchor={memberMenu}
          actions={actionsFor(memberMenu.member)}
          busy={busyMemberId !== null}
          onAction={runMemberAction}
          onClose={() => setMemberMenu(null)}
        />
      )}
    </motion.div>
  );
}

export { GruposPage as GroupsFullPage };
