"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { updateProfile } from "firebase/auth";
import { useAuthRedirect } from "@/lib/auth-context";
import { auth } from "@/lib/firebase";
import { AppShell } from "@/components/app-shell";
import { Header } from "@/components/navigation";
import { Modal } from "@/components/modal";
import { api } from "@/lib/api-client";
import { usePremiumAd } from "@/components/premium-ad/premium-ad-provider";
import type { DashboardSnapshot } from "@/lib/api-client";
import type { AchievementProgress, User } from "@/types";
import { CoinIcon } from "@/components/coin-icon";
import { XpIcon } from "@/components/xp-icon";
import { Button } from "@/components/ui";
import { uploadToCloudinary } from "@/lib/media";
import {
  BedDouble,
  Lock,
  X,
  Check,
  Loader2,
  Sparkles,
  Mail,
  CalendarDays,
} from "lucide-react";
import {
  CATEGORY_COLORS,
  AchievementIcon,
  achievementThresholds,
} from "@/lib/achievement-ui";
import { AchievementsGrid, HighlightedAchievements, ProfileHeader, ProfileStats } from "@/components/profile/shared-profile";
import { PremiumCelebration } from "@/components/premium-celebration";
import { toggleFeaturedAchievement } from "@/lib/profile-highlights";
import { APP_TOAST_EVENT } from "@/lib/focus-conflict";
import { MonthlyRecapPremium } from "@/components/dashboard/monthly-recap-premium";
import type { MonthlyRecap as MonthlyRecapType } from "@/types";
import { formatStat } from "@/lib/format";
import { todayIso } from "@/lib/db/dates";
import { useLanguage } from "@/lib/language-context";
import { useProfile } from "@/lib/profile-context";

// Lê a imagem escolhida e a comprime para uma thumbnail compacta (data URL),
// evitando depender de serviços externos de upload.
async function fileToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const x = Math.floor((bitmap.width - side) / 2);
  const y = Math.floor((bitmap.height - side) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 400;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Canvas não suportado");
  }
  ctx.drawImage(bitmap, x, y, side, side, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

/* ------------------------------------------------------------------ */
/*  Animation variants                                                */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Achievement detail modal                                          */
/* ------------------------------------------------------------------ */

function AchievementModal({
  achievement,
  onClose,
  isOwn,
  onToggleFeatured,
  saving,
}: {
  achievement: AchievementProgress;
  onClose: () => void;
  isOwn: boolean;
  onToggleFeatured?: () => void | Promise<boolean>;
  saving?: boolean;
}) {
  const colors = CATEGORY_COLORS[achievement.category] ?? { primary: "#71d4ff", bg: "rgba(113,212,255,0.12)", glow: "rgba(113,212,255,0.4)" };
  const { t } = useLanguage();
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
          <div className="mb-2 text-xs uppercase tracking-widest text-[var(--text-faint)]">{t("profile.achievement.progress", "Progresso")}</div>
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
            {t("profile.achievement.unlockedAt", "Desbloqueado em")}{" "}
            {new Date(achievement.unlockedAt).toLocaleDateString("pt-BR", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </p>
        )}

        {isOwn && isEarned && onToggleFeatured && (
          <button
            onClick={() => void onToggleFeatured()}
            disabled={saving}
            className="w-full rounded-xl py-2.5 text-xs font-semibold transition disabled:opacity-50"
            style={{
              background: achievement.isFeatured ? "rgba(248,113,113,0.12)" : colors.bg,
              color: achievement.isFeatured ? "var(--red)" : colors.primary,
            }}
          >
            {achievement.isFeatured ? t("profile.achievement.removeFromFeatured", "Remover dos destaques") : t("profile.achievement.addToFeatured", "Adicionar aos destaques")}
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
  const { t } = useLanguage();
  const {
    profile: profileData,
    displayName: profileDisplayName,
    photoUrl: contextPhotoUrl,
    equippedDecorationId: contextEquippedDecorationId,
    loading: profileLoading,
    ready: profileReady,
    updatePhotoUrl,
    updateDisplayName,
    updateProfileData,
  } = useProfile();
  const { showAd } = usePremiumAd();
  const [editingProfile, setEditingProfile] = useState(false);
  const [name, setName] = useState("");
  const [usernameInput, setUsernameInput] = useState("");
  const [bio, setBio] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editErrors, setEditErrors] = useState<{
    name?: string;
    username?: string;
    bio?: string;
    general?: string;
  }>({});
  const [dashboard, setDashboard] = useState<DashboardSnapshot | null>(null);
  const [dbUser, setDbUser] = useState<User | null>(null);
  const [showPremiumCelebration, setShowPremiumCelebration] = useState(false);
  const [settingsCoins, setSettingsCoins] = useState<number | null>(null);
  const [showPremiumBadge, setShowPremiumBadge] = useState(true);
  const [featuredSaving, setFeaturedSaving] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const premiumCelebrationCheckedRef = useRef<string | null>(null);
  const [selectedAchievement, setSelectedAchievement] = useState<AchievementProgress | null>(null);
  const [recaps, setRecaps] = useState<MonthlyRecapType[]>([]);
  const [generatingRecap, setGeneratingRecap] = useState(false);
  const [recapError, setRecapError] = useState("");
  const [recapSuccess, setRecapSuccess] = useState("");
  const [bannerSaving, setBannerSaving] = useState(false);
  const [bannerError, setBannerError] = useState("");
  const bannerFileRef = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!user?.uid) return;
    let active = true;
    setPageLoading(true);
    Promise.all([
      api.getDashboard().catch((e) => { console.error("[perfil] falha ao carregar dashboard:", e); return null; }),
      api.getRecaps().catch((e) => { console.error("[perfil] falha ao carregar recaps:", e); return null; }),
      api.getProfile().catch((e) => { console.error("[perfil] falha ao carregar perfil:", e); return null; }),
      api.getSettings().catch((e) => { console.error("[perfil] falha ao carregar configurações:", e); return null; }),
    ]).then(([dash, recapResult, profileResult, settingsResult]) => {
      if (!active) return;
      if (dash) setDashboard(dash);
      if (recapResult?.recaps) setRecaps(recapResult.recaps);
      if (profileResult?.user) setDbUser(profileResult.user);
      if (settingsResult) {
        setSettingsCoins(settingsResult.coins);
        setShowPremiumBadge(settingsResult.showPremiumBadge !== false);
      }
    }).finally(() => {
      if (active) setPageLoading(false);
    });
    return () => { active = false; };
  }, [user?.uid]);

  useEffect(() => {
    if (!profileData) return;
    if (premiumCelebrationCheckedRef.current === profileData.id) return;
    premiumCelebrationCheckedRef.current = profileData.id;
    if ((profileData.maxPremiumSinceTier ?? 0) > (profileData.seenPremiumSinceTier ?? 0)) {
      setShowPremiumCelebration(true);
    }
  }, [profileData]);

  if (loading || !user || profileLoading || !profileReady || pageLoading) {
    return (
      <AppShell>
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
        </div>
      </AppShell>
    );
  }

  const displayName = profileDisplayName ?? dbUser?.displayName ?? user.displayName ?? t("profile.defaultName", "Usuário");
  const currentRecapMonth = `${todayIso().slice(0, 7)}-01`;
  const avatarSrc = contextPhotoUrl;
  const equippedDecorationId = contextEquippedDecorationId ?? profileData?.equippedDecorationId;
  const featuredAchievementIds = profileData?.featuredAchievementIds ?? [];
  const createdRaw = profileData?.createdAt ?? dbUser?.createdAt ?? user.metadata.creationTime ?? undefined;
  const createdAt = createdRaw
    ? new Date(createdRaw).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })
    : "—";
  const username = profileData?.username ?? dbUser?.username ?? (user as { username?: string }).username;
  const isPremium = Boolean(profileData?.isPremium ?? dbUser?.isPremium);
  const email = dbUser?.email ?? user.email;
  const hasBanner = profileData?.hasCustomBanner ?? dbUser?.hasCustomBanner ?? false;
  const bannerImageUrl = profileData?.bannerImageUrl ?? dbUser?.bannerImageUrl ?? null;
  const coinBalance = settingsCoins ?? dashboard?.user?.coinBalance;

  const achievements = profileData?.achievements ?? [];
  const xp = profileData?.xp ?? null;
  const streak = profileData?.currentStreak ?? 0;
  const longestStreak = profileData?.longestStreak ?? streak;
  const lifetimeFocusMinutes = profileData?.lifetimeFocusMinutes ?? 0;

  const unlocked = achievements.filter((a) => a.unlockedTier > 0);
  const top1GlobalCount = profileData?.timesTop1Global ?? 0;

  function premiumSinceTierLabel(tier?: number): string {
    if (tier === 3) return "1 ano";
    if (tier === 2) return "6 meses";
    if (tier === 1) return "3 meses";
    return "";
  }
  function startEditProfile() {
    setName(displayName);
    setUsernameInput(username ?? "");
    setBio(isPremium ? (profileData?.bio ?? "") : "");
    setEditErrors({});
    setEditingProfile(true);
  }

  function cancelEditProfile() {
    if (savingProfile) return;
    setEditingProfile(false);
    setEditErrors({});
  }

  async function saveProfile() {
    if (savingProfile) return;

    const trimmedName = name.trim();
    const normalizedUsername = usernameInput.trim().replace(/^@+/, "").toLowerCase();
    const trimmedBio = bio.trim();
    const nextErrors: { name?: string; username?: string; bio?: string } = {};

    if (!trimmedName) {
      nextErrors.name = t("profile.errors.nameRequired", "Informe um nome.");
    } else if (trimmedName.length > 200) {
      nextErrors.name = t("profile.errors.nameTooLong", "O nome pode ter no máximo 200 caracteres.");
    }

    if (!normalizedUsername) {
      nextErrors.username = t("profile.errors.usernameRequired", "Informe um nome de usuário.");
    } else if (!/^[a-z0-9_]{3,20}$/.test(normalizedUsername)) {
      nextErrors.username = t("profile.errors.usernameInvalid", "Use de 3 a 20 letras, números ou _.");
    }

    if (isPremium) {
      if (trimmedBio.length > 100) {
        nextErrors.bio = t("profile.errors.bioTooLong", "A bio pode ter no máximo 100 caracteres.");
      } else if (
        /[<>]/.test(trimmedBio) ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmedBio)
      ) {
        nextErrors.bio = t("profile.errors.bioInvalid", "A bio deve conter apenas texto simples.");
      }
    }

    if (nextErrors.name || nextErrors.username || nextErrors.bio) {
      setEditErrors(nextErrors);
      return;
    }

    const currentName = displayName.trim();
    const currentUsername = (username ?? "").trim().toLowerCase();
    const currentBio = (profileData?.bio ?? "").trim();
    const patch: { displayName?: string; username?: string; bio?: string } = {};
    if (trimmedName !== currentName) patch.displayName = trimmedName;
    if (normalizedUsername !== currentUsername) patch.username = normalizedUsername;
    if (isPremium && trimmedBio !== currentBio) patch.bio = trimmedBio;

    if (Object.keys(patch).length === 0) {
      setEditingProfile(false);
      setEditErrors({});
      return;
    }

    setSavingProfile(true);
    setEditErrors({});
    try {
      const result = await api.updateProfile(patch);
      const savedUser = result.user;

      if (patch.displayName !== undefined) {
        if (auth?.currentUser) {
          try {
            await updateProfile(auth.currentUser, { displayName: savedUser.displayName });
          } catch {
            // Firebase é apenas espelho do nome; o perfil no banco já foi salvo.
          }
        }
        updateDisplayName(savedUser.displayName);
      }

      setDbUser((current) => current
        ? {
            ...current,
            ...(patch.displayName !== undefined ? { displayName: savedUser.displayName } : {}),
            ...(patch.username !== undefined ? { username: savedUser.username } : {}),
          }
        : current);
      updateProfileData((current) => current
        ? {
            ...current,
            ...(patch.displayName !== undefined ? { displayName: savedUser.displayName } : {}),
            ...(patch.username !== undefined ? { username: savedUser.username } : {}),
            ...(patch.bio !== undefined && isPremium ? { bio: savedUser.bio } : {}),
          }
        : current);
      setSaved(true);
      setEditingProfile(false);
      setTimeout(() => setSaved(false), 2000);
    } catch (error) {
      const status = (error as { status?: number }).status;
      const message = error instanceof Error ? error.message : "";
      if (/já está em uso|already taken|ya está en uso/i.test(message)) {
        setEditErrors({ username: t("profile.errors.usernameTaken", "Este nome de usuário já está em uso.") });
      } else if (status === 403) {
        setEditErrors({ bio: t("profile.errors.bioPremiumOnly", "Somente usuários Premium podem editar a bio.") });
      } else if (status === 400 && /username/i.test(message)) {
        setEditErrors({ username: t("profile.errors.usernameInvalid", "Use de 3 a 20 letras, números ou _.") });
      } else if (status === 400 && /bio/i.test(message)) {
        setEditErrors({ bio: t("profile.errors.bioInvalid", "A bio deve conter apenas texto simples.") });
      } else if (status === 400 && /nome|name|nombre/i.test(message)) {
        setEditErrors({ name: t("profile.errors.nameUpdate", "Não foi possível atualizar o nome.") });
      } else {
        setEditErrors({ general: t("profile.errors.profileUpdate", "Não foi possível atualizar o perfil.") });
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function uploadPhoto(file: File) {
    const nextPhotoUrl = await fileToDataUrl(file);
    await api.updatePhotoUrl(nextPhotoUrl);
    updatePhotoUrl(nextPhotoUrl);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  async function uploadBanner(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      setBannerError(t("profile.errors.imageTooBig", "Escolha uma imagem de até 5 MB."));
      return;
    }
    setBannerSaving(true);
    setBannerError("");
    try {
      const { secureUrl } = await uploadToCloudinary(file);
      await api.updateBannerImage(secureUrl);
      setDbUser((u) => (u ? { ...u, bannerImageUrl: secureUrl, hasCustomBanner: true } : u));
      updateProfileData((current) => current ? { ...current, bannerImageUrl: secureUrl, hasCustomBanner: true } : current);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (uploadError) {
      setBannerError(
        uploadError instanceof Error && uploadError.message
          ? uploadError.message
          : t("profile.errors.bannerUpload", "Não foi possível enviar o banner."),
      );
    } finally {
      setBannerSaving(false);
      event.target.value = "";
    }
  }

  async function handleToggleFeatured(achievementId: string): Promise<boolean> {
    if (featuredSaving) return false;
    const update = toggleFeaturedAchievement(
      profileData?.featuredAchievementIds ?? [],
      achievementId,
      new Set(unlocked.map((achievement) => achievement.id)),
    );
    if (!update.ok) {
      window.dispatchEvent(new CustomEvent(APP_TOAST_EVENT, {
        detail: { title: t("profile.toasts.featuredNotUpdated", "Destaques não atualizados"), description: update.error, variant: "error" },
      }));
      return false;
    }

    setFeaturedSaving(true);
    try {
      const result = await api.updateFeaturedAchievements({ achievementIds: update.achievementIds });
      if (!result.ok) {
        window.dispatchEvent(new CustomEvent(APP_TOAST_EVENT, {
          detail: { title: t("profile.toasts.featuredNotSaved", "Destaques não salvos"), description: result.error, variant: "error" },
        }));
        return false;
      }

      const savedIds = result.featuredAchievementIds;
      updateProfileData((current) => {
        if (!current) return current;
        const selected = new Set(savedIds);
        const nextAchievements: AchievementProgress[] = current.achievements.map((achievement) => ({
          ...achievement,
          isFeatured: selected.has(achievement.id),
          featuredOrder: savedIds.indexOf(achievement.id) + 1 || undefined,
        }));
        return {
          ...current,
          achievements: nextAchievements,
          featuredAchievementIds: savedIds,
          featuredAchievements: savedIds
            .map((id) => nextAchievements.find((achievement) => achievement.id === id))
            .filter((achievement): achievement is AchievementProgress => Boolean(achievement)),
        };
      });
      setSelectedAchievement((current) => current
        ? { ...current, isFeatured: savedIds.includes(current.id) }
        : current);
      return true;
    } catch (error) {
      window.dispatchEvent(new CustomEvent(APP_TOAST_EVENT, {
        detail: {
          title: t("profile.toasts.featuredNotSaved", "Destaques não salvos"),
          description: error instanceof Error ? error.message : t("profile.errors.featuredSave", "Não foi possível salvar os destaques."),
          variant: "error",
        },
      }));
      return false;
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
      // Free users see the Premium self-promo after a successful generate,
      // before the recap list updates. Server already saved the recap.
      await showAd();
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
      setRecapError(e instanceof Error ? e.message : t("profile.errors.recapGenerate", "Erro ao gerar recap."));
    } finally {
      setGeneratingRecap(false);
    }
  }

  const metrics = [
    { icon: "bed", color: "#71d4ff", label: t("profile.metrics.sleep", "Sono"), kind: "sleep" as const, unit: "h" },
  ];
  const profileEditor = editingProfile ? (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void saveProfile();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          cancelEditProfile();
        }
      }}
      className="flex w-full min-w-0 flex-col gap-4"
      noValidate
    >
      <div className="flex w-full min-w-0 flex-col gap-1.5">
        <label
          htmlFor="profile-display-name"
          className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]"
        >
          {t("profile.fields.name", "Nome")}
        </label>
        <input
          id="profile-display-name"
          autoFocus
          value={name}
          maxLength={200}
          disabled={savingProfile}
          onChange={(event) => {
            setName(event.target.value);
            if (editErrors.name) setEditErrors((current) => ({ ...current, name: undefined }));
          }}
          aria-invalid={Boolean(editErrors.name)}
          aria-describedby={editErrors.name ? "profile-display-name-error" : undefined}
          className={`auth-input !text-sm disabled:opacity-60 ${editErrors.name ? "!border-red-400/70" : ""}`}
        />
        {editErrors.name && (
          <p id="profile-display-name-error" className="text-xs text-[var(--red)]" role="alert">
            {editErrors.name}
          </p>
        )}
      </div>

      <div className="flex w-full min-w-0 flex-col gap-1.5">
        <label
          htmlFor="profile-username"
          className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]"
        >
          {t("profile.fields.username", "Nome de usuário")}
        </label>
        <input
          id="profile-username"
          value={usernameInput}
          maxLength={20}
          disabled={savingProfile}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => {
            setUsernameInput(event.target.value);
            if (editErrors.username) setEditErrors((current) => ({ ...current, username: undefined }));
          }}
          aria-invalid={Boolean(editErrors.username)}
          aria-describedby={editErrors.username ? "profile-username-error" : undefined}
          placeholder={t("profile.fields.username", "Nome de usuário")}
          className={`auth-input !text-sm disabled:opacity-60 ${editErrors.username ? "!border-red-400/70" : ""}`}
        />
        {editErrors.username && (
          <p id="profile-username-error" className="text-xs text-[var(--red)]" role="alert">
            {editErrors.username}
          </p>
        )}
      </div>

      <div className="flex w-full min-w-0 flex-col gap-1.5">
        <label
          htmlFor={isPremium ? "profile-bio" : undefined}
          className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]"
        >
          {t("profile.bioLabel", "Bio")}
        </label>
        {isPremium ? (
          <>
            <textarea
              id="profile-bio"
              value={bio}
              maxLength={100}
              rows={3}
              disabled={savingProfile}
              onChange={(event) => {
                setBio(event.target.value);
                if (editErrors.bio) setEditErrors((current) => ({ ...current, bio: undefined }));
              }}
              placeholder={t("profile.bioPlaceholder", "Fale um pouco sobre você…")}
              aria-invalid={Boolean(editErrors.bio)}
              aria-describedby={editErrors.bio ? "profile-bio-error" : undefined}
              className={`auth-input min-h-[84px] w-full resize-none !py-2 !text-sm disabled:opacity-60 ${editErrors.bio ? "!border-red-400/70" : ""}`}
            />
            {editErrors.bio && (
              <p id="profile-bio-error" className="text-xs text-[var(--red)]" role="alert">
                {editErrors.bio}
              </p>
            )}
          </>
        ) : (
          <div className="flex w-full min-w-0 items-center gap-2 rounded-[10px] border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-[var(--text-muted)]">
            <Lock size={12} aria-hidden className="shrink-0" />
            <Link href="/premium" className="min-w-0 transition hover:text-[var(--accent)]">
              {t("profile.bioLocked", "Bio is a Premium feature")}
            </Link>
          </div>
        )}
      </div>

      {editErrors.general && (
        <p className="text-xs text-[var(--red)]" role="alert">
          {editErrors.general}
        </p>
      )}

      <div className="flex w-full flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] tabular-nums text-[var(--text-faint)]" aria-live="polite">
          {bio.length}/100
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={cancelEditProfile}
            disabled={savingProfile}
          >
            {t("profile.cancel", "Cancelar")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={savingProfile}
            disabled={savingProfile}
            style={{ backgroundImage: "var(--prime-accent-gradient)", color: "#fff", borderColor: "transparent" }}
          >
            {savingProfile ? t("profile.saving", "Salvando…") : t("profile.save", "Salvar")}
          </Button>
        </div>
      </div>
    </form>
  ) : undefined;

  return (
    <AppShell>
      <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-3xl">
          <Header eyebrow={t("profile.eyebrow", "CONTA")} title={t("profile.title", "Meu perfil")} />

          <input
            ref={bannerFileRef}
            type="file"
            accept="image/*"
            onChange={uploadBanner}
            className="sr-only"
            disabled={bannerSaving}
          />

          <ProfileHeader
            isOwner
            displayName={displayName}
            username={username}
            createdAt={createdRaw}
            photoUrl={avatarSrc}
            equippedDecorationId={equippedDecorationId}
            hasCustomBanner={hasBanner}
            bannerImageUrl={bannerImageUrl}
            role={profileData?.role ?? dbUser?.role ?? dashboard?.user?.role}
            isPremium={isPremium}
            showPremiumBadge={showPremiumBadge}
            top1GlobalCount={top1GlobalCount}
            xp={xp}
            unlockedAchievements={unlocked.length}
            totalAchievements={achievements.length}
            maxRankTier={profileData?.maxRankTier ?? dbUser?.maxRankTier}
            seenRankTier={profileData?.seenRankTier ?? dbUser?.seenRankTier}
            maxPremiumSinceTier={profileData?.maxPremiumSinceTier}
            seenPremiumSinceTier={profileData?.seenPremiumSinceTier ?? dbUser?.seenPremiumSinceTier}
            loadingRank={!profileData}
            onMarkRankSeen={async (tier) => {
              const result = await api.updateSeenRankTier(tier);
              setDbUser(result.user);
              updateProfileData((current) => current ? { ...current, seenRankTier: result.user.seenRankTier } : current);
            }}
            onAvatarUpload={uploadPhoto}
            onEditBanner={() => bannerFileRef.current?.click()}
            bannerSaving={bannerSaving}
            onStartEditProfile={startEditProfile}
            isEditingProfile={editingProfile}
            profileEditor={profileEditor}
            bio={profileData?.bio}
            savedMessage={saved ? t("profile.saved", "Salvo!") : undefined}
            bannerError={bannerError}
          />
          {showPremiumCelebration && (
            <PremiumCelebration
              tierLabel={premiumSinceTierLabel(profileData?.maxPremiumSinceTier)}
              tier={profileData?.maxPremiumSinceTier ?? 1}
              achievementId="premium_since"
              onDismiss={async () => {
                setShowPremiumCelebration(false);
                if (profileData?.maxPremiumSinceTier) {
                  const tier = profileData.maxPremiumSinceTier;
                  updateProfileData((current) => current ? { ...current, seenPremiumSinceTier: tier } : current);
                  try {
                    await api.updateSeenPremiumSinceTier(tier);
                  } catch { /* best-effort */ }
                }
              }}
            />
          )}
          <ProfileStats
            currentStreak={streak}
            longestStreak={longestStreak}
            unlockedAchievements={unlocked.length}
           totalAchievements={achievements.length}
            lifetimeFocusMinutes={lifetimeFocusMinutes}
            reduced={!!reduced}
          />
          <HighlightedAchievements
            isOwner
            achievements={achievements}
            featuredAchievementIds={featuredAchievementIds}
            saving={featuredSaving}
            reduced={!!reduced}
            onToggle={handleToggleFeatured}
            onSelect={setSelectedAchievement}
          />
          <AchievementsGrid
            achievements={achievements}
            featuredAchievementIds={featuredAchievementIds}
            reduced={!!reduced}
            onSelect={setSelectedAchievement}
          />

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
                <span className="text-xs uppercase tracking-[0.15em] text-[var(--purple)]">{t("profile.recap.title", "Recap mensal")}</span>
              </div>
              <button
                onClick={handleGenerateRecap}
                disabled={generatingRecap}
                className="primary-button !text-xs !py-1.5 !px-3"
              >
                {generatingRecap ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                {generatingRecap ? t("profile.recap.generating", "Gerando…") : t("profile.recap.generate", "Gerar recap")}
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
                {t("profile.recap.empty", "Nenhum recap disponível. Gere o recap do mês atual!")}
              </p>
            ) : (
              <div className="relative space-y-3">
                {recaps.map((recap) => (
                  <MonthlyRecapPremium
                    key={`${recap.id}-${recap.generatedAt}`}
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
                    userPhotoUrl={avatarSrc}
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
              <span className="text-xs uppercase tracking-[0.15em] text-[var(--purple)]">{t("profile.personalData", "Dados pessoais")}</span>
            </div>

            <div className="mb-6">
              <span className="eyebrow muted mb-4 block">{t("profile.weeklyAverages", "MÉDIAS DA SEMANA")}</span>
              <div className="grid gap-3 sm:grid-cols-3">
                {metrics.map(({ icon, color, label, kind, unit }) => {
                  const metric = dashboard?.metrics.find((m) => m.kind === kind);
                  const hasData = metric && metric.value >= 0;
                  const displayValue = hasData ? formatStat(metric.value, unit) : t("profile.noData", "Sem dados");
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
                    <div className="metric-caption">{t("profile.metrics.focus", "Foco")}</div>
                    <div className="font-display text-base text-[var(--text-secondary)]">
                      {dashboard?.weeklyFocusMinutes != null && dashboard.weeklyFocusMinutes > 0
                        ? `${dashboard.weeklyFocusMinutes} min`
                        : t("profile.noData", "Sem dados")}
                    </div>
                  </div>
                </div>
                <div className="metric-card flex items-center gap-3">
                  <div className="metric-icon" style={{ color: "var(--orange)" }}><CoinIcon size={28} /></div>
                  <div>
                    <div className="metric-caption">{t("profile.metrics.coins", "Moedas")}</div>
                    <div className="font-display text-base text-[var(--text-secondary)]">
                      {coinBalance != null ? `${coinBalance}` : "—"}
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-4 text-xs text-[var(--text-faint)]">
                {t("profile.averagesHint", "Médias calculadas conforme você registrar check-ins diários e sessões de foco.")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <motion.div
                whileHover={reduced ? undefined : { y: -2 }}
                transition={{ duration: 0.15 }}
                className="metric-card"
                style={{ boxShadow: "0 0 20px -8px rgba(182,156,255,0.12)" }}
              >
                <div className="metric-caption mb-1" style={{ color: "var(--purple)" }}>{t("profile.fields.email", "E-mail")}</div>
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
                <div className="metric-caption mb-1" style={{ color: "var(--accent)" }}>{t("profile.fields.memberSince", "Membro desde")}</div>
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
                <div className="metric-caption mb-1" style={{ color: "var(--accent)" }}>{t("profile.fields.username", "Nome de usuário")}</div>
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
          saving={featuredSaving}
          onToggleFeatured={() => handleToggleFeatured(selectedAchievement.id)}
        />
      )}

    </AppShell>
  );
}
