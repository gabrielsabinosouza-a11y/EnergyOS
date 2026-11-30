"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { updateProfile } from "firebase/auth";
import { useAuthRedirect } from "@/lib/auth-context";
import { auth } from "@/lib/firebase";
import { streakIconSource } from "@/lib/energy-assets";
import { AppShell } from "@/components/app-shell";
import { Header } from "@/components/navigation";
import { Modal } from "@/components/modal";
import { api } from "@/lib/api-client";
import type { DashboardSnapshot } from "@/lib/api-client";
import type { AchievementProgress, User, UserXP } from "@/types";
import { AvatarWithFrame } from "@/components/avatar";
import { ProfileBanner } from "@/components/profile-banner";
import { CoinIcon } from "@/components/coin-icon";
import { XpIcon } from "@/components/xp-icon";
import Image from "next/image";
import {
  BedDouble,
  Star,
  Lock,
  X,
  Pencil,
  Check,
  Loader2,
  Trophy,
  Timer,
  Sparkles,
  Camera,
  Mail,
  CalendarDays,
} from "lucide-react";
import {
  CATEGORY_COLORS,
  AchievementIcon,
  AchievementTile,
  AchievementAddSlot,
  achievementThresholds,
  Top1GlobalBadge,
} from "@/lib/achievement-ui";
import { MonthlyRecapPremium } from "@/components/dashboard/monthly-recap-premium";
import { RankBadgeFromData, RankBadge } from "@/components/rank-badge";
import type { RankTier } from "@/lib/ranks";
// Keep the old import for fallback if needed
import { MonthlyRecap } from "@/components/dashboard/monthly-recap";
import type { MonthlyRecap as MonthlyRecapType } from "@/types";
import { formatStat } from "@/lib/format";
import { todayIso } from "@/lib/db/dates";

// Lê a imagem escolhida e a comprime para uma thumbnail compacta (data URL),
// evitando depender de serviços externos de upload.
async function fileToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const MAX = 400;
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

/* ------------------------------------------------------------------ */
/*  Animation variants                                                */
/* ------------------------------------------------------------------ */

const stagger = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.05 } },
};
const fadeUp = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" as const } },
};

const FEATURED_SIZE = 92;
const GRID_SIZE = 104;
const MAX_FEATURED_ACHIEVEMENTS = 6;
/**
 * Converts database rank values into valid RankTier values.
 * Valid tiers are strictly 1, 2, 3 and 4.
 */
function toRankTier(value: number | null | undefined): RankTier | null {
  if (value === 1 || value === 2 || value === 3 || value === 4) {
    return value;
  }

  return null;
}

/* ------------------------------------------------------------------ */
/*  Achievement detail modal                                          */
/* ------------------------------------------------------------------ */

function AchievementModal({
  achievement,
  onClose,
  isOwn,
  onToggleFeatured,
}: {
  achievement: AchievementProgress;
  onClose: () => void;
  isOwn: boolean;
  onToggleFeatured?: () => void;
}) {
  const colors = CATEGORY_COLORS[achievement.category] ?? { primary: "#71d4ff", bg: "rgba(113,212,255,0.12)", glow: "rgba(113,212,255,0.4)" };
  const isEarned = achievement.unlockedTier > 0;
  const thresholds = achievementThresholds(achievement);
  // Active tier is the first not-yet-completed one (where live progress shows);
  // when the achievement is maxed out, fall back to the last tier.
  const activeIdx = Math.min(achievement.unlockedTier, thresholds.length - 1);

  return (
    <Modal onClose={onClose}>
      <div
        className="relative max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-primary)] p-6 shadow-2xl shadow-black/50"
        style={{ border: `1px solid ${colors.primary}22` }}
      >
        <button
          onClick={onClose}
          className="absolute right-3 top-3 rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--accent-bg)] hover:text-[var(--accent)]"
        >
          <X size={16} />
        </button>

        <div className="mb-4 flex flex-col items-center text-center">
          {/* Icon displayed without circular background */}
          <div
            className="relative mb-3 flex items-center justify-center overflow-hidden"
            style={{
              width: 100,
              height: 100,
            }}
          >
            {isEarned ? (
              <AchievementIcon id={achievement.id} tier={achievement.unlockedTier} size={100} color={colors.primary} fill />
            ) : (
              <Lock size={40} className="text-[var(--text-faint)]" />
            )}
          </div>

          <h3 className="font-display text-lg text-[var(--text)]">{achievement.title}</h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">{achievement.description}</p>
          {achievement.id === "top_1_global" && isEarned && (
            <p className="mt-2 text-xs font-semibold text-amber-300">
              #1 global {achievement.currentValue} vez(es)
              {achievement.lastTop1GlobalWeek && (
                <> · última semana: {new Date(`${achievement.lastTop1GlobalWeek}T12:00:00`).toLocaleDateString("pt-BR")}</>
              )}
            </p>
          )}
        </div>

        <div className="mb-4">
          <div className="mb-2 text-xs uppercase tracking-widest text-[var(--text-faint)]">Progresso</div>
          {thresholds.map((threshold, i) => {
            const unlocked = i < achievement.unlockedTier;
            const isLive = i === achievement.unlockedTier;
            const isCurrent = i === activeIdx;
            return (
              <div
                key={i}
                className={`mb-1.5 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs ${
                  isCurrent ? "bg-white/[0.06]" : ""
                }`}
              >
                {unlocked ? (
                  <Check size={13} style={{ color: colors.primary }} />
                ) : (
                  <span className="h-[13px] w-[13px] rounded-full border border-white/15" />
                )}
                <span className={unlocked ? "text-[var(--text)]" : "text-[var(--text-faint)]"}>
                  {threshold}
                </span>
                {unlocked && (
                  <span className="ml-auto text-[10px]" style={{ color: colors.primary }}>
                    {threshold}/{threshold}
                  </span>
                )}
                {isLive && (
                  <span className="ml-auto text-[10px] text-[var(--text-faint)]">
                    {achievement.currentValue}/{threshold}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {isEarned && achievement.unlockedAt && (
          <p className="mb-3 text-center text-xs text-[var(--text-faint)]">
            Desbloqueado em{" "}
            {new Date(achievement.unlockedAt).toLocaleDateString("pt-BR", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </p>
        )}

        {isOwn && isEarned && onToggleFeatured && (
          <button
            onClick={onToggleFeatured}
            className="w-full rounded-xl py-2.5 text-xs font-semibold transition"
            style={{
              background: achievement.isFeatured ? "rgba(248,113,113,0.12)" : colors.bg,
              color: achievement.isFeatured ? "var(--red)" : colors.primary,
            }}
          >
            {achievement.isFeatured ? "Remover dos destaques" : "Adicionar aos destaques"}
          </button>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                              */
/* ------------------------------------------------------------------ */

// Nomes dos meses em pt-BR (reutiliza a mesma convenção do restante do app).
const MONTH_NAMES_PT = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"
];

function labelMes(anoMes: string): string {
  const [ano, mes] = anoMes.split("-").map(Number);
  return `${MONTH_NAMES_PT[mes - 1]} de ${ano}`;
}

export default function PerfilPage() {
  const { user, loading } = useAuthRedirect({ ifGuest: "/" });
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [equippedDecorationId, setEquippedDecorationId] = useState<string | undefined>();
  const [bannerImageUrl, setBannerImageUrl] = useState<string | null>(null);
  const [hasCustomBanner, setHasCustomBanner] = useState(false);
  const [bannerSaving, setBannerSaving] = useState(false);
  const [bannerError, setBannerError] = useState("");
  const [dashboard, setDashboard] = useState<DashboardSnapshot | null>(null);
  const [dbUser, setDbUser] = useState<User | null>(null);
  const [settingsCoins, setSettingsCoins] = useState<number | null>(null);
  const [profileStreak, setProfileStreak] = useState<{ current: number; longest: number } | null>(null);
  const [lifetimeFocusMinutes, setLifetimeFocusMinutes] = useState(0);
  const [focusXp, setFocusXp] = useState<UserXP | null>(null);
  const [achievements, setAchievements] = useState<AchievementProgress[]>([]);
  const [featuredAchievementIds, setFeaturedAchievementIds] = useState<string[]>([]);
  const [savedFeaturedAchievementIds, setSavedFeaturedAchievementIds] = useState<string[]>([]);
  const [featuredSaving, setFeaturedSaving] = useState(false);
  const [featuredError, setFeaturedError] = useState("");
  const [selectedAchievement, setSelectedAchievement] = useState<AchievementProgress | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [recaps, setRecaps] = useState<MonthlyRecapType[]>([]);
  const [generatingRecap, setGeneratingRecap] = useState(false);
  const [recapError, setRecapError] = useState("");
  const [recapSuccess, setRecapSuccess] = useState("");
  const [envStatus, setEnvStatus] = useState<{ groups: { label: string; vars: { key: string; set: boolean; value: string | null }[] }[]; allSet: boolean } | null>(null);
  const [showEnv, setShowEnv] = useState(false);
  const [rankDataReady, setRankDataReady] = useState(false);
  const [focusResult, setFocusResult] = useState<{ xp: UserXP; lifetimeFocusMinutes: number } | null>(null);
  const [seenRankTier, setSeenRankTier] = useState<RankTier | null>(null);

  const handleMarkSeen = useCallback(
    async (tier: RankTier) => {
      try {
        await api.updateSeenRankTier(tier);
        setSeenRankTier(tier);
      } catch (e) {
        console.error("[perfil] falha ao marcar rank como visto:", e);
      }
    },
    [setSeenRankTier],
  );

  const fileRef = useRef<HTMLInputElement>(null);
  const bannerFileRef = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();


  const xp = focusXp;
  const unlockedCount = achievements.filter((a) => a.unlockedTier > 0).length;
  const totalCount = achievements.length;

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([
      api.getDashboard().catch((e) => { console.error("[perfil] falha ao carregar dashboard:", e); return null; }),
      api.getAchievements().catch((e) => { console.error("[perfil] falha ao carregar conquistas:", e); return null; }),
      api.getRecaps().catch((e) => { console.error("[perfil] falha ao carregar recaps:", e); return null; }),
      api.getProfile().catch((e) => { console.error("[perfil] falha ao carregar perfil:", e); return null; }),
      api.getFocusData().catch((e) => { console.error("[perfil] falha ao carregar foco:", e); return null; }),
      api.getSettings().catch((e) => { console.error("[perfil] falha ao carregar configurações:", e); return null; }),
    ]).then(([dash, ach, recapResult, profileResult, focusResult, settingsResult]) => {
      if (!active) return;
      if (dash) setDashboard(dash);
      if (ach) setAchievements(ach.achievements);
      if (ach) {
        const persistedIds = profileResult?.user?.featuredAchievementIds;
        const initialIds = persistedIds?.length
          ? persistedIds
          : ach.achievements
              .filter((achievement) => achievement.isFeatured && achievement.unlockedTier > 0)
              .sort((a, b) => (a.featuredOrder ?? 0) - (b.featuredOrder ?? 0))
              .map((achievement) => achievement.id);
        setFeaturedAchievementIds(initialIds.slice(0, MAX_FEATURED_ACHIEVEMENTS));
        setSavedFeaturedAchievementIds(initialIds.slice(0, MAX_FEATURED_ACHIEVEMENTS));
      }
      if (recapResult?.recaps) setRecaps(recapResult.recaps);
      if (profileResult?.user?.photoUrl) setPhotoUrl(profileResult.user.photoUrl);
      
      if (focusResult) {
  setLifetimeFocusMinutes(focusResult.lifetimeFocusMinutes);
  setFocusXp(focusResult.xp ?? null);
}
      
      if (profileResult?.user?.equippedDecorationId) setEquippedDecorationId(profileResult.user.equippedDecorationId);
      if (focusResult) { setLifetimeFocusMinutes(focusResult.lifetimeFocusMinutes); setFocusResult({ xp: focusResult.xp, lifetimeFocusMinutes: focusResult.lifetimeFocusMinutes }); }
      if (profileResult?.user?.bannerImageUrl) setBannerImageUrl(profileResult.user.bannerImageUrl);
      if (profileResult?.user?.hasCustomBanner) setHasCustomBanner(profileResult.user.hasCustomBanner);
      if (settingsResult) setSettingsCoins(settingsResult.coins);
      setRankDataReady(true);

      // Fetch env-status only for admin users (role-based check, not hardcoded email)
      const dbUser = profileResult?.user;
      if (dbUser?.role === "admin") {
        api
          .getEnvStatus()
          .then((env) => { if (active) setEnvStatus(env); })
          .catch((e) => { console.error("[perfil] falha ao carregar env-status:", e); });
      } else {
        setEnvStatus(null);
      }
    });
    return () => { active = false; };
  }, [user?.uid]);

  if (loading || !user) {
    return (
      <AppShell>
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
        </div>
      </AppShell>
    );
  }

  const displayName = user.displayName ?? "Usuário";
  const currentRecapMonth = `${todayIso().slice(0, 7)}-01`;
  const avatarSrc = photoUrl ?? user.photoURL ?? undefined;
  const createdRaw = (dbUser?.createdAt || user.metadata.creationTime) || undefined;
  const createdAt = createdRaw
    ? new Date(createdRaw).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })
    : "—";
  const username = dbUser?.username ?? (user as { username?: string }).username;
  const email = dbUser?.email ?? user.email;
  const coinBalance = settingsCoins ?? dashboard?.user?.coinBalance;

  const streak = profileStreak?.current
    ?? dashboard?.streak?.currentStreak
    ?? dashboard?.user?.currentStreak
    ?? 0;
  const longestStreak = Math.max(
    profileStreak?.longest ?? 0,
    dashboard?.streak?.longestStreak ?? 0,
    dashboard?.user?.longestStreak ?? 0,
    streak,
  );
  // Lifetime focus is sourced from completed focus sessions, not XP.
  const lifetimeFocusH = Math.floor(lifetimeFocusMinutes / 60);

  const featured = featuredAchievementIds
    .map((id) => achievements.find((achievement) => achievement.id === id))
    .filter((achievement): achievement is AchievementProgress => Boolean(achievement?.unlockedTier));
  const featuredIds = new Set(featuredAchievementIds);
  const unlocked = achievements.filter((a) => a.unlockedTier > 0);
  const locked = achievements.filter((a) => a.unlockedTier === 0);
  const top1GlobalCount = achievements.find((a) => a.id === "top_1_global")?.currentValue ?? 0;
  const sorted = [...unlocked, ...locked];

  function startEdit() {
    setName(displayName);
    setEditingName(true);
  }

  async function saveName() {
    if (!name.trim() || name.trim() === displayName) { setEditingName(false); return; }
    if (!auth?.currentUser) return;
    setSaving(true);
    try {
      await updateProfile(auth.currentUser, { displayName: name.trim() });
      await api.updateDisplayName(name.trim());
      setSaved(true);
      setEditingName(false);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      setPhotoError("Não foi possível atualizar o nome.");
    } finally {
      setSaving(false);
    }
  }

  async function uploadPhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 7 * 1024 * 1024) {
      setPhotoError("Escolha uma imagem de até 7 MB.");
      return;
    }
    setPhotoSaving(true);
    setPhotoError("");
    try {
      const photoUrl = await fileToDataUrl(file);
      if (auth?.currentUser) {
        try { await updateProfile(auth.currentUser, { photoURL: photoUrl }); } catch { /* best-effort */ }
      }
      await api.updatePhotoUrl(photoUrl);
      setPhotoUrl(photoUrl);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      setPhotoError("Não foi possível enviar a foto.");
    } finally {
      setPhotoSaving(false);
      event.target.value = "";
    }
  }

  async function uploadBanner(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      setBannerError("Escolha uma imagem de até 5 MB.");
      return;
    }
    setBannerSaving(true);
    setBannerError("");
    try {
      const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
      const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
      if (!cloudName || !uploadPreset) {
        throw new Error("Cloudinary is not configured");
      }
      const formData = new FormData();
      formData.append("file", file);
      formData.append("upload_preset", uploadPreset);
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        { method: "POST", body: formData },
      );
      if (!res.ok) throw new Error("Upload failed");
      const data = await res.json();
      await api.updateBannerImage(data.secure_url);
      setBannerImageUrl(data.secure_url);
      setHasCustomBanner(true);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      setBannerError("Não foi possível enviar o banner.");
    } finally {
      setBannerSaving(false);
      event.target.value = "";
    }
  }

  async function handleToggleFeatured(achievementId: string) {
    setFeaturedError("");
    setFeaturedAchievementIds((current) => {
      if (current.includes(achievementId)) return current.filter((id) => id !== achievementId);
      if (current.length >= MAX_FEATURED_ACHIEVEMENTS) {
        setFeaturedError("Você pode destacar no máximo 6 conquistas.");
        return current;
      }
      return [...current, achievementId];
    });
    setSelectedAchievement((current) =>
      current?.id === achievementId ? { ...current, isFeatured: !current.isFeatured } : current,
    );
  }

  async function saveFeaturedAchievements() {
    setFeaturedSaving(true);
    setFeaturedError("");
    try {
      const result = await api.updateFeaturedAchievements(featuredAchievementIds);
      const savedIds = result.user.featuredAchievementIds ?? featuredAchievementIds;
      setFeaturedAchievementIds(savedIds);
      setSavedFeaturedAchievementIds(savedIds);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch (error) {
      setFeaturedError(error instanceof Error ? error.message : "Não foi possível salvar os destaques.");
    } finally {
      setFeaturedSaving(false);
    }
  }

  async function handleGenerateRecap() {
    // Mês CORRENTE em America/Sao_Paulo (nunca o mês anterior, nunca UTC).
    // O servidor decide qual mês gerar - não enviamos parâmetro de mês.
    setGeneratingRecap(true);
    setRecapError("");
    setRecapSuccess("");
    try {
      const result = await api.generateRecap();
      if (result?.recap) {
        setRecaps((prev) => {
          const exists = prev.some((r) => r.recapMonth === result.recap.recapMonth);
          if (exists) return prev.map((r) => r.recapMonth === result.recap.recapMonth ? result.recap : r);
          return [result.recap, ...prev];
        });
        setRecapSuccess(`Recap de ${labelMes(result.recap.recapMonth)} atualizado com sucesso.`);
        setTimeout(() => setRecapSuccess(""), 4000);
      }
    } catch (e) {
      // Repassa o motivo real do servidor (ex.: mês futuro, conta muito nova, erro do banco).
      setRecapError(e instanceof Error ? e.message : "Erro ao gerar recap.");
    } finally {
      setGeneratingRecap(false);
    }
  }

  function handlePickerSelect(id: string) {
    if (!featuredIds.has(id)) {
      handleToggleFeatured(id);
    }
    setShowPicker(false);
  }

  const metrics = [
    { icon: "bed", color: "#71d4ff", label: "Sono", kind: "sleep" as const, unit: "h" },
  ];

  const heroStats = [
    {
      label: "Streak atual",
      color: "var(--orange)",
      value: `${streak} dias`,
      icon: <Image src={streakIconSource(streak)} alt="streak" width={16} height={16} style={{ objectFit: "contain" }} unoptimized />,
      glow: "0 0 22px -8px rgba(255,184,107,0.16)",
    },
    {
      label: "Maior sequência",
      color: "var(--orange)",
      value: `${longestStreak} dias`,
      icon: <Image src={streakIconSource(longestStreak)} alt="streak" width={16} height={16} style={{ objectFit: "contain" }} unoptimized />,
      glow: "0 0 22px -8px rgba(255,184,107,0.12)",
    },
    {
      label: "Conquistas",
      color: "var(--accent)",
      value: `${unlocked.length}/${achievements.length}`,
      icon: <Trophy size={16} />,
      glow: "0 0 22px -8px rgba(113,212,255,0.16)",
    },
    {
      label: "Foco na vida",
      color: "var(--purple)",
      value: `${lifetimeFocusH}h`,
      icon: <Timer size={16} />,
      glow: "0 0 22px -8px rgba(182,156,255,0.16)",
    },
  ];

  return (
    <AppShell>
      <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-3xl">
          <Header eyebrow="CONTA" title="Meu perfil" />

          {/* ─── Env / config status (diagnostic) ─────────────── */}
          {envStatus && (
            <button
              onClick={() => setShowEnv((v) => !v)}
              className="mb-6 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-3 text-left text-sm transition-colors hover:border-[var(--accent-border)]"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text)]">Status do ambiente</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    envStatus.allSet
                      ? "bg-green-500/15 text-green-400"
                      : "bg-amber-500/15 text-amber-400"
                  }`}
                >
                  {envStatus.allSet ? "Todas configuradas" : "Faltam variáveis"}
                </span>
              </div>
              {showEnv && (
                <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
                  {envStatus.groups.map((group) => (
                    <div key={group.label}>
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                        {group.label}
                      </p>
                      <ul className="space-y-0.5">
                        {group.vars.map((v) => (
                          <li key={v.key} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-mono text-[var(--text-muted)]">{v.key}</span>
                            <span className={v.set ? "text-green-400" : "text-red-400"}>
                              {v.set ? `✓ ${v.value ?? ""}` : "não definida"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <p className="text-[10px] text-[var(--text-faint)]">Valores mascarados por segurança.</p>
                </div>
              )}
            </button>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={uploadPhoto}
            className="sr-only"
            disabled={photoSaving}
          />

          <input
            ref={bannerFileRef}
            type="file"
            accept="image/*"
            onChange={uploadBanner}
            className="sr-only"
            disabled={bannerSaving}
          />

          {/* ─── Hero header ───────────────────────────────────── */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className={`glass-card relative mb-6 overflow-hidden`}
          >
            {/* subtle ambient tint matching equipped frame rarity */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background: "radial-gradient(ellipse at 30% -10%, rgba(182,156,255,0.10), transparent 55%), radial-gradient(ellipse at 100% 0%, rgba(255,184,107,0.08), transparent 50%)",
              }}
            />

            {hasCustomBanner && (
              <ProfileBanner imageUrl={bannerImageUrl} alt="Banner do perfil">
                <button
                  type="button"
                  onClick={() => bannerFileRef.current?.click()}
                  disabled={bannerSaving}
                  className="pointer-events-auto absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-lg bg-black/55 px-2.5 py-1.5 text-[11px] font-medium text-white backdrop-blur transition hover:bg-black/75 disabled:opacity-60"
                >
                  {bannerSaving ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />}
                  {bannerSaving ? "Enviando..." : bannerImageUrl ? "Trocar banner" : "Enviar banner"}
                </button>
                {bannerError && (
                  <p className="pointer-events-auto absolute left-3 top-3 z-20 max-w-[70%] truncate rounded-lg bg-black/55 px-2.5 py-1.5 text-[11px] text-[var(--red)] backdrop-blur">
                    {bannerError}
                  </p>
                )}
              </ProfileBanner>
            )}

            <div className={`relative z-[1] p-6 sm:p-8 ${hasCustomBanner ? "pt-0" : ""}`}>
              <div className={`flex flex-col items-center gap-5 text-center ${hasCustomBanner ? "-mt-10" : ""} sm:flex-row sm:text-left`}>
                <div className="relative z-10 shrink-0">
                  <AvatarWithFrame
                    photoUrl={avatarSrc}
                    name={displayName}
                    size={92}
                    equippedDecorationId={equippedDecorationId}
                  />
                  {/* camera overlay */}
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={photoSaving}
                    aria-label="Trocar foto"
                    className="group absolute inset-0 z-20 flex items-center justify-center rounded-full bg-black/50 opacity-0 transition-opacity hover:opacity-100 disabled:opacity-0"
                  >
                    {photoSaving
                      ? <Loader2 size={22} className="animate-spin text-white" />
                      : <Camera size={22} className="text-white" />}
                  </button>
                  <span className="pointer-events-none absolute -bottom-1 -right-1 z-30 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--bg)] bg-[var(--accent-bg)] text-[var(--accent)]">
                    {photoSaving ? <Loader2 size={11} className="animate-spin" /> : <Pencil size={11} />}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  {editingName ? (
                    <div className="flex items-center justify-center gap-2 sm:justify-start">
                      <input
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveName();
                          if (e.key === "Escape") setEditingName(false);
                        }}
                        className="auth-input !py-1.5 !text-base flex-1"
                      />
                      <button onClick={saveName} disabled={saving} className="icon-button small">
                        {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                      </button>
                      <button onClick={() => setEditingName(false)} className="icon-button small">
                        <X size={13} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2 sm:justify-start">
                      <h2 className="font-display text-2xl tracking-[-0.03em]">{displayName}</h2>
                      {top1GlobalCount > 0 && <Top1GlobalBadge count={top1GlobalCount} compact />}
                      {dashboard?.user?.role === 'admin' && (
                        <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[var(--accent)] text-[var(--bg-primary)] rounded-full">
                          Admin
                        </span>
                      )}
                      <button onClick={startEdit} className="icon-button small !h-7 !w-7">
                        <Pencil size={12} />
                      </button>
                    </div>
                  )}
                  {username && (
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">@{username}</p>
                  )}
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">Membro desde {createdAt}</p>
                  {saved && <p className="mt-1 text-xs text-[var(--accent)]">Salvo!</p>}
                  {photoError && <p className="mt-1 text-xs text-[var(--red)]">{photoError}</p>}
                </div>

                {/* ─── Rank badge (right side on desktop, below name on mobile) ─── */}
                <div className="shrink-0 sm:ml-auto mt-4 sm:mt-0">
                  <RankBadgeFromData
                    xp={xp}
                    unlockedAchievements={unlockedCount}
                    totalAchievements={totalCount}
                    size="lg"
                    maxRankTier={(dbUser?.maxRankTier as RankTier | undefined) ?? undefined}
                    seenRankTier={seenRankTier ?? undefined}
                    onRankUp={(from, to, rank) => {
                      console.log(`[perfil] rank-up: tier ${from} → tier ${to} (${rank.name})`);
                    }}
                    markSeen={handleMarkSeen}
                  />
                </div>
              </div>

              {/* ─── Stats strip ──────────────────────────────── */}
              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {heroStats.map((s) => (
                  <motion.div
                    key={s.label}
                    whileHover={reduced ? undefined : { y: -2 }}
                    transition={{ duration: 0.15 }}
                    className="metric-card"
                    style={{ boxShadow: s.glow }}
                  >
                    <div className="metric-caption mb-1" style={{ color: s.color }}>{s.label}</div>
                    <div className="flex items-center gap-1.5" style={{ color: s.color }}>
                      {s.icon}
                      <span className="font-display text-base">{s.value}</span>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>

          {/* ─── Featured Achievements (Destaques) ─────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="glass-card relative mb-6 overflow-hidden p-6 sm:p-8"
          >
            <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 90% 0%, rgba(255,215,107,0.06), transparent 55%)" }} />
            <div className="relative mb-5 flex items-center gap-2">
              <Star size={16} className="text-[var(--orange)]" />
              <span className="text-xs uppercase tracking-[0.15em] text-[var(--orange)]">Destaques</span>
              {JSON.stringify(featuredAchievementIds) !== JSON.stringify(savedFeaturedAchievementIds) && (
                <button
                  type="button"
                  onClick={() => void saveFeaturedAchievements()}
                  disabled={featuredSaving}
                  className="ml-auto rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11px] font-semibold text-black disabled:opacity-50"
                >
                  {featuredSaving ? "Salvando..." : "Salvar"}
                </button>
              )}
            </div>
            {featuredError && <p className="relative mb-3 text-xs text-[var(--red)]">{featuredError}</p>}

            <div className="relative flex flex-wrap justify-center gap-4">
              {Array.from({ length: MAX_FEATURED_ACHIEVEMENTS }, (_, slot) => {
                const ach = featured[slot];
                if (!ach) {
                  return (
                    <div key={slot} className="flex shrink-0 flex-col items-center gap-2" style={{ width: FEATURED_SIZE }}>
                      <AchievementAddSlot
                        size={FEATURED_SIZE}
                        onClick={() => setShowPicker(true)}
                        reduced={!!reduced}
                      />
                    </div>
                  );
                }
                return (
                  <div key={slot} className="flex shrink-0 flex-col items-center gap-2" style={{ width: FEATURED_SIZE }}>
                    <AchievementTile
                      achievement={ach}
                      size={FEATURED_SIZE}
                      onClick={() => setSelectedAchievement(ach)}
                      showRemove
                      onRemove={(e) => {
                        e.stopPropagation();
                        handleToggleFeatured(ach.id);
                      }}
                      reduced={!!reduced}
                      feature
                      showProgress={false}
                    />
                    <span className="max-w-full truncate text-center text-[10px] text-[var(--text-muted)]">
                      {ach.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </motion.section>

          {/* ─── Full Achievements Grid ─────────────────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="glass-card relative mb-6 overflow-hidden p-6 sm:p-8"
          >
            <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 10% 100%, rgba(113,212,255,0.05), transparent 55%)" }} />
            <div className="relative mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy size={16} className="text-[var(--accent)]" />
                <span className="text-xs uppercase tracking-[0.15em] text-[var(--accent)]">Conquistas</span>
              </div>
              <span className="text-xs text-[var(--text-faint)]">
                {unlocked.length} de {achievements.length} desbloqueadas
              </span>
            </div>

            {achievements.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                Nenhuma conquista disponível ainda.
              </p>
            ) : (
              <motion.div
                variants={reduced ? {} : stagger}
                initial="hidden"
                animate="visible"
                className="relative grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4"
              >
                {sorted.map((ach) => (
                  <motion.div key={ach.id} variants={reduced ? {} : fadeUp} className="flex flex-col items-center justify-between gap-2">
                    <AchievementTile
                      achievement={ach}
                      size={GRID_SIZE}
                      onClick={() => setSelectedAchievement(ach)}
                      reduced={!!reduced}
                      feature={featuredIds.has(ach.id)}
                    />
                    <span className="line-clamp-2 text-center text-[10px] leading-tight text-[var(--text-secondary)]">
                      {ach.title}
                    </span>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </motion.section>

          {/* ─── Monthly Recaps ─────────────────────────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
            className="glass-card relative mb-6 overflow-hidden p-6 sm:p-8"
          >
            <div className="relative mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-[var(--purple)]" />
                <span className="text-xs uppercase tracking-[0.15em] text-[var(--purple)]">Recap mensal</span>
              </div>
              <button
                onClick={handleGenerateRecap}
                disabled={generatingRecap}
                className="primary-button !text-xs !py-1.5 !px-3"
              >
                {generatingRecap ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                {generatingRecap ? "Gerando…" : "Gerar recap"}
              </button>
            </div>
            {recapError && (
              <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-400">
                {recapError}
              </div>
            )}
            {recapSuccess && (
              <div className="mb-4 rounded-lg border border-green-500/30 bg-green-500/5 p-3 text-xs text-green-400">
                {recapSuccess}
              </div>
            )}
            {recaps.length === 0 ? (
              <p className="relative py-6 text-center text-sm text-[var(--text-muted)]">
                Nenhum recap disponível. Gere o recap do mês atual!
              </p>
            ) : (
              <div className="relative space-y-3">
                {recaps.map((recap) => (
                  <MonthlyRecapPremium
                    key={recap.id}
                    recap={{
                      id: recap.id,
                      recapMonth: recap.recapMonth,
                      totalFocusMinutes: recap.totalFocusMinutes,
                      longestStreak: recap.longestStreak,
                      leagueTier: recap.leagueTier,
                      leaguePromoted: recap.leaguePromoted,
                      productivityTag: recap.productivityTag,
                      gardenCount: recap.gardenCount,
                      totalXp: recap.totalXp,
                      coinsGained: recap.coinsGained,
                      coinsSpent: recap.coinsSpent,
                      missionsCompleted: recap.missionsCompleted,
                      goalsCompleted: recap.goalsCompleted,
                      achievementsUnlocked: recap.achievementsUnlocked,
                      topFocusCategory: recap.topFocusCategory,
                      hasBeenShared: recap.hasBeenShared,
                      profileId: recap.profileId,
                      streakStartDate: recap.streakStartDate,
                      streakEndDate: recap.streakEndDate,
                      streakIsAlive: recap.streakIsAlive,
                      leagueAtStart: recap.leagueAtStart,
                      xpSources: recap.xpSources,
                      generatedAt: recap.generatedAt,
                      finalizedAt: recap.finalizedAt,
                    }}
                    status={recap.status}
                    isLive={recap.recapMonth === currentRecapMonth}
                    userName={displayName}
                    userPhotoUrl={user.photoURL ?? undefined}
                    onCoinsAwarded={(_amount, _newBalance) => {
                      // coin balance lives in dashboard page state
                    }}
                  />
                ))}
              </div>
            )}
          </motion.section>

          {/* ─── Private Section ────────────────────────────────── */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.3 }}
            className="glass-card p-6 sm:p-8"
          >
            <div className="mb-4 flex items-center gap-2">
              <span className="text-xs uppercase tracking-[0.15em] text-[var(--purple)]">Dados pessoais</span>
            </div>

            <div className="mb-6">
              <span className="eyebrow muted mb-4 block">MÉDIAS DA SEMANA</span>
              <div className="grid gap-3 sm:grid-cols-3">
                {metrics.map(({ icon, color, label, kind, unit }) => {
                  const metric = dashboard?.metrics.find((m) => m.kind === kind);
                  const hasData = metric && metric.value >= 0;
                  const displayValue = hasData ? formatStat(metric.value, unit) : "Sem dados";
                  return (
                    <div key={label} className="metric-card flex items-center gap-3">
                      <div className="metric-icon" style={{ color }}>
                        {icon === "bed" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src="/bed_icon.png" alt={label} width={28} height={28} style={{ objectFit: "contain" }} />
                        ) : (
                          <BedDouble size={15} />
                        )}
                      </div>
                      <div>
                        <div className="metric-caption">{label}</div>
                        <div className="font-display text-base text-[var(--text-secondary)]">
                          {displayValue}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="metric-card flex items-center gap-3">
                  <div className="metric-icon" style={{ color: "var(--purple)" }}><XpIcon size={28} /></div>
                  <div>
                    <div className="metric-caption">Foco</div>
                    <div className="font-display text-base text-[var(--text-secondary)]">
                      {dashboard?.weeklyFocusMinutes != null && dashboard.weeklyFocusMinutes > 0
                        ? `${dashboard.weeklyFocusMinutes} min`
                        : "Sem dados"}
                    </div>
                  </div>
                </div>
                <div className="metric-card flex items-center gap-3">
                  <div className="metric-icon" style={{ color: "var(--orange)" }}><CoinIcon size={28} /></div>
                  <div>
                    <div className="metric-caption">Moedas</div>
                    <div className="font-display text-base text-[var(--text-secondary)]">
                      {coinBalance != null ? `${coinBalance}` : "—"}
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-4 text-xs text-[var(--text-faint)]">
                Médias calculadas conforme você registrar check-ins diários e sessões de foco.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <motion.div
                whileHover={reduced ? undefined : { y: -2 }}
                transition={{ duration: 0.15 }}
                className="metric-card"
                style={{ boxShadow: "0 0 20px -8px rgba(182,156,255,0.12)" }}
              >
                <div className="metric-caption mb-1" style={{ color: "var(--purple)" }}>E-mail</div>
                <div className="truncate font-display text-sm text-[var(--text-secondary)]">
                  {email || "—"}
                </div>
              </motion.div>

              <motion.div
                whileHover={reduced ? undefined : { y: -2 }}
                transition={{ duration: 0.15 }}
                className="metric-card"
                style={{ boxShadow: "0 0 20px -8px rgba(113,212,255,0.12)" }}
              >
                <div className="metric-caption mb-1" style={{ color: "var(--accent)" }}>Membro desde</div>
                <div className="flex items-center gap-1.5 font-display text-sm text-[var(--text-secondary)]">
                  <CalendarDays size={13} />
                  <span>{createdAt}</span>
                </div>
              </motion.div>

              <motion.div
                whileHover={reduced ? undefined : { y: -2 }}
                transition={{ duration: 0.15 }}
                className="metric-card"
                style={{ boxShadow: "0 0 20px -8px rgba(113,212,255,0.12)" }}
              >
                <div className="metric-caption mb-1" style={{ color: "var(--accent)" }}>Nome de usuário</div>
                <div className="flex items-center gap-1.5 font-display text-sm text-[var(--text-secondary)]">
                  <Mail size={13} />
                  <span>{username ? `@${username}` : "—"}</span>
                </div>
              </motion.div>
            </div>
          </motion.section>
        </div>
      </main>

      {/* ─── Achievement Detail Modal ────────────────────────────── */}
      {selectedAchievement && (
        <AchievementModal
          key={selectedAchievement.id}
          achievement={selectedAchievement}
          onClose={() => setSelectedAchievement(null)}
          isOwn
          onToggleFeatured={() => handleToggleFeatured(selectedAchievement.id)}
        />
      )}

      {/* ─── Picker Modal ────────────────────────────────────────── */}
      {showPicker && (
        <Modal onClose={() => setShowPicker(false)}>
          <div className="glass-card w-full max-w-sm overflow-hidden p-6">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-display text-lg">Escolha uma conquista</h3>
                <button
                  onClick={() => setShowPicker(false)}
                  className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--accent-bg)] hover:text-[var(--accent)]"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
                {unlocked.map((ach) => {
                  const alreadyFeatured = featuredIds.has(ach.id);
                  const colors = CATEGORY_COLORS[ach.category] ?? { primary: "#71d4ff", bg: "rgba(113,212,255,0.12)" };
                  return (
                    <button
                      key={ach.id}
                      onClick={() => handlePickerSelect(ach.id)}
                      disabled={alreadyFeatured}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                        alreadyFeatured
                          ? "opacity-40"
                          : "hover:bg-white/[0.05]"
                      }`}
                    >
                      <div
                        className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full"
                        style={{
                          background: `radial-gradient(circle at 30% 30%, ${colors.primary}, ${colors.bg})`,
                        }}
                      >
                        <AchievementIcon id={ach.id} tier={ach.unlockedTier} size={40} color="#000" fill />
                      </div>
                      <span className="text-[var(--text)]">{ach.title}</span>
                      {alreadyFeatured && <span className="ml-auto text-[10px] text-[var(--text-faint)]">Já destacada</span>}
                    </button>
                  );
                })}
                {unlocked.length === 0 && (
                  <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                    Nenhuma conquista desbloqueada ainda.
                  </p>
                )}
              </div>
          </div>
        </Modal>
      )}
    </AppShell>
  );
}
