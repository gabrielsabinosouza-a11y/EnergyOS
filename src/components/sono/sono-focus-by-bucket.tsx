"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Crown } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { useLanguage } from "@/lib/language-context";
import { NOT_ENOUGH_PATTERNS_MESSAGE, GOLD, type SleepFocusResult, type BucketFocusStat } from "@/lib/sono";

const BAR_MAX_PX = 132;

/**
 * Card 2 — Sono × Foco. 4 cartões iguais; barra vertical com gradiente da
 * pílula; altura ∝ média; valor grande mono; label + nº de dias; vencedor
 * (maior média, ≥3 dias) com fundo roxo, borda e coroa dourada.
 */
export function SonoFocusByBucket({
  data,
  showLowDataMessage,
}: {
  data: SleepFocusResult;
  showLowDataMessage: boolean;
}) {
  const reduced = useReducedMotion() ?? false;
  const { t } = useLanguage();

  return (
    <div>
      {showLowDataMessage && (
        <p className="mb-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-3 py-2 text-xs text-[var(--text-muted)]">
          {NOT_ENOUGH_PATTERNS_MESSAGE}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {data.buckets.map((b, i) => (
          <BucketCard key={b.bucket.id} stat={b} index={i} reduced={reduced} />
        ))}
      </div>

      <p className="mt-4 text-center text-[11px] text-[var(--text-muted)]">
        {t("sono.avgNote", "Cada média considera apenas dias com check-in registrado.")}
      </p>
    </div>
  );
}

function BucketCard({ stat, index, reduced }: { stat: BucketFocusStat; index: number; reduced: boolean }) {
  const { bucket, avgFocusMinutes, days, barPercent, highlighted, empty } = stat;
  const { t } = useLanguage();
  const barPx = empty ? 0 : Math.max(4, (barPercent / 100) * BAR_MAX_PX);
  const avg = Math.round(avgFocusMinutes);

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.4, delay: reduced ? 0 : index * 0.06 }}
      whileHover={reduced ? undefined : { y: -3 }}
      className={`relative flex flex-col items-center rounded-xl border p-3 text-center transition-shadow ${
        highlighted
          ? "border-[var(--purple)]/50 bg-[var(--purple-bg)] shadow-[0_0_24px_-8px_var(--purple-glow)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] hover:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.5)]"
      }`}
      style={highlighted ? { boxShadow: "0 0 0 1px var(--purple-glow), 0 8px 28px -12px var(--purple-glow)" } : undefined}
    >
      {/* crown */}
      {highlighted && (
        <motion.span
          aria-label={t("sono.bestPill", "Melhor pílula")}
          initial={reduced ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.3, y: 4 }}
          animate={reduced ? { opacity: 1, scale: 1 } : { opacity: 1, scale: [0.3, 1.15, 1], y: [4, 0, 0] }}
          transition={{ duration: reduced ? 0 : 0.5, delay: reduced ? 0 : index * 0.06 + 0.25, ease: "easeOut" }}
          className="absolute -top-2.5 left-1/2 -translate-x-1/2"
        >
          <motion.span
            animate={reduced ? undefined : { scale: [1, 1.12, 1], opacity: [1, 0.85, 1] }}
            transition={reduced ? undefined : { duration: 1.8, repeat: Infinity, ease: "easeInOut", delay: 0.6 }}
            className="block rounded-full"
            style={{ filter: `drop-shadow(0 0 6px ${GOLD})` }}
          >
            <Crown size={16} color={GOLD} fill={GOLD} />
          </motion.span>
        </motion.span>
      )}

      {/* área da barra (mesma baseline) */}
      <div className="flex h-[132px] w-full items-end justify-center pt-4">
        {empty ? (
          <span className="mb-1 font-mono text-[11px] text-[var(--text-faint)]">{t("sono.noData", "sem dados")}</span>
        ) : (
          <motion.span
            className="block w-[42%] max-w-[44px] rounded-t-md rounded-b-[4px]"
            style={{ background: `linear-gradient(180deg, ${bucket.color}, ${bucket.colorDeep})`, originY: 1 }}
            initial={reduced ? { height: barPx } : { height: 0 }}
            animate={{ height: barPx }}
            transition={{ duration: reduced ? 0 : 0.6, delay: reduced ? 0 : index * 0.06 + 0.1, ease: [0.16, 1, 0.3, 1] }}
            whileHover={reduced ? undefined : { filter: `drop-shadow(0 0 8px ${bucket.color})`, scale: 1.03 }}
          >
            <span className="sr-only">{bucket.label}: {avg} min</span>
          </motion.span>
        )}
      </div>
      {/* baseline */}
      <span aria-hidden className="-mt-px h-px w-full bg-[var(--border)]" />

      {empty ? (
        <span className="mt-2 font-mono text-sm text-[var(--text-faint)]">—</span>
      ) : (
        <span className="mt-2 flex items-baseline gap-1">
          <span className="font-mono text-xl font-semibold tabular-nums text-[var(--text)]">
            <AnimatedNumber value={avg} format={(n) => Math.round(n).toLocaleString("pt-BR")} />
          </span>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">{t("sono.minUnit", "min")}</span>
        </span>
      )}

      <span className="mt-0.5 text-xs font-medium text-[var(--text-secondary)]">{bucket.label}</span>
      <span className="font-mono text-[10px] text-[var(--text-muted)]">
        {empty ? t("sono.noData", "sem dados") : `${days} ${days === 1 ? t("sono.dayOne", "dia") : t("sono.dayMany", "dias")}`}
      </span>
    </motion.div>
  );
}
