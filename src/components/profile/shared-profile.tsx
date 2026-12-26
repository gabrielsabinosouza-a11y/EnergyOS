"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { Camera, Lock, Pencil, Timer, Trophy } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { AvatarUploader, AvatarWithFrame } from "@/components/avatar";
import { ProfileBanner } from "@/components/profile-banner";
import { LevelCard } from "@/components/profile/level-card";
import { ProfileRoleBadge } from "@/components/profile/role-badge";
import { PremiumBadge } from "@/components/premium-badge";
import { DestaquesCard } from "@/components/profile/destaques-card";
import { Modal } from "@/components/modal";
import { streakIconSource } from "@/lib/energy-assets";
import { AchievementAddSlot, AchievementIcon, AchievementTile, CATEGORY_COLORS, Top1GlobalBadge } from "@/lib/achievement-ui";
import { MAX_FEATURED_ACHIEVEMENTS } from "@/lib/profile-highlights";
import { formatFocusMinutes } from "@/lib/profile-format";
import type { AchievementProgress, UserXP } from "@/types";
import type { RankTier } from "@/lib/ranks";
import { PremiumCelebration } from "@/components/premium-celebration";

const FEATURED_SIZE = 92;
const GRID_SIZE = 104;

export { formatFocusMinutes };

export function formatMemberSince(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export interface ProfileHeaderProps {
  isOwner: boolean;
  displayName: string;
  username?: string;
  createdAt?: string;
  photoUrl?: string | null;
  equippedDecorationId?: string;
  hasCustomBanner?: boolean;
  bannerImageUrl?: string | null;
  role?: string | null;
  isPremium?: boolean;
  showPremiumBadge?: boolean;
  top1GlobalCount: number;
  xp: UserXP | null;
  unlockedAchievements: number;
  totalAchievements: number;
  maxRankTier?: number;
  seenRankTier?: number;
  maxPremiumSinceTier?: number;
  seenPremiumSinceTier?: number;
  loadingRank?: boolean;
  onMarkRankSeen?: (tier: RankTier) => void | Promise<void>;
  onAvatarUpload?: (file: File) => Promise<void>;
  onEditBanner?: () => void;
  bannerSaving?: boolean;
  nameEditor?: ReactNode;
  onStartEditName?: () => void;
  bio?: string | null;
  bioEditor?: ReactNode;
  onStartEditBio?: () => void;
  savedMessage?: string;
  nameError?: string;
  bannerError?: string;
  bioError?: string;
}

export function ProfileHeader({
  isOwner,
  displayName,
  username,
  createdAt,
  photoUrl,
  equippedDecorationId,
  hasCustomBanner,
  bannerImageUrl,
  role,
  isPremium,
  showPremiumBadge = true,
  top1GlobalCount,
  xp,
  unlockedAchievements,
  totalAchievements,
  maxRankTier,
  seenRankTier,
  loadingRank,
  onMarkRankSeen,
  onAvatarUpload,
  onEditBanner,
  bannerSaving = false,
  nameEditor,
  onStartEditName,
  bio,
  bioEditor,
  onStartEditBio,
  savedMessage,
  nameError,
  bannerError,
  bioError,
}: ProfileHeaderProps) {
  const { t } = useLanguage();
  const isEditingBio = bioEditor !== undefined;
  const isEditingName = nameEditor !== undefined;
  const trimmedBio = bio?.trim() ?? "";

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="glass-card relative mb-6 overflow-hidden"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background: "radial-gradient(ellipse at 30% -10%, rgba(182,156,255,0.10), transparent 55%), radial-gradient(ellipse at 100% 0%, rgba(255,184,107,0.08), transparent 50%)",
        }}
      />
      {hasCustomBanner && (
        <div className="group relative">
          <ProfileBanner imageUrl={bannerImageUrl} alt={`Banner de ${displayName}`} />
          {isOwner && onEditBanner && (
            <button
              type="button"
              onClick={onEditBanner}
              disabled={bannerSaving}
              aria-label="Trocar banner"
              className={`absolute right-3 top-3 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/70 focus-visible:opacity-100 disabled:opacity-60 ${
                bannerSaving ? "opacity-100" : "opacity-0 group-hover:opacity-100"
              }`}
            >
              {bannerSaving ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <Camera size={15} />}
            </button>
          )}
        </div>
      )}

      <div className={`relative z-[1] p-6 sm:p-8 ${hasCustomBanner ? "pt-0" : ""}`}>
        <div
          className={`grid grid-cols-1 gap-6 text-center md:grid-cols-[minmax(0,1fr)_clamp(280px,30%,360px)] md:items-stretch md:gap-8 md:text-left ${
            hasCustomBanner ? "-mt-11 pt-5 md:-mt-12 md:pt-6" : ""
          }`}
        >
          <div className="flex min-w-0 flex-col items-center gap-4 md:flex-row md:items-start md:gap-5">
            <div className="relative z-10 shrink-0 self-start">
              {isOwner && onAvatarUpload ? (
                <AvatarUploader
                  photoUrl={photoUrl ?? undefined}
                  name={displayName}
                  size={84}
                  equippedDecorationId={equippedDecorationId}
                  onUpload={onAvatarUpload}
                />
              ) : (
                <AvatarWithFrame
                  photoUrl={photoUrl ?? undefined}
                  name={displayName}
                  size={84}
                  equippedDecorationId={equippedDecorationId}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
                {nameEditor ?? (
                  <h2 className="min-w-0 font-display text-2xl tracking-[-0.03em] [overflow-wrap:anywhere]">
                    {displayName}
                  </h2>
                )}
                {top1GlobalCount > 0 && <Top1Badge count={top1GlobalCount} />}
                <ProfileRoleBadge role={role} username={username} />
                {isPremium && showPremiumBadge && <PremiumBadge />}
                {isOwner && !isEditingName && onStartEditName && (
                  <button
                    type="button"
                    onClick={onStartEditName}
                    className="icon-button small !h-7 !w-7"
                    aria-label="Editar nome"
                  >
                    <Pencil size={12} />
                  </button>
                )}
              </div>
              {username && <p className="mt-0.5 max-w-full truncate text-xs text-[var(--text-muted)]">@{username}</p>}
<p className="mt-0.5 text-xs text-[var(--text-muted)]">Membro desde {formatMemberSince(createdAt)}</p>
              {isPremium ? (
                <div className="mt-2 flex w-full flex-col items-center gap-1 sm:items-start">
                  {isOwner ? (
                    isEditingBio ? (
                      bioEditor
                    ) : (
                      <div className="flex max-w-full items-start justify-center gap-2 sm:justify-start">
                        <button
                          type="button"
                          onClick={onStartEditBio}
                          disabled={!onStartEditBio}
                          className="max-w-full whitespace-pre-line text-left text-sm text-[var(--text-secondary)] transition hover:text-[var(--text)] disabled:cursor-default [overflow-wrap:anywhere]"
                        >
                          {trimmedBio || t("profile.bioEmpty", "Adicione uma bio ao seu perfil.")}
                        </button>
                        {!isEditingBio && onStartEditBio && (
                          <button
                            type="button"
                            onClick={onStartEditBio}
                            className="icon-button small !h-6 !w-6 shrink-0"
                            aria-label={t("profile.editBio", "Editar bio")}
                          >
                            <Pencil size={11} />
                          </button>
                        )}
                      </div>
                    )
                  ) : trimmedBio ? (
                    <p className="max-w-full whitespace-pre-line text-sm text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                      {trimmedBio}
                    </p>
                  ) : null}
                </div>
              ) : isOwner ? (
                <Link
                  href="/premium"
                  className="mt-2 inline-flex items-center gap-1.5 self-center text-xs text-[var(--text-muted)] transition hover:text-[var(--accent)] sm:self-start"
                >
                  <Lock size={11} aria-hidden />
                  {t("profile.bioLocked", "Bio is a Premium feature")}
                </Link>
              ) : null}
              {bioError && <p className="mt-1 text-xs text-[var(--red)]" role="alert">{bioError}</p>}
              {savedMessage && <p className="mt-1 text-xs text-[var(--accent)]">{savedMessage}</p>}
              {nameError && <p className="mt-1 text-xs text-[var(--red)]" role="alert">{nameError}</p>}
              {bannerError && <p className="mt-1 text-xs text-[var(--red)]" role="alert">{bannerError}</p>}
            </div>
          </div>

          <RankBadge
            isOwner={isOwner}
            xp={xp}
            unlockedAchievements={unlockedAchievements}
            totalAchievements={totalAchievements}
            loading={loadingRank}
            maxRankTier={maxRankTier}
            seenRankTier={seenRankTier}
            onMarkRankSeen={onMarkRankSeen}
          />
        </div>
      </div>
    </motion.section>
  );
}

function Top1Badge({ count }: { count: number }) {
  return <Top1GlobalBadge count={count} compact />;
}

export function RankBadge({
  isOwner,
  xp,
  unlockedAchievements,
  totalAchievements,
  loading,
  maxRankTier,
  seenRankTier,
  onMarkRankSeen,
}: {
  isOwner: boolean;
  xp: UserXP | null;
  unlockedAchievements: number;
  totalAchievements: number;
  loading?: boolean;
  maxRankTier?: number;
  seenRankTier?: number;
  onMarkRankSeen?: (tier: RankTier) => void | Promise<void>;
}) {
  return (
    <LevelCard
      xp={xp}
      unlockedAchievements={unlockedAchievements}
      totalAchievements={totalAchievements}
      loading={loading}
      maxRankTier={maxRankTier as RankTier | undefined}
      seenRankTier={isOwner ? seenRankTier as RankTier | undefined : undefined}
      markSeen={isOwner ? onMarkRankSeen : undefined}
      showCelebration={isOwner}
    />
  );
}

export function ProfileStats({
  currentStreak,
  longestStreak,
  unlockedAchievements,
  totalAchievements,
  lifetimeFocusMinutes,
  reduced = false,
}: {
  currentStreak: number;
  longestStreak: number;
  unlockedAchievements: number;
  totalAchievements: number;
  lifetimeFocusMinutes: number;
  reduced?: boolean;
}) {
  const stats = [
    {
      label: "Streak atual",
      color: "var(--orange)",
      value: `${currentStreak} dias`,
      icon: <Image src={streakIconSource(currentStreak)} alt="" width={16} height={16} style={{ objectFit: "contain" }} unoptimized />,
      glow: "0 0 22px -8px rgba(255,184,107,0.16)",
    },
    {
      label: "Maior sequência",
      color: "var(--orange)",
      value: `${longestStreak} dias`,
      icon: <Image src={streakIconSource(longestStreak)} alt="" width={16} height={16} style={{ objectFit: "contain" }} unoptimized />,
      glow: "0 0 22px -8px rgba(255,184,107,0.12)",
    },
    {
      label: "Conquistas",
      color: "var(--accent)",
      value: `${unlockedAchievements}/${totalAchievements}`,
      icon: <Trophy size={16} />,
      glow: "0 0 22px -8px rgba(113,212,255,0.16)",
    },
    {
      label: "Foco na vida",
      color: "var(--purple)",
      value: formatFocusMinutes(lifetimeFocusMinutes),
      icon: <Timer size={16} />,
      glow: "0 0 22px -8px rgba(182,156,255,0.16)",
    },
  ];

  return (
    <div data-perfil-stats className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {stats.map((stat) => (
        <motion.div
          key={stat.label}
          whileHover={reduced ? undefined : { y: -2 }}
          transition={{ duration: 0.15 }}
          className="metric-card"
          style={{ boxShadow: stat.glow }}
        >
          <div className="metric-caption mb-1" style={{ color: stat.color }}>{stat.label}</div>
          <div className="flex items-center gap-1.5" style={{ color: stat.color }}>
            {stat.icon}
            <span className="font-display text-base">{stat.value}</span>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

export function HighlightedAchievements({
  isOwner,
  achievements,
  featuredAchievementIds,
  saving = false,
  reduced = false,
  onToggle,
  onSelect,
}: {
  isOwner: boolean;
  achievements: AchievementProgress[];
  featuredAchievementIds: string[];
  saving?: boolean;
  reduced?: boolean;
  onToggle?: (achievementId: string) => Promise<boolean>;
  onSelect?: (achievement: AchievementProgress) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const unlocked = achievements.filter((achievement) => achievement.unlockedTier > 0);
  const featured = featuredAchievementIds
    .map((id) => achievements.find((achievement) => achievement.id === id))
    .filter((achievement): achievement is AchievementProgress => Boolean(achievement?.unlockedTier));

  if (!isOwner && featured.length === 0) return null;

  return (
    <>
      <DestaquesCard
        delay={0.1}
        action={isOwner && saving ? <span className="ml-auto text-[11px] text-[var(--text-muted)]">Salvando…</span> : undefined}
      >
        {isOwner && (
          <p className={`relative mb-3 text-xs ${featured.length >= MAX_FEATURED_ACHIEVEMENTS ? "text-[var(--red)]" : "text-[var(--text-muted)]"}`}>
            {featured.length >= MAX_FEATURED_ACHIEVEMENTS
              ? `Você já destacou ${MAX_FEATURED_ACHIEVEMENTS} conquistas.`
              : `Você pode destacar no máximo ${MAX_FEATURED_ACHIEVEMENTS} conquistas.`}
          </p>
        )}
        <div className="relative flex flex-wrap justify-center gap-4">
          {(isOwner ? Array.from({ length: MAX_FEATURED_ACHIEVEMENTS }) : featured).map((_, slot) => {
            const achievement = featured[slot];
            if (!achievement) {
              return (
                <div key={slot} className="flex shrink-0 flex-col items-center gap-2" style={{ width: FEATURED_SIZE }}>
                  <AchievementAddSlot
                    size={FEATURED_SIZE}
                    onClick={() => {
                      if (saving) return;
                      if (featured.length >= MAX_FEATURED_ACHIEVEMENTS) return;
                      setPickerOpen(true);
                    }}
                    reduced={reduced}
                  />
                </div>
              );
            }
            return (
              <div key={achievement.id} className="flex shrink-0 flex-col items-center gap-2" style={{ width: FEATURED_SIZE }}>
                <AchievementTile
                  achievement={achievement}
                  size={FEATURED_SIZE}
                  onClick={() => onSelect?.(achievement)}
                  showRemove={isOwner}
                  onRemove={isOwner && onToggle ? (event) => {
                    event.stopPropagation();
                    if (!saving) void onToggle(achievement.id);
                  } : undefined}
                  reduced={reduced}
                  feature
                  showProgress={false}
                />
                <span className="max-w-full truncate text-center text-[10px] text-[var(--text-muted)]">{achievement.title}</span>
              </div>
            );
          })}
        </div>
      </DestaquesCard>

      {isOwner && pickerOpen && (
        <Modal onClose={() => setPickerOpen(false)}>
          <div className="glass-card w-full max-w-sm overflow-hidden p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg">Escolha uma conquista</h3>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--accent-bg)] hover:text-[var(--accent)]"
              >
                <span aria-hidden>×</span>
              </button>
            </div>
            <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
              {unlocked.map((achievement) => {
                const alreadyFeatured = featuredAchievementIds.includes(achievement.id);
                const colors = CATEGORY_COLORS[achievement.category] ?? { primary: "#71d4ff", bg: "rgba(113,212,255,0.12)" };
                return (
                  <button
                    key={achievement.id}
                    type="button"
                    onClick={async () => {
                      if (!saving && !alreadyFeatured && onToggle && await onToggle(achievement.id)) {
                        setPickerOpen(false);
                      }
                    }}
                    disabled={saving || alreadyFeatured}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                      alreadyFeatured ? "opacity-40" : "hover:bg-white/[0.05]"
                    }`}
                  >
                    <div
                      className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full"
                      style={{ background: `radial-gradient(circle at 30% 30%, ${colors.primary}, ${colors.bg})` }}
                    >
                      <AchievementIcon id={achievement.id} tier={achievement.unlockedTier} size={40} color="#000" fill />
                    </div>
                    <span className="text-[var(--text)]">{achievement.title}</span>
                    {alreadyFeatured && <span className="ml-auto text-[10px] text-[var(--text-faint)]">Já destacada</span>}
                  </button>
                );
              })}
              {unlocked.length === 0 && (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">Nenhuma conquista desbloqueada ainda.</p>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function AchievementsGrid({
  achievements,
  featuredAchievementIds,
  reduced = false,
  onSelect,
}: {
  achievements: AchievementProgress[];
  featuredAchievementIds: string[];
  reduced?: boolean;
  onSelect: (achievement: AchievementProgress) => void;
}) {
  const sorted = [
    ...achievements.filter((achievement) => achievement.unlockedTier > 0),
    ...achievements.filter((achievement) => achievement.unlockedTier === 0),
  ];
  const unlockedCount = sorted.filter((achievement) => achievement.unlockedTier > 0).length;
  const featuredIds = new Set(featuredAchievementIds);

  return (
    <motion.section
      id="conquistas"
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
        <span className="text-xs text-[var(--text-faint)]">{unlockedCount} de {sorted.length} desbloqueadas</span>
      </div>
      {sorted.length === 0 ? (
        <p className="py-6 text-center text-sm text-[var(--text-muted)]">Nenhuma conquista disponível ainda.</p>
      ) : (
        <motion.div
          variants={reduced ? {} : { hidden: {}, visible: { transition: { staggerChildren: 0.05 } } }}
          initial="hidden"
          animate="visible"
          className="relative grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4"
        >
          {sorted.map((achievement) => (
            <motion.div
              key={achievement.id}
              variants={reduced ? {} : { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } } }}
              className="flex flex-col items-center justify-between gap-2"
            >
              <AchievementTile
                achievement={achievement}
                size={GRID_SIZE}
                onClick={() => onSelect(achievement)}
                reduced={reduced}
                feature={featuredIds.has(achievement.id)}
              />
              <span className="line-clamp-2 text-center text-[10px] leading-tight text-[var(--text-secondary)]">{achievement.title}</span>
            </motion.div>
          ))}
        </motion.div>
      )}
    </motion.section>
  );
}
