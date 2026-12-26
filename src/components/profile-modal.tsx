"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import { X, Timer } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { api } from "@/lib/api-client";
import { streakIconSource } from "@/lib/energy-assets";
import type { PublicProfile } from "@/types";
import { Modal } from "@/components/modal";
import { Avatar } from "@/components/avatar";
import { ProfileBanner } from "@/components/profile-banner";
import { AchievementBadge, Top1GlobalBadge } from "@/lib/achievement-ui";
import { PremiumBadge } from "@/components/premium-badge";
import { ProfileRoleBadge } from "@/components/profile/role-badge";
import { formatFocusMinutes } from "@/lib/profile-format";
import { useProfile } from "@/lib/profile-context";

interface ProfileModalProps {
  profileId: string;
  onClose: () => void;
}

export function ProfileModal({ profileId, onClose }: ProfileModalProps) {
  const {
    profileId: currentProfileId,
    displayName: currentDisplayName,
    photoUrl: currentPhotoUrl,
    equippedDecorationId: currentEquippedDecorationId,
  } = useProfile();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reduced = useReducedMotion();
  // Guard against React Strict Mode double-mount firing two identical fetches.
  const fetchingRef = useRef(false);

  const containerV: Variants = {
    hidden: {},
    show: { transition: { staggerChildren: 0.07, delayChildren: 0.06 } },
  };
  const bannerV: Variants = {
    hidden: { opacity: 0, scale: reduced ? 1 : 1.04 },
    show: { opacity: 1, scale: 1, transition: { duration: 0.4, ease: "easeOut" } },
  };
  const fadeUp: Variants = {
    hidden: { opacity: 0, y: reduced ? 0 : 10 },
    show: { opacity: 1, y: 0, transition: { duration: 0.3, ease: "easeOut" } },
  };

  useEffect(() => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    let active = true;
    api.getPublicProfile(profileId)
      .then((r) => { if (active) setProfile(r.profile); })
      .catch((err) => {
        if (!active) return;
        // Distinguish 404 (user truly not found) from 500 (server error)
        if (err?.status === 404) {
          setError("Perfil não encontrado.");
        } else {
          setError("Não foi possível carregar o perfil. Tente novamente.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profileId]);

  const hasBanner = profile?.hasCustomBanner === true;
  const isOwnProfile = Boolean(profile && currentProfileId && profile.id === currentProfileId);

  return (
    <Modal onClose={onClose}>
      <div className="glass-card relative w-full max-w-md overflow-hidden">
        <button
          onClick={onClose}
          className={`absolute right-3 top-3 z-10 rounded-lg p-1.5 transition ${
            hasBanner
              ? "bg-black/30 text-white backdrop-blur-sm hover:bg-black/50 hover:text-white"
              : "text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          <X size={16} />
        </button>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
          </div>
        ) : error ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">{error}</p>
        ) : !profile ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">Perfil não encontrado.</p>
        ) : (
          <motion.div initial="hidden" animate="show" variants={containerV}>
            {hasBanner && (
              <motion.div variants={bannerV} className="relative z-0">
                <ProfileBanner
                  imageUrl={profile.bannerImageUrl}
                  alt={`Banner de ${isOwnProfile ? (currentDisplayName ?? profile.displayName) : profile.displayName}`}
                />
              </motion.div>
            )}
            <div className={`relative z-[1] p-6 ${hasBanner ? "pt-0" : ""}`}>
              {/* Avatar + name */}
              <motion.div
                variants={fadeUp}
                className={`flex items-center gap-4 ${hasBanner ? "-mt-6" : ""} mb-6`}
              >
                <div className="shrink-0 rounded-full bg-[var(--bg-primary)] p-[3px] shadow-lg ring-1 ring-[var(--border-subtle)]">
                  <Avatar
                    photoUrl={(isOwnProfile ? currentPhotoUrl ?? profile.photoUrl : profile.photoUrl)}
                    name={isOwnProfile ? (currentDisplayName ?? profile.displayName) : profile.displayName}
                    size={56}
                    equippedDecorationId={isOwnProfile ? (currentEquippedDecorationId ?? profile.equippedDecorationId) : profile.equippedDecorationId}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-lg tracking-tight">{isOwnProfile ? (currentDisplayName ?? profile.displayName) : profile.displayName}</h3>
                    {(profile.timesTop1Global ?? 0) > 0 && (
                      <Top1GlobalBadge count={profile.timesTop1Global ?? 0} compact />
                    )}
                    {profile.isPremium && <PremiumBadge />}
                    <ProfileRoleBadge role={profile.role} username={profile.username} />
                  </div>
                  {profile.username && (
                    <p className="text-xs text-[var(--text-faint)]">@{profile.username}</p>
                  )}
                  {profile.isPremium && profile.bio?.trim() && (
                    <p className="mt-2 whitespace-pre-line text-xs text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                      {profile.bio.trim()}
                    </p>
                  )}
                </div>
              </motion.div>

              {/* Stats row */}
              <motion.div variants={fadeUp} className="grid grid-cols-3 gap-2 mb-6">
                <div className="rounded-xl bg-[var(--bg-surface-hover)] p-3 text-center">
                  <div className="flex items-center justify-center gap-1 text-[var(--orange)]">
                    <Image src={streakIconSource(profile.currentStreak)} alt="streak" width={13} height={13} style={{ objectFit: "contain" }} unoptimized />
                    <span className="font-mono font-bold text-sm">{profile.currentStreak}</span>
                  </div>
                  <p className="text-[9px] text-[var(--text-faint)] mt-0.5">streak</p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface-hover)] p-3 text-center">
                  <div className="flex items-center justify-center gap-1 text-[var(--accent)]">
                    <Timer size={13} />
                    <span className="font-mono font-bold text-sm">{formatFocusMinutes(profile.lifetimeFocusMinutes)}</span>
                  </div>
                  <p className="text-[9px] text-[var(--text-faint)] mt-0.5">foco na vida</p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface-hover)] p-3 text-center">
                  <div className="flex items-center justify-center gap-1 text-[var(--orange)]">
                    <Image src={streakIconSource(profile.longestStreak)} alt="streak" width={13} height={13} style={{ objectFit: "contain" }} unoptimized />
                    <span className="font-mono font-bold text-sm">{profile.longestStreak}</span>
                  </div>
                  <p className="text-[9px] text-[var(--text-faint)] mt-0.5">recorde</p>
                </div>
              </motion.div>

              {/* Featured achievements */}
              {profile.featuredAchievements.length > 0 && (
                <motion.div variants={fadeUp}>
                  <p className="text-[10px] uppercase tracking-widest text-[var(--text-faint)] mb-3">Conquistas em destaque</p>
                  <div className="flex gap-3 flex-nowrap">
                    {profile.featuredAchievements.map((ach) => (
                      <div key={ach.id} className="flex flex-col items-center gap-1">
                        <AchievementBadge achievement={ach} size={40} />
                        <span className="text-[9px] text-[var(--text-faint)] max-w-[48px] text-center leading-tight">{ach.title}</span>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* View full profile */}
              <motion.div variants={fadeUp}>
                <Link
                  href={`/perfil/${profile.id}`}
                  onClick={onClose}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-bg)]/70"
                >
                  Ver perfil completo
                  <span aria-hidden>→</span>
                </Link>
              </motion.div>
            </div>
          </motion.div>
        )}
      </div>
    </Modal>
  );
}