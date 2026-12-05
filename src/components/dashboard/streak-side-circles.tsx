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
import { Loader2, Plus, X } from "lucide-react";
import Image from "next/image";
import { api } from "@/lib/api-client";
import { MAX_SHIELDS, SHIELD_COST } from "@/lib/streak-shields";
import { CoinIcon } from "@/components/coin-icon";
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
  onOpen,
}: {
  shieldCount: number;
  onOpen: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      whileHover={reduced ? undefined : { scale: 1.03 }}
      whileTap={reduced ? undefined : { scale: 0.95 }}
      aria-label={`Escudos de streak: ${shieldCount} de ${MAX_SHIELDS}. Abrir loja de escudos`}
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
        {shieldCount}/{MAX_SHIELDS}
      </span>
      <span className="text-[10px] font-medium uppercase tracking-widest text-[var(--text-muted)]">
        escudos
      </span>
    </motion.button>
  );
}

/* ─────────────────── UI de compra de escudos (in-place) ─────────────────── */

type PurchasePhase = "idle" | "confirm" | "loading" | "success";

/**
 * Geometria da órbita radial: UM centro e UM raio compartilhados pelo anel
 * tracejado e pelos slots. Slots: angle_i = -90° + i · (360°/slotCount) —
 * para 3 slots: topo, inferior-direito, inferior-esquerdo (120° entre si).
 */
const ORBIT_SIZE = 380;
const ORBIT_CENTER = ORBIT_SIZE / 2;
const ORBIT_RADIUS = 132;
const SLOT_TILE = 84;

function slotPosition(i: number, slotCount: number): { left: number; top: number } {
  const angleDeg = -90 + (i * 360) / slotCount;
  const rad = (angleDeg * Math.PI) / 180;
  return {
    left: ORBIT_CENTER + ORBIT_RADIUS * Math.cos(rad),
    top: ORBIT_CENTER + ORBIT_RADIUS * Math.sin(rad),
  };
}

/** Partículas da explosão de moedas (offsets pré-fixados, só transform/opacity). */
const BURST = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2;
  return { x: Math.cos(angle) * 96, y: Math.sin(angle) * 96 };
});

export function ShieldPurchasePanel({
  open,
  onClose,
  shieldCount,
  coinBalance,
  onPurchased,
}: {
  open: boolean;
  onClose: () => void;
  shieldCount: number;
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

  const atMax = shieldCount >= MAX_SHIELDS;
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

        {/* Órbita: centro e raio compartilhados entre o anel e os slots. */}
        <div className="relative" style={{ width: ORBIT_SIZE, height: ORBIT_SIZE }}>
          {/* Anel-guia (mesmo centro e raio dos slots) */}
          <div
            aria-hidden
            className="absolute rounded-full border border-dashed border-white/10"
            style={{
              width: ORBIT_RADIUS * 2,
              height: ORBIT_RADIUS * 2,
              left: ORBIT_CENTER - ORBIT_RADIUS,
              top: ORBIT_CENTER - ORBIT_RADIUS,
            }}
          />

          {Array.from({ length: MAX_SHIELDS }, (_, i) => {
            const owned = i < shieldCount;
            const justFilled = phase === "success" && i === shieldCount - 1;
            const { left, top } = slotPosition(i, MAX_SHIELDS);
            return (
              /* Wrapper estático: posiciona o tile EXATAMENTE no círculo
                 (o motion.div interno anima sem sobrescrever o translate). */
              <div
                key={i}
                className="absolute"
                style={{ left, top, transform: "translate(-50%, -50%)" }}
              >
                <motion.div
                  initial={reduced ? false : { opacity: 0, scale: 0.5 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: reduced ? 0 : 0.08 * i, type: "spring", stiffness: 300, damping: 22 }}
                >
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
                      animate={justFilled && !reduced ? { scale: [1.35, 0.95, 1] } : undefined}
                      transition={{ duration: 0.5 }}
                      role="img"
                      aria-label={`Escudo ${i + 1} de ${MAX_SHIELDS} adquirido`}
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
                      aria-label={`Comprar escudo por ${SHIELD_COST} moedas`}
                      className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-white/15 bg-white/[.03] outline-none transition-colors hover:border-[rgba(74,222,128,.4)] hover:bg-white/[.06] focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                      style={{ width: SLOT_TILE, height: SLOT_TILE }}
                    >
                      <Plus size={16} className="text-[var(--text-muted)]" />
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-muted)]">
                        <CoinIcon size={14} /> {SHIELD_COST}
                      </span>
                    </button>
                  )}
                </motion.div>
              </div>
            );
          })}

          {/* Explosão de moedas no sucesso */}
          {phase === "success" && !reduced && (
            <span aria-hidden className="pointer-events-none absolute" style={{ left: ORBIT_CENTER, top: ORBIT_CENTER }}>
              {BURST.map((offset, i) => (
                <motion.span
                  key={i}
                  className="absolute block rounded-full"
                  style={{ width: 8, height: 8, background: "#ffd76b", boxShadow: "0 0 8px rgba(255,215,107,.8)" }}
                  initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                  animate={{ x: offset.x, y: offset.y, opacity: 0, scale: 0.4 }}
                  transition={{ duration: 0.8, ease: "easeOut" }}
                />
              ))}
            </span>
          )}

          {/* Centro: saldo com ícone de moeda + ação principal */}
          <div
            className="absolute"
            style={{ left: ORBIT_CENTER, top: ORBIT_CENTER, transform: "translate(-50%, -50%)" }}
          >
            <motion.div
              key={shakeKey}
              className="flex w-40 flex-col items-center gap-1.5"
              animate={shakeKey > 0 && !reduced ? { x: [0, -6, 6, -4, 4, 0] } : undefined}
              transition={{ duration: 0.4 }}
            >
            {phase === "confirm" ? (
              <>
                <p className="text-center text-xs font-semibold text-[var(--text)]">
                  Comprar escudo por {SHIELD_COST} moedas?
                </p>
                <div className="flex gap-2">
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
              </>
            ) : phase === "success" ? (
              <p className="text-center text-xs font-semibold" style={{ color: "#4ade80" }}>
                Escudo adquirido!
              </p>
            ) : (
              <>
                <span className="text-[11px] text-[var(--text-muted)]">Seu saldo</span>
                <span className="flex items-center gap-1.5 font-display text-xl font-bold text-[#ffd76b]">
                  <CoinIcon size={20} />
                  {coinBalance.toLocaleString("pt-BR")}
                </span>
                <button
                  type="button"
                  onClick={purchase}
                  disabled={busy || atMax}
                  title="Comprar escudo"
                  aria-label={
                    atMax
                      ? "Máximo de escudos atingido"
                      : `Comprar escudo por ${SHIELD_COST} moedas`
                  }
                  className="mt-1 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[rgba(255,200,90,.32)] bg-[linear-gradient(180deg,rgba(255,215,107,.16),rgba(255,165,60,.12))] text-xs font-bold text-[#ffd76b] outline-none transition-all hover:border-[rgba(255,215,107,.55)] focus-visible:ring-2 focus-visible:ring-[rgba(255,215,107,.85)] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <CoinIcon size={16} />}
                  {atMax ? "Máximo atingido" : SHIELD_COST}
                </button>
              </>
            )}
            </motion.div>
          </div>
        </div>

        {/* Mensagens de estado */}
        <div className="flex min-h-[18px] items-center justify-center" role="status" aria-live="polite">
          {error ? (
            <p className="text-xs text-red-300">{error}</p>
          ) : atMax ? (
            <p className="text-xs text-[var(--text-muted)]">Você já tem o máximo de {MAX_SHIELDS} escudos.</p>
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
