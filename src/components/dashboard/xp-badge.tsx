"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ChevronDown, FlaskConical, Loader2, Lock } from "lucide-react";
import { XpIcon, xpLevelImage } from "@/components/xp-icon";
import { PriceButton } from "@/components/price-button";
import { publishCoinBalance } from "@/components/coin-balance-chip";
import { useRewardNotifications } from "@/lib/reward-notification-context";
import { api } from "@/lib/api-client";
import { XP_BOOST_ITEM, XP_BOOST_COST, XP_BOOST_MAX_HELD } from "@/lib/xp-boost";
import { formatRemaining } from "@/components/xp-boost/xp-boost-indicator";
import { levelFromXP } from "@/lib/xp-levels";

interface XPBadgeProps {
  xp: number;
  coins: number;
  boostExpiresAt: string | null;
  /** Atualiza o saldo de moedas no painel após comprar/usar a poção. */
  onCoinsChange: (coins: number) => void;
  /** Atualiza o estado do boost no painel (null = expirou/inativo). */
  onBoostChange: (expiresAt: string | null) => void;
}

export function XPBadge({
  xp,
  coins,
  boostExpiresAt,
  onCoinsChange,
  onBoostChange,
}: XPBadgeProps) {
  const [open, setOpen] = useState(false);
  const [potionQuantity, setPotionQuantity] = useState(0);
  const [maxSlots, setMaxSlots] = useState(XP_BOOST_MAX_HELD);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [processing, setProcessing] = useState<"buy" | "use" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const boostRef = useRef<string | null>(boostExpiresAt);
  const menuRef = useRef<HTMLDivElement>(null);
  const buyLockRef = useRef(false);

  const levelInfo = levelFromXP(xp);
  const boostActive = remainingSeconds > 0;
  const atMaxHeld = potionQuantity >= maxSlots;
  const useDisabled = boostActive || potionQuantity <= 0 || processing === "use";
  const buyDisabled = atMaxHeld || processing === "buy";
  const { notifyReward } = useRewardNotifications();

  const loadData = useCallback(async () => {
    try {
      const data = await api.getXpBoost();
      setPotionQuantity(data.quantity ?? 0);
      setMaxSlots(data.maxSlots ?? XP_BOOST_MAX_HELD);
      const expiresAt = data.boost?.expiresAt ?? null;
      onBoostChange(expiresAt);
      boostRef.current = expiresAt;
      if (expiresAt) {
        setRemainingSeconds(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)));
      } else {
        setRemainingSeconds(0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar os dados da poção.");
    }
  }, [onBoostChange]);

  useEffect(() => {
    if (!open || !boostRef.current) return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((new Date(boostRef.current!).getTime() - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (remaining <= 0) {
        setRemainingSeconds(0);
        onBoostChange(null);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [open, onBoostChange]);

  // Fecha ao clicar fora.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function handleToggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      setError(null);
      loadData();
    }
  }

  async function handleBuy() {
    if (buyLockRef.current || buyDisabled) return;
    if (coins < XP_BOOST_COST) return;
    buyLockRef.current = true;
    setProcessing("buy");
    setError(null);
    try {
      const { balance, quantity } = await api.purchaseXpBoost();
      onCoinsChange(balance);
      publishCoinBalance(balance);
      setPotionQuantity(quantity);
      notifyReward({
        type: "achievement",
        title: "Item comprado",
        subtitle: XP_BOOST_ITEM.name,
        amount: 0,
      });
    } catch (e) {
      const errorMessage = e instanceof Error ? e.message : "Erro ao comprar a poção.";
      setError(errorMessage);
    } finally {
      buyLockRef.current = false;
      setProcessing(null);
    }
  }

  async function handleUse() {
    setProcessing("use");
    setError(null);
    try {
      const { boost, quantity } = await api.activateXpBoost();
      onBoostChange(boost.expiresAt);
      boostRef.current = boost.expiresAt;
      setRemainingSeconds(Math.max(0, Math.floor((new Date(boost.expiresAt).getTime() - Date.now()) / 1000)));
      setPotionQuantity(quantity);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao usar a poção.");
    } finally {
      setProcessing(null);
    }
  }

  const progress =
    levelInfo.nextThreshold === null
      ? 100
      : Math.min(
          100,
          Math.round(((xp - levelInfo.thresholdStart) / (levelInfo.nextThreshold - levelInfo.thresholdStart)) * 100),
        );

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Abra o menu de XP e níveis"
        className="flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-3 py-1.5 transition hover:border-[var(--border)] hover:bg-[var(--bg-surface)]"
      >
        <XpIcon size={14} />
        <span className="font-mono text-xs font-medium text-[#ffb86b]">{xp} XP</span>
        <span className="text-[var(--text-faint)]">·</span>
        <span className="text-xs text-[var(--text-muted)]">Nv. {levelInfo.label}</span>
        <ChevronDown size={12} className={`text-[var(--text-faint)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--bg-primary)] p-4 shadow-2xl shadow-black/50"
          >
            {/* Cabecalho: XP + Nível + progresso */}
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display flex items-center gap-1.5 text-base font-semibold text-[#ffb86b]">
                  <XpIcon size={16} /> {xp} XP
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Nível {levelInfo.label}{" "}
                  {levelInfo.nextThreshold !== null
                    ? `· faltam ${(levelInfo.nextThreshold - xp).toLocaleString("pt-BR")} XP`
                    : "· nível máximo"}
                </p>
              </div>
              <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[#ffb86b]/30 bg-[#ffb86b]/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={xpLevelImage(levelInfo.level)}
                  alt={`Nível ${levelInfo.label}`}
                  className="h-full w-full object-cover"
                />
              </div>
            </div>

            <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-hover)]">
              <motion.div
                className="h-full rounded-full bg-[#ffb86b]"
                initial={{ width: 0 }}
                animate={{ width: `${progress}%` }}
                transition={{ duration: 0.5, ease: "easeOut" }}
              />
            </div>

            {/* Boost ativo */}
            {boostActive ? (
              <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-[#b69cff]/40 bg-[#b69cff]/10 px-3 py-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#b69cff]">
                  <XpIcon size={12} variant="double" /> 2x XP ativo
                </span>
                <span className="font-mono text-[10px] text-[#b69cff]/80">
                  {formatRemaining(remainingSeconds)}
                </span>
              </div>
            ) : (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-3 py-2 text-xs leading-5 text-[var(--text-faint)]">
                <XpIcon size={12} variant="double" className="mt-1 shrink-0" />
                <span>Sem boost ativo · ative ou compre uma poção</span>
              </div>
            )}

            {error && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-3 flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300"
              >
                <AlertCircle size={12} /> {error}
              </motion.p>
            )}

            {/* Estoque */}
            <div className="mb-3 flex items-start gap-2 text-xs leading-5 text-[var(--text-secondary)]">
              <FlaskConical size={13} className="mt-1 shrink-0 text-[#b69cff]" />
              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                <span>Você possui:</span>
                <strong className="text-[#b69cff]">{potionQuantity} / {maxSlots}</strong>
                <span className="text-[var(--text-faint)]">· {XP_BOOST_ITEM.price} moedas cada</span>
              </div>
            </div>

            {/* Acoes */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleUse}
                disabled={useDisabled}
                title={boostActive ? "Poção já ativa" : undefined}
                className="flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#b69cff]/20 px-2 py-2 text-xs font-semibold text-[#b69cff] transition hover:bg-[#b69cff]/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {processing === "use" ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : boostActive ? (
                  "Poção ativa"
                ) : (
                  <><XpIcon size={13} variant="double" /> Usar poção</>
                )}
              </button>

              {atMaxHeld ? (
                <span className="flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.03] px-2 py-2 text-xs font-semibold text-[var(--text-faint)]">
                  <Lock size={12} /> Cheio
                </span>
              ) : (
                <PriceButton
                  price={XP_BOOST_COST}
                  state={
                    processing === "buy"
                      ? "loading"
                      : coins < XP_BOOST_COST
                        ? "unaffordable"
                        : "affordable"
                  }
                  onClick={handleBuy}
                  itemName={XP_BOOST_ITEM.name}
                  balance={coins}
                  disabled={!!processing}
                  className="min-w-0"
                />
              )}
            </div>
            {!atMaxHeld && coins < XP_BOOST_COST && (
              <p className="mt-2 text-[11px] leading-4 text-[var(--text-faint)]">
                Moedas insuficientes para comprar uma poção.
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}