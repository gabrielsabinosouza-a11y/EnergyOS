"use client";

import { useRef } from "react";
import Image from "next/image";
import { motion, useReducedMotion, useInView } from "framer-motion";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { useLanguage } from "@/lib/language-context";
import {
  NOT_ENOUGH_PATTERNS_MESSAGE,
  type SonoInsight,
  type InsightIcon,
} from "@/lib/sono";

const BRAIN_3D = "/icons_8bits/brain.png";
const MOON_3D = "/sleep/good_sleep.png";
const HABIT_3D = "/sidebar_menu/consistency.png";
const CLOCK_3D = "/icons_8bits/clock.png";
const CALENDAR_3D = "/icons_8bits/calendar.png";

const ICON_SRC: Record<InsightIcon, string> = {
  brain: BRAIN_3D,
  moon: MOON_3D,
  habit: HABIT_3D,
  clock: CLOCK_3D,
  calendar: CALENDAR_3D,
};

/**
 * Card 3 — O que seu sono revela. Grid 2 col (1 no mobile); ícone 3D; tag mono;
 * sentença; stat colorida por meaning (warm orange neg / green pos) com count-up
 * ao entrar na viewport; linha muted; tint neg/pos. Correlação, não causa.
 */
export function SonoInsights({
  insights,
  totalCheckins,
  showLowDataMessage,
}: {
  insights: SonoInsight[];
  totalCheckins: number;
  showLowDataMessage: boolean;
}) {
  const reduced = useReducedMotion() ?? false;
  const { t } = useLanguage();

  return (
    <div>
      <p className="sr-only">{t("sono.totalCheckinsUsed", "Total de check-ins usados:")} {totalCheckins}.</p>
      {showLowDataMessage ? (
        <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-8 text-center text-sm text-[var(--text-muted)]">
          {NOT_ENOUGH_PATTERNS_MESSAGE}
        </p>
      ) : insights.length === 0 ? (
        <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-8 text-center text-sm text-[var(--text-muted)]">
          {NOT_ENOUGH_PATTERNS_MESSAGE}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {insights.map((insight, i) => (
            <InsightCard key={insight.id} insight={insight} index={i} reduced={reduced} />
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] text-[var(--text-muted)]">
        {t("sono.disclaimer", "Padrões observados, não conclusão de causa. Nada aqui é recomendação médica.")}
      </p>
    </div>
  );
}

function InsightCard({ insight, index, reduced }: { insight: SonoInsight; index: number; reduced: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-10% 0px" });

  const negative = insight.tone === "negative";
  const positive = insight.tone === "positive";
  const statColor = negative ? "var(--orange)" : positive ? "var(--green)" : "var(--text)";

  return (
    <motion.div
      ref={ref}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-8% 0px" }}
      transition={{ duration: reduced ? 0 : 0.4, delay: reduced ? 0 : index * 0.06 }}
      whileHover={reduced ? undefined : { y: -3, scale: 1.01 }}
      className={`rounded-xl border p-4 transition-colors ${
        negative
          ? "border-[#ffb86b]/25 bg-[#ffb86b]/[0.06]"
          : positive
            ? "border-[var(--green)]/25 bg-[var(--green-bg)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface-hover)]"
      }`}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <span
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          <Image src={ICON_SRC[insight.icon]} alt="" width={22} height={22} className="object-contain" />
        </span>
        <span className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
          {insight.category}
        </span>
      </div>

      <p className="text-sm font-medium leading-5 text-[var(--text)] sm:text-[15px]">{insight.title}</p>

      <p className="mt-2 flex flex-wrap items-baseline gap-1 font-mono text-base font-semibold" style={{ color: statColor }}>
        {insight.statNumber !== null ? (
          inView && !reduced ? (
            <AnimatedNumber value={insight.statNumber} format={(n) => formatStatNumber(n, insight)} />
          ) : (
            <span>{formatStatNumber(insight.statNumber, insight)}</span>
          )
        ) : null}
        {insight.statNumber === null ? insight.stat : null}
      </p>

      <p className="mt-1 text-[11px] leading-4 text-[var(--text-muted)]">{insight.detail}</p>
    </motion.div>
  );
}

function formatStatNumber(n: number, insight: SonoInsight): string {
  const rounded = Math.round(n * 10) / 10;
  const num = rounded.toLocaleString("pt-BR");
  // separa sufixo numérico da string `stat` quando statNumber presente
  return `${num}${statNumericSuffix(insight)}`;
}

function statNumericSuffix(insight: SonoInsight): string {
  if (insight.statSuffix) return insight.statSuffix;
  // fallback: tudo depois do primeiro número na `stat`
  const match = insight.stat.match(/^[^0-9]*[0-9.,]+(.*)$/);
  return match ? match[1] : "";
}
