"use client";

/**
 * Círculos laterais do calendário circular de sequência.
 * - Esquerda: streak atual (com contagem animada) e recorde — toque alterna.
 * - Direita: escudos disponíveis; abre a UI de compra radial no lugar.
 */

import { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import { Loader2, Lock, Plus, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { api } from "@/lib/api-client";
import { MAX_SHIELDS, SHIELD_COST } from "@/lib/streak-shields";
import { SHIELD_SLOTS_PREMIUM } from "@/config/premium";
import { CoinIcon } from "@/components/coin-icon";
import { PremiumIcon } from "@/components/premium-icon";
import { STREAK_SAVED_IMAGE } from "@/components/streak-icon";

const SIDE_RING_SIZE = 200;

/* ─────────────────────────── Círculo de streak ─────────────────────────── */

export function StreakSideCircle({ current, best }: { current: number; best: number }) {
  const reduced = useReducedMotion() ?? false;
  const [showBest, setShowBest] = useState(false);
  const count = useMotionValue(0);
  const rounded = useTransform(count, (v) => Math.round(v).toLocaleString("pt-BR"));

  useEffect(() => {
    const controls = animate(count, showBest ? best : current, {
      duration: reduced ? 0 : 0.8,
      ease: "easeOut",
    });
    return () => controls.stop();
  }, [showBest, best, current, reduced, count]);

  return (
    <button
      type="button"
      onClick={() => setShowBest((v) => !v)}
      aria-pressed={showBest}
      aria-label={
        showBest
          ? `Recorde de sequência: ${best} dias. Alternar para sequência atual`
          : `Sequência atual: ${current} dias. Alternar para recorde`
      }
      className="relative flex flex-col items-center justify-center rounded-full text-center outline-none transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95"
      style={{
        width: SIDE_RING_SIZE,
        height: SIDE_RING_SIZE,
        backgroundColor: "#202020",
        boxShadow: "0px 2px 2px #000, inset 0 1px 0 rgba(255,255,255,.06)",
      }}
    >
      <AnimatePresence mode="wait" initial={false}>
        {showBest ? (
          <motion.span
            key="best"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: reduced ? 0 : 0.25 }}
            className="flex flex-col items-center"
          >
            <Image
              src="/streak/streak_alive.png"
              alt=""
              width={44}
              height={44}
              unoptimized
              className="object-contain"
              draggable={false}
            />
            <motion.span className="font-display text-4xl font-bold leading-none text-[var(--text)]">
              {best}
            </motion.span>
            <span className="mt-1 text-[11px] font-medium uppercase tracking-widest text-[var(--text-muted)]">
              Recorde
            </span>
          </motion.span>
        ) : (
          <motion.span
            key="current"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: reduced ? 0 : 0.25 }}
            className="flex flex-col items-center"
          >
            <Image
              src={STREAK_SAVED_IMAGE}
              alt=""
              width={44}
              height={44}
              unoptimized
              className="object-contain"
              draggable={false}
            />
            <motion.span className="font-display text-4xl font-bold leading-none text-[var(--text)]">
              {rounded}
            </motion.span>
            <span className="mt-1 text-[11px] font-medium uppercase tracking-widest text-[var(--text-muted)]">
              {current === 1 ? "dia" : "dias"}
            </span>
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}

/* ─────────────────────────── Círculo de escudos ─────────────────────────── */

export function ShieldSideCircle({
  shieldCount,
  maxSlots = MAX_SHIELDS,
  onOpen,
}: {
  shieldCount: number;
  maxSlots?: number;
  onOpen: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      whileHover={reduced ? undefined : { scale: 1.03 }}
      whileTap={reduced ? undefined : { scale: 0.95 }}
      aria-label={`Escudos de streak: ${shieldCount} de ${maxSlots}. Abrir loja de escudos`}
      className="relative flex flex-col items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      style={{
        width: SIDE_RING_SIZE,
        height: SIDE_RING_SIZE,
        backgroundColor: "#202020",
        boxShadow: "0px 2px 2px #000, inset 0 1px 0 rgba(255,255,255,.06)",
      }}
    >
      <motion.span
        animate={reduced ? undefined : { y: [0, -6, 0] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
        className="flex items-center justify-center"
      >
        <Image
          src="/streak/shield_for_right_circle.png"
          alt=""
          width={72}
          height={72}
          unoptimized
          className="object-contain drop-shadow-[0_0_14px_rgba(59,130,246,0.55)]"
          draggable={false}
        />
      </motion.span>
      <span className="mt-2 font-display text-lg font-bold text-[var(--text)]">
        {shieldCount}/{maxSlots}
      </span>
      <span className="text-[10px] font-medium uppercase tracking-widest text-[var(--text-muted)]">
        escudos
      </span>
    </motion.button>
  );
}

type PurchasePhase = "idle" | "confirm" | "loading" | "success";

/** Total de slots exibidos: o plano Premium comporta 5 escudos. */
const TOTAL_SHIELD_SLOTS = SHIELD_SLOTS_PREMIUM;
const SLOT_TILE = 72;

export function ShieldPurchasePanel({
  open,
  onClose,
  shieldCount,
  maxSlots,
  coinBalance,
  onPurchased,
}: {
  open: boolean;
  onClose: () => void;
  shieldCount: number;
  /** Teto do plano do usuário (3 grátis, 5 Premium) — vem de /api/premium. */
  maxSlots: number;
  coinBalance: number;
  onPurchased: (balance: number, shieldCount: number) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const [phase, setPhase] = useState<PurchasePhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  // Esc fecha SÓ o painel de compra (captura antes do handler do Modal).
  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      handleClose();
    };
    window.addEventListener("keydown", onKey, true);
    // Foco inicial no painel.
    const timer = requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const atMax = shieldCount >= maxSlots;
  const affordable = coinBalance >= SHIELD_COST;
  const busy = phase === "loading";

  function handleClose() {
    if (busy) return;
    onClose();
    restoreFocusRef.current?.focus();
  }

  async function purchase() {
    if (busy || atMax) return;
    if (!affordable) {
      setError("Moedas insuficientes.");
      setShakeKey((k) => k + 1);
      return;
    }
    setError(null);
    setPhase("loading");
    try {
      const result = await api.purchaseShield();
      onPurchased(result.balance, result.shieldCount);
      setPhase("success");
      if (!reduced) {
        setTimeout(() => setPhase("idle"), 1400);
      } else {
        setPhase("idle");
      }
    } catch (err) {
      setPhase("idle");
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Não foi possível comprar o escudo. Tente novamente.",
      );
      setShakeKey((k) => k + 1);
    }
  }

  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center rounded-2xl bg-black/55"
      style={{ backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" }}
      onClick={handleClose}
      role="presentation"
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Loja de escudos de streak"
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.7, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.7, y: 24 }}
        transition={{ type: "spring", stiffness: 320, damping: 26 }}
        className="relative flex flex-col items-center overflow-visible rounded-2xl border border-white/10 px-6 pb-4 pt-4"
        style={{
          background:
            "linear-gradient(158deg, rgba(23,44,74,.92) 0%, rgba(10,22,40,.94) 48%, rgba(6,14,26,.96) 100%)",
          boxShadow:
            "0 34px 90px -24px rgba(0,0,0,.8), 0 0 70px -30px rgba(113,212,255,.45), inset 0 1px 0 rgba(255,255,255,.14)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Borda LED superior */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
          style={{ background: "linear-gradient(90deg, transparent, rgba(74,222,128,.8), transparent)" }}
        />
        <div className="mb-2 flex w-full items-center justify-between">
          <span className="eyebrow" style={{ color: "#4ade80" }}>
            ESCUDOS DE STREAK
          </span>
          <button
            type="button"
            onClick={handleClose}
            className="icon-button small"
            aria-label="Fechar loja de escudos"
          >
            <X size={14} />
          </button>
        </div>

        {/* Saldo + contador acima dos slots */}
        <div className="mb-3 flex w-full items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            Saldo
            <CoinIcon size={16} />
            <motion.span
              key={shakeKey}
              className="font-display text-base font-bold text-[#ffd76b]"
              animate={shakeKey > 0 && !reduced ? { x: [0, -6, 6, -4, 4, 0] } : undefined}
              transition={{ duration: 0.4 }}
            >
              {coinBalance.toLocaleString("pt-BR")}
            </motion.span>
          </span>
          <span className="text-xs font-semibold text-[var(--text)]">
            {shieldCount}/{maxSlots} escudos
          </span>
        </div>

        {/* Slots: 5 iguais, quebra natural 3+2 em telas pequenas */}
        <div
          className="flex flex-wrap items-center justify-center gap-2.5"
          role="list"
          aria-label={`Escudos de streak: ${shieldCount} de ${maxSlots}`}
        >
          {Array.from({ length: TOTAL_SHIELD_SLOTS }, (_, i) => {
            const owned = i < shieldCount;
            const locked = !owned && i >= maxSlots;
            const justFilled = phase === "success" && i === shieldCount - 1;
            return (
              <div key={i} role="listitem" className="flex flex-col items-center gap-1">
                {owned ? (
                  <motion.div
                    key={justFilled ? `filled-${shieldCount}` : `owned-${i}`}
                    className="flex items-center justify-center rounded-2xl"
                    style={{
                      width: SLOT_TILE,
                      height: SLOT_TILE,
                      background: "rgba(74,222,128,.12)",
                      border: "1px solid rgba(74,222,128,.35)",
                      boxShadow: "0 0 24px -4px rgba(74,222,128,.55)",
                    }}
                    initial={reduced ? false : { opacity: 0, scale: 0.5 }}
                    animate={{ opacity: 1, scale: 1, ...(justFilled && !reduced ? { scale: [1.35, 0.95, 1] } : {}) }}
                    transition={justFilled && !reduced ? { duration: 0.5 } : { type: "spring", stiffness: 300, damping: 22 }}
                    role="img"
                    aria-label={`Escudo ${i + 1} adquirido`}
                  >
                    <Image
                      src="/streak/shield_for_right_circle.png"
                      alt=""
                      width={46}
                      height={46}
                      unoptimized
                      className="object-contain"
                      draggable={false}
                    />
                  </motion.div>
                ) : locked ? (
                  <Link
                    href="/premium"
                    data-autofocus={i === shieldCount ? true : undefined}
                    title="Desbloquear com Premium"
                    aria-label={`Slot ${i + 1} bloqueado — assine o Premium para desbloquear`}
                    className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-white/10 bg-white/[.02] outline-none transition-colors hover:border-violet-400/50 hover:bg-violet-500/[.08] focus-visible:ring-2 focus-visible:ring-violet-400"
                    style={{ width: SLOT_TILE, height: SLOT_TILE }}
                  >
                    <Lock size={15} className="text-[var(--text-faint)]" />
                    <PremiumIcon size={16} alt="" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    data-autofocus={i === shieldCount ? true : undefined}
                    onClick={() => {
                      if (atMax || busy) return;
                      setError(null);
                      setPhase("confirm");
                    }}
                    disabled={atMax || busy}
                    title="Comprar escudo"
                    aria-label={`Comprar escudo ${i + 1} por ${SHIELD_COST} moedas`}
                    className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-white/15 bg-white/[.03] outline-none transition-colors hover:border-[rgba(74,222,128,.4)] hover:bg-white/[.06] focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ width: SLOT_TILE, height: SLOT_TILE }}
                  >
                    <Plus size={16} className="text-[var(--text-muted)]" />
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-muted)]">
                      <CoinIcon size={13} /> {SHIELD_COST}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Ação de confirmação / status */}
        <div className="mt-3 flex min-h-[34px] w-full items-center justify-center" role="status" aria-live="polite">
          {phase === "confirm" ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text)]">
                Comprar escudo por {SHIELD_COST} moedas?
              </span>
              <button
                type="button"
                onClick={() => setPhase("idle")}
                disabled={busy}
                className="h-8 rounded-lg border border-white/12 bg-white/[.04] px-3 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:bg-white/[.08] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={purchase}
                disabled={busy}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-[rgba(255,200,90,.4)] bg-[linear-gradient(180deg,rgba(255,215,107,.26),rgba(255,184,107,.14))] px-3 text-xs font-bold text-[#ffd76b] transition-transform hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-[rgba(255,215,107,.85)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy && <Loader2 size={12} className="animate-spin" />}
                Confirmar
              </button>
            </div>
          ) : phase === "success" ? (
            <p className="text-xs font-semibold" style={{ color: "#4ade80" }}>
              Escudo adquirido!
            </p>
          ) : error ? (
            <p className="text-xs text-red-300">{error}</p>
          ) : atMax ? (
            <p className="text-xs text-[var(--text-muted)]">Você já tem o máximo de {maxSlots} escudos.</p>
          ) : !affordable ? (
            <p className="text-xs text-[var(--text-muted)]">
              Faltam {(SHIELD_COST - coinBalance).toLocaleString("pt-BR")} moedas.
            </p>
          ) : null}
        </div>
      </motion.div>
    </div>
  );
}
