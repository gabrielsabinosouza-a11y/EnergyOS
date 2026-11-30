"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { AvatarWithFrame } from "@/components/avatar";
import { api } from "@/lib/api-client";
import { auth } from "@/lib/firebase";
import { levelFromXP } from "@/lib/xp-levels";
import { getRank, rankByTier } from "@/lib/ranks";
import { phraseForDate, msUntilLocalMidnight } from "@/lib/sidebar-phrases";
import type { User } from "@/types";
import type { AchievementProgress } from "@/types";

const PROFILE_ROUTE = "/perfil";

/**
 * Rodapé de perfil da sidebar (Part 2).
 *
 * Bloco único clicável → /perfil ("Meu perfil"): avatar + moldura equipada,
 * nome, "Nível {n} · {title}", barra fina de XP + "{xp} XP", hover sutil,
 * focus ring, teclado. Abaixo, frase motivacional diária (não clicável),
 * determinística por dia-local e trocada na meia-noite local.
 */
export function SidebarProfile() {
  const reduced = useReducedMotion() ?? false;
  const [profile, setProfile] = useState<User | null>(null);
  const [firebaseFallback] = useState<{ name: string | null; photo: string | null }>(() => ({
    name: auth?.currentUser?.displayName ?? null,
    photo: auth?.currentUser?.photoURL ?? null,
  }));
  const [totalXP, setTotalXP] = useState<number | null>(null);
  const [achievements, setAchievements] = useState<AchievementProgress[]>([]);
  const [phrase, setPhrase] = useState<string>(() => phraseForDate(new Date()));

  /* dados existentes: perfil + XP + conquistas (reuso da camada api) */
  useEffect(() => {
    let active = true;

    Promise.all([
      api.getProfile().catch(() => null),
      api.getFocusData().catch(() => null),
      api.getAchievements().catch(() => null),
    ]).then(([profileRes, focusRes, achRes]) => {
      if (!active) return;
      if (profileRes?.user) setProfile(profileRes.user);
      if (focusRes?.xp && typeof focusRes.xp.totalXP === "number") setTotalXP(focusRes.xp.totalXP);
      if (achRes?.achievements) setAchievements(achRes.achievements);
    });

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

  const name = (profile?.displayName ?? firebaseFallback.name ?? "Você").trim() || "Você";
  const firstLetter = name.charAt(0).toUpperCase() || "?";
  const photoUrl = profile?.photoUrl ?? firebaseFallback.photo ?? undefined;
  const equippedDecorationId = profile?.equippedDecorationId;

  const xp = totalXP ?? 0;
  const levelInfo = levelFromXP(xp);
  const unlockedCount = achievements.filter((a) => a.unlockedTier > 0).length;
  const totalCount = achievements.length;
  const rankResult = getRank({ level: levelInfo.level, unlockedAchievements: unlockedCount, totalAchievements: totalCount });
  const displayTier = profile?.maxRankTier ? Math.max(rankResult.tier, profile.maxRankTier) : rankResult.tier;
  const title = rankByTier(displayTier).name;
  const progress =
    levelInfo.nextThreshold === null
      ? 100
      : Math.max(0, Math.min(100, Math.round(((xp - levelInfo.thresholdStart) / (levelInfo.nextThreshold - levelInfo.thresholdStart)) * 100)));

  return (
    <div className="mt-auto shrink-0 border-t border-[var(--border-subtle)] pt-3">
      <motion.div whileHover={reduced ? undefined : { y: -1 }} transition={{ duration: 0.15 }}>
        <Link
          href={PROFILE_ROUTE}
          aria-label={`Meu perfil — ${name}, Nível ${levelInfo.level} · ${title}, ${xp} XP`}
          title={`${name} · Nível ${levelInfo.level} · ${title}`}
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
            </span>
            <span className="block truncate text-[11px] text-[var(--text-muted)]">
              Nível {levelInfo.level} · {title}
            </span>
            {/* barra fina de XP + "{xp} XP" */}
            <span className="mt-1.5 flex items-center gap-2">
              <span className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-surface-hover)]" aria-hidden>
                <motion.span
                  className="block h-full rounded-full bg-[var(--orange)]"
                  initial={{ width: 0 }}
                  animate={{ width: `${progress}%` }}
                  transition={reduced ? { duration: 0 } : { duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                />
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--orange)]">{xp.toLocaleString("pt-BR")} XP</span>
            </span>
            <span className="sr-only">Progresso para o próximo nível: {progress}%.</span>
          </span>
        </Link>
      </motion.div>

      {/* frase diária (fora do alvo clicável) */}
      <p className="px-2 pt-2.5 text-[11px] leading-4 text-[var(--text-muted)]">{phrase}</p>
    </div>
  );
}
