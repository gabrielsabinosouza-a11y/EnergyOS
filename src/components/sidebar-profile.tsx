"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { AvatarWithFrame } from "@/components/avatar";
import { api } from "@/lib/api-client";
import { levelFromXP } from "@/lib/xp-levels";
import { LevelBadge } from "@/components/level-badge";
import { PremiumBadge } from "@/components/premium-badge";
import { XpProgressBar } from "@/components/xp-progress-bar";
import { rankByTier, rankForLevel } from "@/lib/ranks";
import { phraseForDate, msUntilLocalMidnight } from "@/lib/sidebar-phrases";
import { useLanguage } from "@/lib/language-context";
import { useProfile } from "@/lib/profile-context";

const PROFILE_ROUTE = "/perfil";

function SidebarProfileSkeleton() {
  return (
    <div
      className="mt-auto shrink-0 border-t border-[var(--border-subtle)] pt-3"
      data-testid="sidebar-profile-skeleton"
      aria-busy="true"
      aria-label="Carregando perfil"
    >
      <div className="flex w-full items-center gap-3 rounded-xl p-2">
        <span className="h-[38px] w-[38px] shrink-0 animate-pulse rounded-full bg-[var(--bg-surface-hover)]" />
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="block h-3.5 w-24 animate-pulse rounded bg-[var(--bg-surface-hover)]" />
          <span className="block h-2.5 w-28 animate-pulse rounded bg-[var(--bg-surface-hover)]" />
          <span className="block h-1.5 w-full animate-pulse rounded bg-[var(--bg-surface-hover)]" />
        </span>
      </div>
    </div>
  );
}

/**
 * Rodapé de perfil da sidebar (Part 2).
 *
 * Bloco único clicável → /perfil ("Meu perfil"): avatar + moldura equipada,
 * nome, "Nível {n} · {title}", barra fina de XP + "{xp} XP", hover sutil,
 * focus ring, teclado. Abaixo, frase motivacional diária (não clicável),
 * determinística por dia-local e trocada na meia-noite local.
 *
 * Os dados vêm do ProfileProvider (perfil do banco, com cache por uid): nunca
 * usa Firebase como foto principal nem placeholders "Nível 1 / 0 XP" enquanto
 * o perfil carrega.
 */
export function SidebarProfile() {
  const reduced = useReducedMotion() ?? false;
  const { t } = useLanguage();
  const {
    displayName,
    photoUrl,
    equippedDecorationId,
    isPremium,
    totalXP,
    loading,
  } = useProfile();
  const [showPremiumBadgePref, setShowPremiumBadgePref] = useState(true);
  const [phrase, setPhrase] = useState("");

  useEffect(() => {
    let active = true;
    api.getSettings()
      .then((settingsRes) => {
        if (active && settingsRes) setShowPremiumBadgePref(settingsRes.showPremiumBadge !== false);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  /* frase troca na meia-noite local sem reload */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const now = new Date();
      setPhrase(phraseForDate(now));
      timer = setTimeout(schedule, msUntilLocalMidnight(now) + 50);
    }
    schedule();
    // re-sincroniza quando a aba volta ao foco (fuso/dia podem ter mudado)
    const onVisible = () => { if (document.visibilityState === "visible") { clearTimeout(timer); schedule(); } };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  if (loading) {
    return <SidebarProfileSkeleton />;
  }

  const name = (displayName ?? "").trim() || t("profile.you", "Você");
  const firstLetter = name.charAt(0).toUpperCase() || "?";
  const xp = totalXP;
  const levelInfo = xp !== null ? levelFromXP(xp) : null;
  const hasXp = xp !== null && levelInfo !== null;
  // título por faixa de nível, reutilizando os ranks existentes (@/lib/ranks)
  const title = levelInfo ? rankByTier(rankForLevel(levelInfo.level)).name : null;
  const progress =
    hasXp && levelInfo
      ? levelInfo.nextThreshold === null
        ? 100
        : Math.max(0, Math.min(100, Math.round(((xp - levelInfo.thresholdStart) / (levelInfo.nextThreshold - levelInfo.thresholdStart)) * 100)))
      : 0;
  const ariaLabel = hasXp && title
    ? `Meu perfil — ${name}, Nível ${levelInfo.level} · ${title}, ${xp.toLocaleString("pt-BR")} XP`
    : `Meu perfil — ${name}`;
  const linkTitle = hasXp && title
    ? `${name} · Nível ${levelInfo.level} · ${title}`
    : name;

  return (
    <div className="mt-auto shrink-0 border-t border-[var(--border-subtle)] pt-3">
      <motion.div whileHover={reduced ? undefined : { y: -1 }} transition={{ duration: 0.15 }}>
        <Link
          href={PROFILE_ROUTE}
          aria-label={ariaLabel}
          title={linkTitle}
          className="group flex w-full items-center gap-3 rounded-xl border border-transparent p-2 transition-colors hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]"
        >
          {/* avatar + moldura (mesmo componente do perfil); fallback: 1ª letra */}
          <span className="relative shrink-0 overflow-visible">
            <AvatarWithFrame
              photoUrl={photoUrl}
              name={name}
              size={38}
              equippedDecorationId={equippedDecorationId}
              initials={firstLetter}
            />
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-[var(--text)]" title={name}>
              {name}
              {isPremium && showPremiumBadgePref && (
                <PremiumBadge compact className="ml-1.5 align-middle" />
              )}
            </span>
            {hasXp && levelInfo && title ? (
              <>
                <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <LevelBadge level={levelInfo.level} size="xs" glow={false} />
                  <span className="truncate">{t("profile.level", "Nível")} {levelInfo.level} · {title}</span>
                </span>
                <span className="mt-1.5 flex items-center gap-2">
                  <XpProgressBar totalXP={xp} variant="sidebar" className="min-w-0 flex-1" />
                  <span className="shrink-0 font-mono text-[10px] text-[var(--orange)]">{xp.toLocaleString("pt-BR")} XP</span>
                </span>
                <span className="sr-only">{t("profile.progressToNextLevel", "Progresso para o próximo nível:")} {progress}%.</span>
              </>
            ) : (
              <span className="mt-1 block space-y-1.5" aria-hidden>
                <span className="block h-2.5 w-28 animate-pulse rounded bg-[var(--bg-surface-hover)]" />
                <span className="block h-1.5 w-full animate-pulse rounded bg-[var(--bg-surface-hover)]" />
              </span>
            )}
          </span>
        </Link>
      </motion.div>

      {/* frase diária (fora do alvo clicável) */}
      <p className="px-2 pt-2.5 text-[11px] leading-4 text-[var(--text-muted)]">{phrase}</p>
    </div>
  );
}
