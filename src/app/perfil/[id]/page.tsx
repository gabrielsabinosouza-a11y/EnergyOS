"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Header } from "@/components/navigation";
import { Modal } from "@/components/modal";
import { useAuthRedirect } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import type { PublicProfile, AchievementProgress } from "@/types";
import {
  Lock,
  X,
  Loader2,
  ArrowLeft,
  UserPlus,
  MessageCircle,
} from "lucide-react";
import Link from "next/link";
import { CATEGORY_COLORS, AchievementIcon, achievementThresholds } from "@/lib/achievement-ui";
import { AchievementsGrid, HighlightedAchievements, ProfileHeader, ProfileStats } from "@/components/profile/shared-profile";
import { useLanguage } from "@/lib/language-context";
import { useProfile } from "@/lib/profile-context";

/* ------------------------------------------------------------------ */
/*  Achievement Modal (read-only)                                     */
/* ------------------------------------------------------------------ */

function AchievementModal({
  achievement,
  onClose,
}: {
  achievement: AchievementProgress;
  onClose: () => void;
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
                className={`mb-1.5 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs ${isCurrent ? "bg-white/[0.06]" : ""}`}
              >
                {unlocked ? (
                  <span style={{ color: colors.primary }}>&#10003;</span>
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
                  <span className="ml-auto text-[10px]" style={{ color: "var(--text-faint)" }}>
                    {achievement.currentValue}/{threshold}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {isEarned && achievement.unlockedAt && (
          <p className="text-center text-xs text-[var(--text-faint)]">
            {t("profile.achievement.unlockedAt", "Desbloqueado em")}{" "}
            {new Date(achievement.unlockedAt).toLocaleDateString("pt-BR", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </p>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                              */
/* ------------------------------------------------------------------ */

export default function FriendProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuthRedirect({ ifGuest: "/" });
  const { t } = useLanguage();
  const {
    profileId: currentProfileId,
    displayName: currentDisplayName,
    photoUrl: currentPhotoUrl,
    equippedDecorationId: currentEquippedDecorationId,
  } = useProfile();

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAchievement, setSelectedAchievement] = useState<AchievementProgress | null>(null);
  const [requestSent, setRequestSent] = useState(false);
  // Guard against React Strict Mode double-mount firing two identical fetches.
  const fetchingRef = useRef(false);

  useEffect(() => {
    if (authLoading || !user?.uid || !id) return;
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    let cancelled = false;
    api
      .getPublicProfile(id)
      .then(({ profile: p }) => {
        if (!cancelled) setProfile(p);
      })
      .catch((err) => {
        if (cancelled) return;
        // Distinguish 404 (user truly not found) from 500 (server error)
        if (err?.status === 404) {
          setError(t("profile.errors.notFound", "Perfil não encontrado."));
        } else {
          setError(t("profile.errors.loadFailed", "Não foi possível carregar o perfil. Tente novamente mais tarde."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [authLoading, user?.uid, id]);

  async function handleAddFriend() {
    if (!id) return;
    setRequestSent(true);
    try {
      await api.sendFriendRequest(id);
    } catch {
      setRequestSent(false);
    }
  }

  if (authLoading || !user) {
    return (
      <AppShell>
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
        </div>
      </AppShell>
    );
  }

  if (loading) {
    return (
      <AppShell>
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
        </div>
      </AppShell>
    );
  }

  if (error || !profile) {
    return (
      <AppShell>
        <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
          <div className="mx-auto max-w-2xl">
            <Header eyebrow={t("profile.publicEyebrow", "PERFIL")} title={t("profile.errors.title", "Erro")} />
            <div className="glass-card p-8 text-center">
              <p className="mb-4 text-sm text-[var(--text-muted)]">{error ?? t("profile.errors.notFound", "Perfil não encontrado.")}</p>
              <Link href="/amigos" className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs">
                <ArrowLeft size={14} />
                {t("profile.back", "Voltar")}
              </Link>
            </div>
          </div>
        </main>
      </AppShell>
    );
  }

  const isOwnProfile = profile.isOwner || (currentProfileId !== null && profile.id === currentProfileId);
  const displayName = (isOwnProfile ? currentDisplayName : undefined) ?? profile.displayName;
  const profilePhotoUrl = isOwnProfile ? (currentPhotoUrl ?? profile.photoUrl) : profile.photoUrl;
  const profileEquippedDecorationId = isOwnProfile
    ? (currentEquippedDecorationId ?? profile.equippedDecorationId)
    : profile.equippedDecorationId;
  const achievements = profile.achievements ?? [];
  const featuredAchievementIds = profile.featuredAchievementIds ?? [];
  const unlocked = achievements.filter((achievement) => achievement.unlockedTier > 0);

  return (
    <AppShell>
      <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-3xl">
          {/* ─── Action bar ──────────────────────────────────────── */}
          <div className="mb-4 flex items-center gap-3">
            <button
              onClick={() => router.back()}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-[var(--text-muted)] transition hover:bg-white/[0.1] hover:text-[var(--text)]"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="flex-1">
              <Header eyebrow="PERFIL" title={displayName} />
            </div>
          </div>

          {!profile.isOwner && (
            <div className="mb-6 flex gap-3">
              {profile.isFriend ? (
                <Link
                  href="/amigos"
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs"
                >
                  <MessageCircle size={14} />
                  {t("profile.sendMessage", "Enviar mensagem")}
                </Link>
              ) : (
                <button
                  onClick={handleAddFriend}
                  disabled={requestSent}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs disabled:opacity-50"
                >
                  <UserPlus size={14} />
                  {requestSent ? t("profile.requestSent", "Pedido enviado") : t("profile.addFriend", "Adicionar amigo")}
                </button>
              )}
            </div>
          )}

          <ProfileHeader
            isOwner={false}
            displayName={displayName}
            username={profile.username}
            createdAt={profile.createdAt}
            photoUrl={profilePhotoUrl}
            equippedDecorationId={profileEquippedDecorationId}
            hasCustomBanner={profile.hasCustomBanner}
            bannerImageUrl={profile.bannerImageUrl}
            role={profile.role}
            isPremium={profile.isPremium}
            bio={profile.isPremium ? profile.bio : undefined}
            top1GlobalCount={profile.timesTop1Global ?? 0}
            xp={profile.xp ?? null}
            unlockedAchievements={unlocked.length}
            totalAchievements={achievements.length}
            maxRankTier={profile.maxRankTier}
            loadingRank={profile.xp === undefined}
          />
          <ProfileStats
            currentStreak={profile.currentStreak}
            longestStreak={profile.longestStreak}
            unlockedAchievements={unlocked.length}
            totalAchievements={achievements.length}
            lifetimeFocusMinutes={profile.lifetimeFocusMinutes}
            reduced={false}
          />
          <HighlightedAchievements
            isOwner={false}
            achievements={achievements}
            featuredAchievementIds={featuredAchievementIds}
            onSelect={setSelectedAchievement}
          />
          <AchievementsGrid
            achievements={achievements}
            featuredAchievementIds={featuredAchievementIds}
            onSelect={setSelectedAchievement}
          />
        </div>
      </main>

      {/* ─── Achievement Detail Modal ────────────────────────────── */}
      {selectedAchievement && (
        <AchievementModal
          key={selectedAchievement.id}
          achievement={selectedAchievement}
          onClose={() => setSelectedAchievement(null)}
        />
      )}
    </AppShell>
  );
}
