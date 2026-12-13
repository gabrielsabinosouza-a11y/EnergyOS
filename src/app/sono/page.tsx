"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { AlertCircle, CalendarCheck, Loader2, Moon, RefreshCw, Sparkles } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useAuthRedirect } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { api } from "@/lib/api-client";
import { SonoCard, MonoLabel } from "@/components/sono/sono-card";
import { SonoTrendChart, SonoRangeToggle, type SonoRange } from "@/components/sono/sono-trend-chart";
import { SonoFocusByBucket } from "@/components/sono/sono-focus-by-bucket";
import { SonoInsights } from "@/components/sono/sono-insights";
import { SonoSkeletons } from "@/components/sono/sono-skeleton";
import { SLEEP_BUCKETS, MIN_TOTAL_CHECKINS_FOR_PATTERNS } from "@/lib/sono";
import type { SonoData as SonoDataType } from "@/lib/db/sono";

const CARD1_ICON = "/sleep/good_sleep.png";
const CARD2_ICON = "/sleep/very_good_sleep.png";
const CARD3_ICON = "/sleep/quite_sleep.png";

export default function SonoPage() {
  const { user, loading } = useAuthRedirect({ ifGuest: "/" });
  const reduced = useReducedMotion() ?? false;
  const { t } = useLanguage();

  const [data, setData] = useState<SonoDataType | null>(null);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<SonoRange>(7);
  const [reloadKey, setReloadKey] = useState(0);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    async function loadSono() {
      setFetching(true);
      setError(null);
      try {
        const result = await api.getSono();
        if (!cancelled) setData(result);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : t("sono.loadError", "Não foi possível carregar seus dados de sono."));
      } finally {
        if (!cancelled) setFetching(false);
      }
    }
    void loadSono();
    return () => { cancelled = true; };
  }, [loading, user, reloadKey]);

  const header = (
    <header className="mb-6 sm:mb-8">
      <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-[var(--accent)]">{t("sono.eyebrow", "SONO")}</p>
      <h1 className="font-display text-3xl tracking-[-0.04em] sm:text-4xl">
        {t("sono.title", "Sono")}<span className="text-[var(--orange)]">.</span>
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-[var(--text-muted)]">
        {t("sono.subtitle", "Como suas noites se conectam com seu foco e seus hábitos.")}
      </p>
    </header>
  );

  if (loading || !user) {
    return (
      <AppShell>
        <main className="min-h-screen w-full px-3 py-6 sm:px-4 sm:py-8 lg:px-8">
          <div className="flex min-h-[50vh] items-center justify-center">
            <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
          </div>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <main className="min-h-screen w-full px-3 py-6 sm:px-4 sm:py-8 lg:px-8 lg:py-10">
        {header}

        {error ? (
          <div
            role="alert"
            className="mx-auto mt-6 flex max-w-lg flex-col items-center gap-3 rounded-2xl border border-red-500/20 bg-red-500/[0.07] px-6 py-8 text-center"
          >
            <AlertCircle size={22} className="text-red-400" />
            <p className="text-sm text-red-300">{error}</p>
            <button
              onClick={retry}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface-hover)] px-4 py-2 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--bg-surface-active)]"
            >
              <RefreshCw size={14} /> {t("sono.tryAgain", "Tentar novamente")}
            </button>
          </div>
        ) : fetching && !data ? (
          <SonoSkeletons />
        ) : !data ? null : data.totalCheckinsAllTime === 0 ? (
          <EmptyState />
        ) : (
          <SonoContent data={data} range={range} onRangeChange={setRange} reduced={reduced} />
        )}
      </main>
    </AppShell>
  );
}

function SonoContent({
  data,
  range,
  onRangeChange,
  reduced,
}: {
  data: SonoDataType;
  range: SonoRange;
  onRangeChange: (r: SonoRange) => void;
  reduced: boolean;
}) {
  const { t } = useLanguage();
  const totalCheckins = data.totalCheckins30d;
  const showLowData = totalCheckins < MIN_TOTAL_CHECKINS_FOR_PATTERNS;

  // Card 1 usa a janela contígua; reusa o mesmo payload cacheado p/ 7↔30 (sem flicker).
  const chartDays = data.days.slice(Math.max(0, data.days.length - 30));

  return (
    <motion.div
      key={`sono-${data.today}`}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-4 sm:space-y-5"
    >
      {/* ── Card 1 ── */}
      <SonoCard
        index={0}
        title={t("sono.card1Title", "Seu ritmo recente")}
        subtitle={t("sono.card1Subtitle", "Sono e minutos de foco ao longo dos dias")}
        icon={CARD1_ICON}
        right={<SonoRangeToggle range={range} onRangeChange={onRangeChange} />}
      >
        <SonoTrendChart key={`chart-${range}`} days={chartDays} range={range} />
      </SonoCard>

      {/* ── Card 2 ── */}
      <SonoCard
        index={1}
        title={t("sono.card2Title", "Sono × Foco")}
        subtitle={t("sono.card2Subtitle", "Quanto você foca, em média, depois de cada tipo de noite")}
        icon={CARD2_ICON}
        right={<MonoLabel>{t("sono.last30Days", "30 DIAS")}</MonoLabel>}
      >
        <SonoFocusByBucket data={data.sleepFocus} showLowDataMessage={showLowData} />
      </SonoCard>

      {/* ── Card 3 ── */}
      <SonoCard
        index={2}
        title={t("sono.card3Title", "O que seu sono revela")}
        subtitle={t("sono.card3Subtitle", "Pequenos padrões que podem fazer diferença no seu dia.")}
        icon={CARD3_ICON}
        iconNode={<Sparkles size={18} className="text-[var(--orange)]" />}
        right={<MonoLabel>{totalCheckins} {t("sono.checkins", "CHECK-INS")}</MonoLabel>}
      >
        <SonoInsights insights={data.insights} totalCheckins={totalCheckins} showLowDataMessage={showLowData} />
      </SonoCard>
    </motion.div>
  );
}

function EmptyState() {
  const { t } = useLanguage();
  return (
    <div className="mx-auto mt-4 flex max-w-lg flex-col items-center gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--glass-bg)] px-6 py-12 text-center backdrop-blur-xl">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)]">
        <Moon size={26} className="text-[var(--purple)]" />
      </span>
      <div>
        <h2 className="font-display text-xl font-semibold text-[var(--text)]">{t("sono.emptyTitle", "Ainda não há check-ins de sono")}</h2>
        <p className="mt-1.5 text-sm leading-5 text-[var(--text-muted)]">
          {t("sono.emptyBody", "Faça o check-in de hoje e comece a ver seu ritmo de sono, foco e hábitos.")}
        </p>
      </div>
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:opacity-90"
      >
        <CalendarCheck size={16} /> {t("sono.emptyCta", "Fazer check-in de hoje")}
      </Link>
      <p className="sr-only">Bucket de sono por noite: {SLEEP_BUCKETS.map((b) => b.label).join(", ")}.</p>
    </div>
  );
}
