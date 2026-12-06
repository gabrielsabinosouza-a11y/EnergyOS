"use client";

/**
 * Calendário circular de sequência — port do CodePen "Circular Calendar
 * Display" (Matthew Juggins) para React + Framer Motion, adaptado ao tema
 * dark glass do energyOS.
 *
 * GEOMETRIA (tokens explícitos, raio em px a partir do centro do dial):
 *   relógio            r = 75   (dial de 150px)
 *   faixa semanas      79–119   (40px, centerline 99)
 *   faixa meses        121–177  (56px, centerline 149 — cabe mês + contagem)
 *   faixa dias         181–225  (44px, centerline 203 — ícones de 24px)
 * Cada faixa tem um gap claro da vizinha; os rótulos sentam exatamente na
 * centerline da própria faixa. Os itens são posicionados por matemática
 * polar (sen/cos) em torno do MESMO centro; rótulos de texto giram
 * tangencialmente ao arco (como no CodePen), ícones permanecem upright.
 * O arco de 270° (gap embaixo) gira junto com os itens para levar o valor
 * selecionado ao topo, como no original; a legenda do mês e as setas de
 * navegação ficam ABAIXO do dial, fora do arco.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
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
import { StreakIcon } from "@/components/streak-icon";
import type { StreakCalendarDayState } from "@/lib/streak-day-states";

/* ── Tokens de raio (px, a partir do centro) ── */
export const DIAL_SIZE = 450;
const CLOCK_RADIUS = 75;
const CLOCK_SIZE = CLOCK_RADIUS * 2;

const WEEK_BAND_INNER = 79;
const WEEK_BAND_OUTER = 119;
const WEEK_CENTERLINE = (WEEK_BAND_INNER + WEEK_BAND_OUTER) / 2; // 99

const MONTH_BAND_INNER = 121;
const MONTH_BAND_OUTER = 177;
const MONTH_CENTERLINE = (MONTH_BAND_INNER + MONTH_BAND_OUTER) / 2; // 149

const DAY_BAND_INNER = 181;
const DAY_BAND_OUTER = 225;
const DAY_CENTERLINE = (DAY_BAND_INNER + DAY_BAND_OUTER) / 2; // 203

/* Espessura do arco (borda) de cada anel = tamanho da faixa. */
const WEEK_BORDER = WEEK_BAND_OUTER - WEEK_BAND_INNER; // 40
const MONTH_BORDER = MONTH_BAND_OUTER - MONTH_BAND_INNER; // 56
const DAY_BORDER = DAY_BAND_OUTER - DAY_BAND_INNER; // 44

const ARC_SPAN = 270;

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

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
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

/** Trilha fixa (ring-back do CodePen): anel branco a 10% de opacidade. */
function RingTrack({ outer, border }: { outer: number; border: number }) {
  const size = outer * 2;
  return (
    <div
      className="absolute rounded-full"
      style={{
        width: size,
        height: size,
        left: DIAL_SIZE / 2 - outer,
        top: DIAL_SIZE / 2 - outer,
        opacity: 0.1,
        // Anel interno da trilha: borda transparente até o raio interno.
        border: `${border}px solid #fff`,
      }}
    />
  );
}

/**
 * Arco de 270° de um anel (borda com gap embaixo), girando com a seleção.
 * A trilha fica atrás; os itens ficam na frente.
 */
function RingArc({ outer, border, rotation }: { outer: number; border: number; rotation: MotionValue<number> }) {
  const size = outer * 2;
  return (
    <motion.div
      className="absolute rounded-full"
      style={{
        width: size,
        height: size,
        left: DIAL_SIZE / 2 - outer,
        top: DIAL_SIZE / 2 - outer,
        border: `${border}px solid #202020`,
        borderBottomColor: "transparent",
        boxShadow: "0px -2px 2px #000",
        rotate: rotation,
      }}
    />
  );
}

/**
 * Item posicionado por matemática polar no centroline da sua faixa. O
 * ângulo visual acompanha a rotação do anel; texto gira tangencialmente
 * (`tangential`), ícones ficam sempre upright.
 */
function PolarItem({
  radius,
  angle,
  rotation,
  tangential,
  children,
  raised,
}: {
  radius: number;
  angle: number;
  rotation: MotionValue<number>;
  tangential?: boolean;
  children: React.ReactNode;
  raised?: boolean;
}) {
  const cx = DIAL_SIZE / 2;
  const left = useTransform(rotation, (r) => cx + radius * Math.sin(toRad(angle + r)));
  const top = useTransform(rotation, (r) => cx - radius * Math.cos(toRad(angle + r)));
  const rotate = useTransform(rotation, (r) => (tangential ? angle + r : 0));

  return (
    <motion.div className="absolute" style={{ left, top, zIndex: raised ? 20 : 10 }}>
      <motion.div
        className="absolute flex flex-col items-center justify-center"
        style={{ x: "-50%", y: "-50%", rotate }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

/* ─────────────────────────── Relógio central ─────────────────────────── */

function StreakClock({ photoUrl, userName }: { photoUrl?: string | null; userName?: string | null }) {
  const reduced = useReducedMotion() ?? false;
  const [photoFailed, setPhotoFailed] = useState(false);
  const initials = (userName ?? "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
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

  // Comprimentos < raio interno do dial (75px), com folga.
  const hourHand = reduced ? hourRaw : hour;
  const minuteHand = reduced ? minuteRaw : minute;
  const secondHand = reduced ? secondRaw : second;

  const hand = (
    rot: MotionValue<number>,
    length: number,
    width: number,
    color: string,
    radius: number,
  ) => (
    <motion.div
      className="absolute"
      style={{
        left: `calc(50% - ${width / 2}px)`,
        bottom: "50%",
        width,
        height: length,
        background: color,
        borderRadius: radius,
        transformOrigin: "50% 100%",
        rotate: rot,
      }}
    />
  );

  return (
    <div
      className="relative overflow-hidden rounded-full"
      style={{
        width: CLOCK_SIZE,
        height: CLOCK_SIZE,
        backgroundColor: "#202020",
        boxShadow: "0px 2px 2px #000, inset 0 1px 0 rgba(255,255,255,.06)",
      }}
      role="img"
      aria-label="Relógio"
    >
      {/* Foto do usuário ao fundo do dial (atrás dos ponteiros), com véu
          escuro para contraste. Se a foto falhar/não existir, o dial fica
          como antes (ou mostra iniciais discretas). */}
      <div
        aria-hidden
        className="absolute inset-0 rounded-full"
        style={{ background: "rgba(0,0,0,.38)" }}
      />
      {photoUrl && !photoFailed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt=""
          draggable={false}
          onError={() => setPhotoFailed(true)}
          className="absolute inset-0 h-full w-full rounded-full object-cover"
          style={{ opacity: 0.56 }}
        />
      ) : (
        <span
          aria-hidden
          className="absolute inset-0 flex items-center justify-center font-bold text-white/70"
          style={{ fontSize: CLOCK_SIZE * 0.34, opacity: 0.56 }}
        >
          {initials}
        </span>
      )}
      {hand(hourHand, 34, 10, "#FFF", 5)}
      {hand(minuteHand, 50, 10, "#CCC", 5)}
      {hand(secondHand, 58, 2, "#AAA", 1)}
      {/* Marcas de hora (12/3/6/9) discretas */}
      {[0, 90, 180, 270].map((deg) => (
        <span
          key={deg}
          aria-hidden
          className="absolute left-1/2 top-1/2 rounded-full bg-white/15"
          style={{
            width: 2,
            height: 6,
            transform: `translate(-50%,-50%) rotate(${deg}deg) translateY(-62px)`,
          }}
        />
      ))}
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
  days: Record<string, StreakCalendarDayState>;
  monthCounts: number[] | null;
  onMonthChange: (delta: number) => void;
  /** Foto do perfil exibida ao fundo do relógio central (opacidade 56%). */
  avatarUrl?: string | null;
  /** Nome usado no fallback de iniciais quando não há foto. */
  userName?: string | null;
}

const KIND_LABEL: Record<StreakCalendarDayState, string> = {
  alive: "Foco completo",
  protected: "Protegido por escudo",
  lost: "Sem streak",
  pending: "Hoje — foco pendente",
  future: "Dia futuro",
  none: "Sem registro",
};

function DayIcon({ state, size }: { state: StreakCalendarDayState; size: number }) {
  if (state === "alive") return <StreakIcon size={size} variant="saved" />;
  if (state === "protected") return <StreakIcon size={size} variant="protected" />;
  if (state === "lost") return <StreakIcon size={size} variant="lost" />;
  if (state === "pending") {
    return (
      <span
        aria-hidden
        className="block rounded-full border border-dashed border-white/30"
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
  avatarUrl,
  userName,
}: CircularStreakCalendarProps) {
  const reduced = useReducedMotion() ?? false;
  const todayStr = useMemo(() => {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  }, []);
  const todayDay = Number(todayStr.slice(8, 10));
  const todayMonth = Number(todayStr.slice(5, 7)) - 1;
  const todayYear = Number(todayStr.slice(0, 4));

  const daysInMonth = useMemo(
    () => new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
    [year, month],
  );
  const isCurrentMonth = year === todayYear && month === todayMonth;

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

  const dayLabel = useCallback(
    (day: number, state: StreakCalendarDayState) =>
      `${day} de ${format(parseISO(`${dayDateStr(day)}T12:00:00`), "MMMM", { locale: ptBR })}: ${KIND_LABEL[state]}`,
    [dayDateStr],
  );

  const fade = (order: number) => ({
    initial: { opacity: 0, scale: reduced ? 1 : 0.94 },
    animate: entered ? { opacity: 1, scale: 1 } : { opacity: 0, scale: reduced ? 1 : 0.94 },
    transition: { duration: reduced ? 0 : 0.5, delay: reduced ? 0 : order * 0.45 },
  });

  return (
    <div className="flex flex-col items-center">
      <div
        className="relative"
        style={{ width: DIAL_SIZE, height: DIAL_SIZE }}
        role="group"
        aria-label={`Calendário de sequência — ${format(new Date(Date.UTC(year, month, 1)), "MMMM 'de' yyyy", { locale: ptBR })}`}
      >
        {/* ── Anel externo: dias (faixa 181–225, centerline 203) ── */}
        <motion.div {...fade(0)} className="absolute inset-0">
          <RingTrack outer={DAY_BAND_OUTER} border={DAY_BORDER} />
          <RingArc outer={DAY_BAND_OUTER} border={DAY_BORDER} rotation={dayRotation} />
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const dateStr = dayDateStr(day);
            const state = days[dateStr] ?? (dateStr > todayStr ? "future" : "lost");
            const isToday = dateStr === todayStr;
            const dim = state === "future" || state === "none";
            return (
              <PolarItem
                key={dateStr}
                radius={DAY_CENTERLINE}
                angle={itemAngle(i, daysInMonth)}
                rotation={dayRotation}
                raised={isToday}
              >
                <button
                  type="button"
                  className={`relative flex items-center justify-center rounded-full outline-none transition-opacity ${
                    dim ? "opacity-45" : ""
                  } focus-visible:ring-2 focus-visible:ring-[var(--accent)]`}
                  style={{ width: 26, height: 26 }}
                  aria-label={dayLabel(day, state)}
                  onMouseEnter={() => setHovered({ key: dateStr, label: dayLabel(day, state) })}
                  onMouseLeave={() => setHovered((h) => (h?.key === dateStr ? null : h))}
                  onFocus={() => setHovered({ key: dateStr, label: dayLabel(day, state) })}
                  onBlur={() => setHovered((h) => (h?.key === dateStr ? null : h))}
                  tabIndex={dim ? -1 : 0}
                >
                  {isToday && (
                    <span
                      aria-hidden
                      className="streak-day__glow absolute -inset-1 rounded-full"
                      style={{ boxShadow: `0 0 12px 3px ${COLOR_DAY}80`, border: `1.5px solid ${COLOR_DAY}` }}
                    />
                  )}
                  <DayIcon state={state} size={24} />
                </button>
                {hovered?.key === dateStr && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-white/10 bg-black/85 px-2 py-1 text-[10px] text-white"
                  >
                    {hovered.label}
                  </span>
                )}
              </PolarItem>
            );
          })}
        </motion.div>

        {/* ── Anel do meio: meses (faixa 121–177, centerline 149) ── */}
        <motion.div {...fade(1)} className="absolute inset-0">
          <RingTrack outer={MONTH_BAND_OUTER} border={MONTH_BORDER} />
          <RingArc outer={MONTH_BAND_OUTER} border={MONTH_BORDER} rotation={monthRotation} />
          {MONTH_LABELS.map((label, i) => {
            const isFuture = year > todayYear || (year === todayYear && i > todayMonth);
            const isDisplayed = i === month;
            const count = monthCounts?.[i] ?? 0;
            return (
              <PolarItem
                key={label}
                radius={MONTH_CENTERLINE}
                angle={itemAngle(i, 12)}
                rotation={monthRotation}
                tangential
                raised={isDisplayed}
              >
                <button
                  type="button"
                  disabled={isFuture}
                  onClick={() => {
                    if (!isFuture && i !== month) onMonthChange(i - month);
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-md p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isFuture ? "cursor-default opacity-35" : "cursor-pointer"
                  }`}
                  style={{ opacity: isDisplayed ? 1 : 0.75 }}
                  aria-label={
                    isFuture
                      ? `${label} (mês futuro)`
                      : `${label}: ${count} dia${count === 1 ? "" : "s"} com foco`
                  }
                  aria-current={isDisplayed ? "true" : undefined}
                >
                  <span
                    className="text-[11px] font-semibold leading-none tracking-widest"
                    style={{ color: isDisplayed ? COLOR_MONTH : "#9a9a9a" }}
                  >
                    {label}
                  </span>
                  <span
                    className="rounded-full px-1.5 text-[9px] font-semibold leading-[14px]"
                    style={{
                      color: isDisplayed ? "#0b2233" : "#9aa7b5",
                      background: isDisplayed ? COLOR_MONTH : "rgba(255,255,255,.08)",
                    }}
                  >
                    {count}
                  </span>
                </button>
              </PolarItem>
            );
          })}
        </motion.div>

        {/* ── Anel interno: dias da semana (faixa 79–119, centerline 99) ── */}
        <motion.div {...fade(2)} className="absolute inset-0">
          <RingTrack outer={WEEK_BAND_OUTER} border={WEEK_BORDER} />
          <RingArc outer={WEEK_BAND_OUTER} border={WEEK_BORDER} rotation={weekRotation} />
          {WEEKDAY_LABELS.map((label, i) => (
            <PolarItem
              key={label}
              radius={WEEK_CENTERLINE}
              angle={itemAngle(i, 7)}
              rotation={weekRotation}
              tangential
              raised={i === todayWeekIndex}
            >
              <span
                className="text-[11px] font-semibold tracking-widest"
                style={{ color: i === todayWeekIndex ? COLOR_WEEK : "#8a8a8a" }}
              >
                {label}
              </span>
            </PolarItem>
          ))}
        </motion.div>

        {/* ── Relógio central ── */}
        <motion.div
          {...fade(3)}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          <StreakClock photoUrl={avatarUrl} userName={userName} />
        </motion.div>
      </div>

      {/* Legenda do mês + navegação, fora do dial (nunca sobrepõe o arco) */}
      <div className="relative -mt-2 flex items-center justify-center gap-3" style={{ width: DIAL_SIZE }}>
        <button
          type="button"
          onClick={() => onMonthChange(-1)}
          className="icon-button small"
          aria-label="Mês anterior"
        >
          <ChevronLeft size={16} />
        </button>
        <span className="min-w-44 text-center text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--text-faint)]">
          {format(new Date(Date.UTC(year, month, 1)), "MMMM 'de' yyyy", { locale: ptBR })}
        </span>
        <button
          type="button"
          onClick={() => onMonthChange(1)}
          disabled={isCurrentMonth}
          className="icon-button small disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Próximo mês"
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}
