"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import Image from "next/image";
import { Modal } from "@/components/modal";
import { api } from "@/lib/api-client";
import { useProfile } from "@/lib/profile-context";
import { StreakIcon } from "@/components/streak-icon";
import type { StreakCalendarDayState } from "@/lib/streak-day-states";
import { todayIso } from "@/lib/db/dates";
import {
  CircularStreakCalendar,
  DIAL_SIZE,
} from "@/components/dashboard/circular-streak-calendar";
import { MAX_SHIELDS } from "@/lib/streak-shields";
import type { PremiumEntitlements } from "@/lib/premium";
import {
  ShieldPurchasePanel,
  ShieldSideCircle,
  StreakSideCircle,
} from "@/components/dashboard/streak-side-circles";

/** Largura de design da linha horizontal: círculo + anel + círculo. */
const ROW_DESIGN_W = 200 + 28 + DIAL_SIZE + 28 + 200;
const DIAL_DESIGN_W = DIAL_SIZE + 8;
const DIAL_DESIGN_H = DIAL_SIZE + 40;
const SIDE_ROW_W = 200 + 24 + 200;

/**
 * Caixa de design escalada: reserva a altura já escalada no layout e aplica
 * `transform: scale` (a partir do topo/esquerda) num filho de tamanho fixo.
 */
function ScaledBox({
  designW,
  designH,
  scale,
  children,
}: {
  designW: number;
  designH: number;
  scale: number;
  children: React.ReactNode;
}) {
  return (
    <div
      className="relative"
      style={{ width: designW * scale, height: designH * scale, maxWidth: "100%" }}
    >
      <div
        style={{
          width: designW,
          height: designH,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
    </div>
  );
}

interface StreakCalendarModalProps {
  open: boolean;
  streak: number;
  bestStreak?: number;
  shieldCount: number;
  coinBalance?: number;
  onClose: () => void;
  onShieldPurchased?: (balance: number, shieldCount: number) => void;
}

export function StreakCalendarModal({
  open,
  streak,
  bestStreak = 0,
  shieldCount,
  coinBalance = 0,
  onClose,
  onShieldPurchased,
}: StreakCalendarModalProps) {
  const reduced = useReducedMotion();
  const { photoUrl, displayName } = useProfile();
  const avatarUrl = photoUrl ?? null;
  const userName = displayName ?? null;
  const today = todayIso();
  const [cursorYear, setCursorYear] = useState(Number(today.slice(0, 4)));
  const [cursorMonth, setCursorMonth] = useState(Number(today.slice(5, 7)) - 1);
  const [days, setDays] = useState<Record<string, StreakCalendarDayState>>({});
  const [monthCounts, setMonthCounts] = useState<number[] | null>(null);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [entitlements, setEntitlements] = useState<PremiumEntitlements | null>(null);
  const maxShieldSlots = entitlements?.maxShieldSlots ?? MAX_SHIELDS;
  const glowColor = "#ffb86b";

  // Medição para escalar o dial proporcionalmente em janelas menores.
  const measureRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!open) return;
    const el = measureRef.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Fecha a loja de escudos se o modal fechar por fora.
    let cancelled = false;
    api
      .getPremiumStatus()
      .then((s) => {
        if (!cancelled) setEntitlements(s.entitlements);
      })
      .catch(() => {});
    api
      .getStreakCalendar(cursorYear, cursorMonth)
      .then((res) => {
        if (cancelled) return;
        setDays(res.days);
        setMonthCounts(res.monthCounts);
      })
      .catch(() => {
        if (!cancelled) {
          setDays({});
          setMonthCounts(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, cursorYear, cursorMonth, streak]);

  const handleClose = () => {
    setPurchaseOpen(false);
    onClose();
  };

  const changeMonth = (delta: number) => {
    // Puro (sem setState aninhado em updater): StrictMode invoca updaters
    // duas vezes, o que corrompia o ano nas viradas de mês/ano.
    const total = cursorYear * 12 + cursorMonth + delta;
    // Não avança para além do mês corrente (meses futuros não têm dados).
    const currentTotal = Number(today.slice(0, 4)) * 12 + (Number(today.slice(5, 7)) - 1);
    const clamped = Math.min(total, currentTotal);
    setCursorYear(Math.floor(clamped / 12));
    setCursorMonth(((clamped % 12) + 12) % 12);
  };

  // Largura disponível ainda desconhecida no primeiro frame: assume desktop.
  const stacked = width > 0 && width < ROW_DESIGN_W;
  const rowScale = width > 0 ? Math.min(1, width / ROW_DESIGN_W) : 1;
  const dialScale = width > 0 ? Math.min(1, width / DIAL_DESIGN_W) : 1;
  const sideScale = width > 0 ? Math.min(1, width / SIDE_ROW_W) : 1;

  return (
    <Modal open={open} onClose={handleClose} panelClassName="w-full max-w-[min(96vw,1000px)]">
      <motion.div
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 12 }}
        transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 340, damping: 26 }}
      >
        <div
          className="relative w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-primary)] p-5 shadow-2xl shadow-black/40 sm:p-6"
          style={{ border: `1px solid ${glowColor}30` }}
        >
          {/* brilho ambiente */}
          <div
            aria-hidden
            className="pointer-events-none absolute -top-20 left-1/2 h-44 w-80 -translate-x-1/2 rounded-full opacity-40"
            style={{ background: `radial-gradient(ellipse, ${glowColor}55, transparent 70%)`, filter: "blur(22px)" }}
          />
          {/* borda LED superior */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-px"
            style={{ background: `linear-gradient(90deg, transparent, ${glowColor}99, transparent)`, boxShadow: `0 0 10px ${glowColor}66` }}
          />

          <div className="relative mb-3 flex items-center justify-between">
            <span className="eyebrow" style={{ color: glowColor }}>SEQUÊNCIA</span>
            <button onClick={handleClose} className="icon-button small" aria-label="Fechar"><X size={14} /></button>
          </div>

          {/* Calendário circular (medido/escalonado para caber sempre) */}
          <div ref={measureRef} className="relative w-full">
            {stacked ? (
              <div className="flex flex-col items-center gap-2">
                <ScaledBox designW={DIAL_DESIGN_W} designH={DIAL_DESIGN_H} scale={dialScale}>
                  <div className="flex justify-center">
                    <CircularStreakCalendar
                      year={cursorYear}
                      month={cursorMonth}
                      days={days}
                      monthCounts={monthCounts}
                      onMonthChange={changeMonth}
                      avatarUrl={avatarUrl}
                      userName={userName}
                    />
                  </div>
                </ScaledBox>
                <ScaledBox designW={SIDE_ROW_W} designH={200} scale={sideScale}>
                  <div className="flex h-full items-center justify-center gap-6">
                    <StreakSideCircle current={streak} best={bestStreak} />
                    <ShieldSideCircle
                      shieldCount={shieldCount}
                      maxSlots={maxShieldSlots}
                      onOpen={() => setPurchaseOpen(true)}
                    />
                  </div>
                </ScaledBox>
              </div>
            ) : (
              <ScaledBox designW={ROW_DESIGN_W} designH={DIAL_DESIGN_H} scale={rowScale}>
                <div className="flex h-full items-center justify-center gap-7">
                  <StreakSideCircle current={streak} best={bestStreak} />
                  <CircularStreakCalendar
                    year={cursorYear}
                    month={cursorMonth}
                    days={days}
                    monthCounts={monthCounts}
                    onMonthChange={changeMonth}
                    avatarUrl={avatarUrl}
                    userName={userName}
                  />
                  <ShieldSideCircle
                    shieldCount={shieldCount}
                    maxSlots={maxShieldSlots}
                    onOpen={() => setPurchaseOpen(true)}
                  />
                </div>
              </ScaledBox>
            )}
          </div>

          {/* Legenda */}
          <div className="relative mt-4 flex flex-wrap items-center justify-center gap-3 border-t border-[var(--border-subtle)] pt-3 text-[10px] text-[var(--text-faint)]">
            <span className="flex items-center gap-1.5">
              <StreakIcon size={15} variant="saved" /> Foco completo
            </span>
            <span className="flex items-center gap-1.5">
              <Image
                src="/streak/streak_protected.png"
                alt=""
                width={16}
                height={16}
                unoptimized
                className="h-4 w-4 object-contain drop-shadow-[0_0_8px_rgba(59,130,246,0.6)]"
              /> Protegido
            </span>
            <span className="flex items-center gap-1.5">
              <Image
                src="/streak/streak_lost.png"
                alt=""
                width={16}
                height={16}
                unoptimized
                className="h-4 w-4 object-contain"
              /> Sem streak
            </span>
          </div>

          {/* UI de compra de escudos (in-place) */}
          <ShieldPurchasePanel
            open={purchaseOpen}
            onClose={() => setPurchaseOpen(false)}
            shieldCount={shieldCount}
            maxSlots={maxShieldSlots}
            coinBalance={coinBalance}
            onPurchased={(balance, nextShieldCount) => {
              onShieldPurchased?.(balance, nextShieldCount);
            }}
          />
        </div>
      </motion.div>
    </Modal>
  );
}
