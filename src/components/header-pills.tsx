"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { CoinIcon } from "@/components/coin-icon";
import { PremiumIcon } from "@/components/premium-icon";
import { XpIcon, xpLevelImage } from "@/components/xp-icon";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { api } from "@/lib/api-client";
import { SPRING } from "@/lib/design-tokens";
import { useRouter } from "next/navigation";
import { levelFromXP } from "@/lib/xp-levels";
import { NotificationCenter } from "./notification-center";

export const COIN_BALANCE_EVENT = "energyos:coin-balance";
export const XP_BALANCE_EVENT = "energyos:xp-balance";
const HEADER_POPOVER_OPEN_EVENT = "energyos:header-popover-open";

export function publishCoinBalance(balance: number): void {
  window.dispatchEvent(new CustomEvent(COIN_BALANCE_EVENT, { detail: { balance } }));
}

export function publishXpBalance(xp: number): void {
  window.dispatchEvent(new CustomEvent(XP_BALANCE_EVENT, { detail: { xp } }));
}

interface HeaderPillsProps {
  coins: number | null;
  xp: number | null;
  onCoinsChange?: (coins: number) => void;
  onXpChange?: (xp: number) => void;
  onBoostChange?: (expiresAt: string | null) => void;
  boostExpiresAt?: string | null;
}

export function HeaderPills({
  coins,
  xp,
  onCoinsChange,
  onXpChange,
  onBoostChange,
  boostExpiresAt,
}: HeaderPillsProps) {
  const navigate = useRouter();
  const reduced = useReducedMotion();
  const [xpOpen, setXpOpen] = useState(false);
  const [isPremium, setIsPremium] = useState<boolean | null>(null);
  const [coinPulse, setCoinPulse] = useState(0);
  const [xpPulse, setXpPulse] = useState(0);
  const coinPulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const xpPulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const levelInfo = xp ? levelFromXP(xp) : null;

  // Chip de upgrade: só aparece para usuários free (premium não precisa).
  useEffect(() => {
    let active = true;
    api.getPremiumStatus()
      .then((s) => active && setIsPremium(s.entitlements.isPremium))
      .catch(() => active && setIsPremium(null));
    return () => { active = false; };
  }, []);

  // Listen for coin balance updates
  useEffect(() => {
    const onBalance = (e: Event) => {
      const next = (e as CustomEvent<{ balance?: number }>).detail?.balance;
      if (typeof next === "number" && onCoinsChange) {
        onCoinsChange(next);
        setCoinPulse((p) => p + 1);
        if (coinPulseTimer.current) clearTimeout(coinPulseTimer.current);
        coinPulseTimer.current = setTimeout(() => setCoinPulse(0), 700);
      }
    };
    window.addEventListener(COIN_BALANCE_EVENT, onBalance);
    return () => {
      window.removeEventListener(COIN_BALANCE_EVENT, onBalance);
      if (coinPulseTimer.current) clearTimeout(coinPulseTimer.current);
    };
  }, [onCoinsChange]);

  useEffect(() => {
    const closeXp = () => setXpOpen(false);
    window.addEventListener(HEADER_POPOVER_OPEN_EVENT, closeXp);
    return () => window.removeEventListener(HEADER_POPOVER_OPEN_EVENT, closeXp);
  }, []);

  // Listen for XP balance updates
  useEffect(() => {
    const onXpBalance = (e: Event) => {
      const next = (e as CustomEvent<{ xp?: number }>).detail?.xp;
      if (typeof next === "number" && onXpChange) {
        onXpChange(next);
        setXpPulse((p) => p + 1);
        if (xpPulseTimer.current) clearTimeout(xpPulseTimer.current);
        xpPulseTimer.current = setTimeout(() => setXpPulse(0), 700);
      }
    };
    window.addEventListener(XP_BALANCE_EVENT, onXpBalance);
    return () => {
      window.removeEventListener(XP_BALANCE_EVENT, onXpBalance);
      if (xpPulseTimer.current) clearTimeout(xpPulseTimer.current);
    };
  }, [onXpChange]);

  // Close XP menu when clicking outside
  useEffect(() => {
    if (!xpOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setXpOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [xpOpen]);

  const handleCoinClick = () => {
    navigate.push("/loja");
  };

  return (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      {/* Coin Pill */}
      {coins !== null && (
        <motion.button
          initial={{ opacity: 0, y: -8, scale: 0.9 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: coinPulse > 0 ? [1, 1.14, 1] : 1,
          }}
          transition={
            coinPulse > 0
              ? { type: "tween", duration: 0.5, ease: "easeInOut" }
              : SPRING.smooth
          }
          whileHover={{
            scale: 1.04,
            boxShadow: "0 0 24px -4px rgba(255,184,107,.55)",
            borderColor: "rgba(255,184,107,.4)",
          }}
          whileTap={{ scale: 0.97 }}
          onClick={handleCoinClick}
          className="flex items-center gap-1.5 rounded-full border border-[#ffb86b]/30 bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)] px-3 py-1.5 shadow-lg backdrop-blur-md transition hover:border-[#ffb86b]/50"
          style={{
            boxShadow:
              coinPulse > 0
                ? "0 0 24px -4px rgba(255,184,107,.55)"
                : undefined,
          }}
          aria-label="Ir para a loja"
          title="Abrir loja"
          role="button"
          tabIndex={0}
        >
          <CoinIcon size={16} className="transition-transform duration-200" />
          <AnimatedNumber
            value={coins}
            className="font-mono text-sm font-bold tabular-nums text-[#ffb86b]"
          />
        </motion.button>
      )}

      {/* XP Pill */}
      {xp !== null && levelInfo && (
        <div ref={menuRef} className="relative">
          <motion.button
            initial={{ opacity: 0, y: -8, scale: 0.9 }}
            animate={{
              opacity: 1,
              y: 0,
              scale: xpPulse > 0 ? [1, 1.14, 1] : 1,
            }}
            transition={
              xpPulse > 0
                ? { type: "tween", duration: 0.5, ease: "easeInOut" }
                : SPRING.smooth
            }
            whileHover={{
              scale: 1.04,
              boxShadow: "0 0 24px -4px rgba(182,156,255,.55)",
              borderColor: "rgba(182,156,255,.4)",
            }}
            whileTap={{ scale: 0.97 }}
            onClick={() => {
              window.dispatchEvent(new Event(HEADER_POPOVER_OPEN_EVENT));
              setXpOpen(!xpOpen);
            }}
            className="flex items-center gap-1.5 rounded-full border border-[#b69cff]/30 bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)] px-3 py-1.5 shadow-lg backdrop-blur-md transition hover:border-[#b69cff]/50"
            style={{
              boxShadow:
                xpPulse > 0
                  ? "0 0 24px -4px rgba(182,156,255,.55)"
                  : undefined,
            }}
            aria-label="Abrir menu de XP e níveis"
            title="Abrir menu de XP"
            role="button"
            tabIndex={0}
          >
            <XpIcon size={14} />
            <AnimatedNumber
              value={xp}
              className="font-mono text-sm font-bold tabular-nums text-[#b69cff]"
            />
            <span className="text-[var(--text-faint)] text-xs">·</span>
            <span className="text-xs text-[var(--text-muted)]">Nv. {levelInfo.label}</span>
            <ChevronDown
              size={12}
              className={`text-[var(--text-faint)] transition-transform ${
                xpOpen ? "rotate-180" : ""
              }`}
            />
          </motion.button>

          {/* XP Dropdown Menu */}
          <AnimatePresence>
            {xpOpen && (
              <motion.div
                role="menu"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--bg-primary)] p-4 shadow-2xl shadow-black/50"
              >
                {/* Header: XP + Level + Progress */}
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display flex items-center gap-1.5 text-base font-semibold text-[#b69cff]">
                      <XpIcon size={16} /> {xp.toLocaleString("pt-BR")} XP
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Nível {levelInfo.label}{" "}
                      {levelInfo.nextThreshold !== null
                        ? `· faltam ${(levelInfo.nextThreshold - xp).toLocaleString(
                            "pt-BR",
                          )} XP`
                        : "· nível máximo"}
                    </p>
                  </div>
                  <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[#b69cff]/30 bg-[#b69cff]/10">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={xpLevelImage(levelInfo.level)}
                      alt={`Nível ${levelInfo.label}`}
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>

                {/* Progress bar */}
                <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-hover)]">
                  <motion.div
                    className="h-full rounded-full bg-[#b69cff]"
                    initial={{ width: 0 }}
                    animate={{
                      width: `${
                        levelInfo.nextThreshold === null
                          ? 100
                          : Math.min(
                              100,
                              Math.round(
                                ((xp - levelInfo.thresholdStart) /
                                  (levelInfo.nextThreshold -
                                    levelInfo.thresholdStart)) *
                                  100,
                              ),
                            )
                      }%`,
                    }}
                    transition={{ duration: 0.5, ease: "easeOut" }}
                  />
                </div>

                <p className="text-xs text-[var(--text-muted)]">
                  Ganhe XP completando hábitos, missões e sessões de foco.
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
      {isPremium === false && (
        <Link
          href="/premium"
          className="flex items-center gap-1.5 rounded-full border border-violet-400/40 bg-gradient-to-r from-violet-500/20 to-cyan-400/15 px-3 py-1.5 text-xs font-bold text-violet-200 shadow-[0_0_16px_rgba(139,92,246,.35)] backdrop-blur-md transition hover:scale-[1.04] hover:border-violet-300/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          aria-label="Conhecer o EnergyOS Premium"
          title="Conhecer o Premium"
        >
          <PremiumIcon size={16} alt="" />
          Premium
        </Link>
      )}
      <NotificationCenter />
    </div>
  );
}
