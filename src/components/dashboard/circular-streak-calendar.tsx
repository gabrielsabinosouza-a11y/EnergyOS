"use client";

/**
 * Calendário circular de sequência — port do CodePen "Circular Calendar
 * Display" (Matthew Juggins) para React + Framer Motion, adaptado ao tema
 * dark glass do energyOS.
 *
 * Geometria: cada anel cobre um arco de 270° dividido em N seções. O item i
 * fica no ângulo -135° + (i + 0.5) * (270°/N) (0° = topo). O anel inteiro
 * (arco + itens) rotaciona para levar o item selecionado ao topo; cada item
 * contra-rotaciona para permanecer sempre na vertical.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import Image from "next/image";
import { StreakIcon } from "@/components/streak-icon";
import type { StreakDayStatus } from "@/types";

const ARC_SPAN = 270;

export const DAY_RING_SIZE = 450;
export const MONTH_RING_SIZE = 350;
export const WEEK_RING_SIZE = 250;
export const CLOCK_SIZE = 150;

const DAY_BORDER = 45;
const MONTH_BORDER = 38;
const WEEK_BORDER = 32;

const WEEKDAY_LABELS = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
const MONTH_LABELS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

const COLOR_DAY = "#ffb86b";
const COLOR_MONTH = "#71d4ff";
const COLOR_WEEK = "#4ade80";

/** Ângulo (graus, 0° = topo, sentido horário) do centro da seção `i` (0-based). */
function itemAngle(i: number, count: number): number {
  return -ARC_SPAN / 2 + (i + 0.5) * (ARC_SPAN / count);
}

/** Rotação do anel que leva a seção `selectedIndex` (0-based) ao topo. */
function rotationFor(selectedIndex: number, count: number): number {
  return -itemAngle(selectedIndex, count);
}

/**
 * Rotação animada de um anel. Na entrada, parte de ~90° antes do alvo e
 * gira até ele depois de `entranceDelayMs`; em mudanças seguintes anima
 * direto. Com `prefers-reduced-motion` o valor é aplicado instantaneamente.
 */
function useRingRotation(target: number, entranceDelayMs: number): MotionValue<number> {
  const reduced = useReducedMotion() ?? false;
  const raw = useMotionValue(reduced ? target : target - 90);
  const spring = useSpring(raw, { stiffness: 110, damping: 20, mass: 1 });

  useEffect(() => {
    if (reduced) {
      raw.set(target);
      return;
    }
    const timer = setTimeout(() => raw.set(target), entranceDelayMs);
    return () => clearTimeout(timer);
  }, [target, entranceDelayMs, reduced, raw]);

  return reduced ? raw : spring;
}

/** Trilha fixa (ring-back do CodePen): círculo branco a 10% de opacidade. */
function RingTrack({ border }: { border: number }) {
  return (
    <div className="absolute inset-0 rounded-full" style={{ opacity: 0.1 }}>
      <div
        className="absolute rounded-full"
        style={{ inset: 5, border: `${Math.max(border - 10, 8)}px solid #fff` }}
      />
    </div>
  );
}

/**
 * Um item do anel: wrapper rotacionado até o ângulo da seção (acompanhando a
 * rotação do anel) com o conteúdo contra-rotacionado para ficar sempre
 * upright.
 */
function RingItem({
  count,
  index,
  rotation,
  offset,
  width,
  children,
  highlighted,
}: {
  count: number;
  index: number;
  rotation: MotionValue<number>;
  /** Distância do topo do anel até o centro do item (dentro da faixa). */
  offset: number;
  width: number;
  children: React.ReactNode;
  highlighted?: boolean;
}) {
  const angle = itemAngle(index, count);
  const wrapperRotate = useTransform(rotation, (r) => angle + r);
  const counterRotate = useTransform(rotation, (r) => -(angle + r));

  return (
    <motion.div className="absolute inset-0" style={{ rotate: wrapperRotate }}>
      <motion.div
        className="absolute flex flex-col items-center justify-center rounded-full"
        style={{
          top: offset,
          left: "50%",
          x: "-50%",
          rotate: counterRotate,
          width,
          height: width,
          zIndex: highlighted ? 20 : undefined,
        }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

function useDaysInMonth(year: number, month: number): number {
  return useMemo(() => new Date(Date.UTC(year, month + 1, 0)).getUTCDate(), [year, month]);
}

/* ─────────────────────────── Relógio central ─────────────────────────── */

function StreakClock() {
  const reduced = useReducedMotion() ?? false;
  const hourRaw = useMotionValue(0);
  const minuteRaw = useMotionValue(0);
  const secondRaw = useMotionValue(0);
  const hour = useSpring(hourRaw, { stiffness: 120, damping: 22 });
  const minute = useSpring(minuteRaw, { stiffness: 120, damping: 22 });
  const second = useSpring(secondRaw, { stiffness: 180, damping: 20 });

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const s = now.getSeconds() + now.getMilliseconds() / 1000;
      const m = now.getMinutes() + s / 60;
      const h = (now.getHours() % 12) + m / 60;
      hourRaw.set(h * 30);
      minuteRaw.set(m * 6);
      secondRaw.set(s * 6);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [hourRaw, minuteRaw, secondRaw]);

  const handBase = "absolute rounded-full";
  const hourHand = reduced ? hourRaw : hour;
  const minuteHand = reduced ? minuteRaw : minute;
  const secondHand = reduced ? secondRaw : second;
  const handStyle = (rot: MotionValue<number>) => ({
    top: 0,
    height: CLOCK_SIZE,
    width: 2,
    left: "calc(50% - 1px)",
    rotate: rot,
  });

  return (
    <div
      className="relative rounded-full"
      style={{
        width: CLOCK_SIZE,
        height: CLOCK_SIZE,
        backgroundColor: "#202020",
        boxShadow: "0px 2px 2px #000, inset 0 1px 0 rgba(255,255,255,.06)",
      }}
      role="img"
      aria-label="Relógio"
    >
      {/* Ponteiro das horas */}
      <motion.div className={handBase} style={handStyle(hourHand)}>
        <div
          style={{
            position: "absolute",
            top: "calc(50% - 45px)",
            left: "calc(50% - 5px)",
            width: 10,
            height: 50,
            background: "#FFF",
            borderRadius: 5,
          }}
        />
      </motion.div>
      {/* Ponteiro dos minutos */}
      <motion.div className={handBase} style={handStyle(minuteHand)}>
        <div
          style={{
            position: "absolute",
            top: "calc(50% - 65px)",
            left: "calc(50% - 5px)",
            width: 10,
            height: 70,
            background: "#CCC",
            borderRadius: 5,
          }}
        />
      </motion.div>
      {/* Ponteiro dos segundos */}
      <motion.div className={handBase} style={handStyle(secondHand)}>
        <div
          style={{
            position: "absolute",
            top: "calc(50% - 69px)",
            left: "calc(50% - 1px)",
            width: 2,
            height: 70,
            background: "#AAA",
            borderRadius: 1,
          }}
        />
      </motion.div>
      <div
        className="absolute left-1/2 top-1/2 rounded-full"
        style={{ width: 10, height: 10, transform: "translate(-50%,-50%)", background: "#FFF" }}
      />
    </div>
  );
}

/* ─────────────────────────── Calendário ─────────────────────────── */

export interface CircularStreakCalendarProps {
  year: number;
  month: number;
  days: Record<string, StreakDayStatus>;
  monthCounts: number[] | null;
  onMonthChange: (delta: number) => void;
}

type DayKind = "success" | "protected" | "lost" | "today-pending" | "future" | "pre-activity";

function dayKind(
  day: number,
  dateStr: string,
  todayStr: string,
  days: Record<string, StreakDayStatus>,
  firstActivityDate: string | null,
): DayKind {
  if (dateStr > todayStr) return "future";
  const status = days[dateStr];
  if (status) return status;
  if (dateStr === todayStr) return "today-pending";
  if (firstActivityDate && dateStr < firstActivityDate) return "pre-activity";
  return "lost";
}

const KIND_LABEL: Record<DayKind, string> = {
  success: "Foco completo",
  protected: "Protegido por escudo",
  lost: "Sem streak",
  "today-pending": "Hoje — foco pendente",
  future: "Dia futuro",
  "pre-activity": "Sem registro",
};

function DayIcon({ kind, size }: { kind: DayKind; size: number }) {
  if (kind === "success") {
    return <StreakIcon size={size} variant="saved" />;
  }
  if (kind === "protected") {
    return <StreakIcon size={size} variant="protected" />;
  }
  if (kind === "lost") {
    return <StreakIcon size={size} variant="lost" />;
  }
  if (kind === "today-pending") {
    return (
      <span
        aria-hidden
        className="block rounded-full border border-dashed border-white/25"
        style={{ width: size - 8, height: size - 8 }}
      />
    );
  }
  return <span aria-hidden className="block rounded-full bg-white/20" style={{ width: 6, height: 6 }} />;
}

export function CircularStreakCalendar({
  year,
  month,
  days,
  monthCounts,
  onMonthChange,
}: CircularStreakCalendarProps) {
  const reduced = useReducedMotion() ?? false;
  const todayStr = useMemo(() => {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  }, []);
  const todayDay = Number(todayStr.slice(8, 10));
  const todayMonth = Number(todayStr.slice(5, 7)) - 1;
  const todayYear = Number(todayStr.slice(0, 4));

  const daysInMonth = useDaysInMonth(year, month);
  const isCurrentMonth = year === todayYear && month === todayMonth;

  const firstActivityDate = useMemo(() => {
    const dates = Object.keys(days).sort();
    return dates.length > 0 ? dates[0] : null;
  }, [days]);

  const [hovered, setHovered] = useState<{ key: string; label: string } | null>(null);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setEntered(true), 50);
    return () => clearTimeout(timer);
  }, []);

  // Rotações (entrada em cascata: externo → meio → interno → relógio).
  const dayRotation = useRingRotation(
    rotationFor(isCurrentMonth ? todayDay - 1 : 0, daysInMonth),
    300,
  );
  const monthRotation = useRingRotation(rotationFor(month, 12), 750);
  const todayWeekIndex = (new Date(`${todayStr}T12:00:00Z`).getUTCDay() + 6) % 7;
  const weekRotation = useRingRotation(rotationFor(todayWeekIndex, 7), 1200);

  const dayDateStr = useCallback(
    (day: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    [year, month],
  );

  const dayAria = useCallback(
    (day: number, kind: DayKind) =>
      `${day} de ${format(parseISO(`${dayDateStr(day)}T12:00:00`), "MMMM", { locale: ptBR })}: ${KIND_LABEL[kind]}`,
    [dayDateStr],
  );

  const fade = (order: number) => ({
    initial: { opacity: 0, scale: reduced ? 1 : 0.94 },
    animate: entered ? { opacity: 1, scale: 1 } : { opacity: 0, scale: reduced ? 1 : 0.94 },
    transition: { duration: reduced ? 0 : 0.5, delay: reduced ? 0 : order * 0.45 },
  });

  return (
    <div
      className="relative"
      style={{ width: DAY_RING_SIZE, height: DAY_RING_SIZE }}
      role="group"
      aria-label={`Calendário de sequência — ${format(new Date(Date.UTC(year, month, 1)), "MMMM 'de' yyyy", { locale: ptBR })}`}
    >
      {/* Anel externo: dias do mês exibido */}
      <motion.div {...fade(0)} className="absolute inset-0">
        <RingTrack border={DAY_BORDER} />
        <motion.div
          className="absolute inset-0 rounded-full"
          style={{
            border: `${DAY_BORDER}px solid #202020`,
            borderBottomColor: "transparent",
            boxShadow: "0px -2px 2px #000",
            rotate: dayRotation,
          }}
        />
        {Array.from({ length: daysInMonth }, (_, i) => {
          const day = i + 1;
          const dateStr = dayDateStr(day);
          const kind = dayKind(day, dateStr, todayStr, days, firstActivityDate);
          const isToday = dateStr === todayStr;
          const dim = kind === "future" || kind === "pre-activity";
          return (
            <RingItem
              key={dateStr}
              count={daysInMonth}
              index={i}
              rotation={dayRotation}
              offset={10}
              width={26}
              highlighted={isToday}
            >
              <button
                type="button"
                className={`relative flex items-center justify-center rounded-full outline-none transition-opacity ${
                  isToday ? "streak-day--today" : ""
                } ${dim ? "opacity-40" : ""} focus-visible:ring-2 focus-visible:ring-[var(--accent)]`}
                style={{ width: 26, height: 26 }}
                aria-label={dayAria(day, kind)}
                onMouseEnter={() => setHovered({ key: dateStr, label: dayAria(day, kind) })}
                onMouseLeave={() => setHovered((h) => (h?.key === dateStr ? null : h))}
                onFocus={() => setHovered({ key: dateStr, label: dayAria(day, kind) })}
                onBlur={() => setHovered((h) => (h?.key === dateStr ? null : h))}
                tabIndex={dim ? -1 : 0}
              >
                {isToday && (
                  <span
                    aria-hidden
                    className="streak-day__glow absolute inset-0 rounded-full"
                    style={{ boxShadow: `0 0 12px 2px ${COLOR_DAY}80` }}
                  />
                )}
                <DayIcon kind={kind} size={24} />
              </button>
              {hovered?.key === dateStr && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-white/10 bg-black/85 px-2 py-1 text-[10px] text-white"
                >
                  {hovered.label}
                </span>
              )}
            </RingItem>
          );
        })}
      </motion.div>

      {/* Anel do meio: meses com contagem de dias de foco */}
      <motion.div {...fade(1)} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="relative" style={{ width: MONTH_RING_SIZE, height: MONTH_RING_SIZE }}>
          <RingTrack border={MONTH_BORDER} />
          <motion.div
            className="absolute inset-0 rounded-full"
            style={{
              border: `${MONTH_BORDER}px solid #202020`,
              borderBottomColor: "transparent",
              boxShadow: "0px -2px 2px #000",
              rotate: monthRotation,
            }}
          />
          {MONTH_LABELS.map((label, i) => {
            const isFuture = year > todayYear || (year === todayYear && i > todayMonth);
            const isDisplayed = i === month;
            const isCurrent = year === todayYear && i === todayMonth;
            const count = monthCounts?.[i] ?? 0;
            return (
              <RingItem
                key={label}
                count={12}
                index={i}
                rotation={monthRotation}
                offset={8}
                width={64}
                highlighted={isDisplayed}
              >
                <button
                  type="button"
                  disabled={isFuture}
                  onClick={() => {
                    if (!isFuture) {
                      const delta = i > month ? i - month : i < month ? i - month : 0;
                      if (delta !== 0) onMonthChange(delta);
                    }
                  }}
                  className={`flex flex-col items-center justify-center rounded-md outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isFuture ? "cursor-default opacity-35" : "cursor-pointer hover:opacity-100"
                  }`}
                  style={{ opacity: isDisplayed || isCurrent ? 1 : 0.7 }}
                  aria-label={
                    isFuture
                      ? `${label} (mês futuro)`
                      : `${label}: ${count} dia${count === 1 ? "" : "s"} com foco`
                  }
                  aria-current={isDisplayed ? "true" : undefined}
                >
                  <span
                    className="text-[11px] font-semibold tracking-widest"
                    style={{ color: isDisplayed ? COLOR_MONTH : "#8a8a8a" }}
                  >
                    {label}
                  </span>
                  <span
                    className="mt-0.5 rounded-full px-1.5 text-[9px] font-medium leading-3.5"
                    style={{
                      color: isDisplayed ? "#0b2233" : "#9aa7b5",
                      background: isDisplayed ? COLOR_MONTH : "rgba(255,255,255,.07)",
                    }}
                  >
                    {count}
                  </span>
                </button>
              </RingItem>
            );
          })}
        </div>
      </motion.div>

      {/* Anel interno: dias da semana */}
      <motion.div {...fade(2)} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="relative" style={{ width: WEEK_RING_SIZE, height: WEEK_RING_SIZE }}>
          <RingTrack border={WEEK_BORDER} />
          <motion.div
            className="absolute inset-0 rounded-full"
            style={{
              border: `${WEEK_BORDER}px solid #202020`,
              borderBottomColor: "transparent",
              boxShadow: "0px -2px 2px #000",
              rotate: weekRotation,
            }}
          />
          {WEEKDAY_LABELS.map((label, i) => (
            <RingItem
              key={label}
              count={7}
              index={i}
              rotation={weekRotation}
              offset={6}
              width={40}
              highlighted={i === todayWeekIndex}
            >
              <span
                className="text-[10px] font-semibold tracking-widest"
                style={{ color: i === todayWeekIndex ? COLOR_WEEK : "#7a7a7a" }}
              >
                {label}
              </span>
            </RingItem>
          ))}
        </div>
      </motion.div>

      {/* Relógio central */}
      <motion.div
        {...fade(3)}
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      >
        <StreakClock />
      </motion.div>

      {/* Setas de navegação de mês */}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between px-1" style={{ zIndex: 25 }}>
        <button
          type="button"
          onClick={() => onMonthChange(-1)}
          className="icon-button small"
          aria-label="Mês anterior"
        >
          <ChevronLeft size={16} />
        </button>
        <span className="text-[10px] font-medium uppercase tracking-widest text-[var(--text-faint)]">
          {format(new Date(Date.UTC(year, month, 1)), "MMMM 'de' yyyy", { locale: ptBR })}
        </span>
        <button
          type="button"
          onClick={() => onMonthChange(1)}
          className="icon-button small"
          aria-label="Próximo mês"
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}
