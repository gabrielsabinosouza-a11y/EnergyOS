"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Shield,
  Palmtree,
  Wrench,
  Music,
  CalendarSync,
  Sparkles,
  Loader2,
  AlertCircle,
  RefreshCw,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useAuthRedirect } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import { PremiumIcon } from "@/components/premium-icon";
import { PREMIUM_LIMITS, type PremiumStatus } from "@/lib/premium";

const UNLOCKED_PERKS = [
  { icon: PremiumIcon, label: "Selo Premium" },
  { icon: Shield, label: `${PREMIUM_LIMITS.SHIELD_SLOTS_PREMIUM} escudos` },
  { icon: Palmtree, label: "Modo férias" },
  { icon: Wrench, label: "Reparo de sequência" },
  { icon: Music, label: "Música própria" },
  { icon: Sparkles, label: "Temas exclusivos" },
  { icon: CalendarSync, label: "Google Calendar" },
  { icon: Zap, label: "Sem anúncios" },
];

type State = "confirming" | "success" | "timeout" | "error";

export default function ThankYouPage() {
  const { user, loading } = useAuthRedirect({ ifGuest: "/auth/login?redirect=/premium/obrigado" });
  const [state, setState] = useState<State>("confirming");
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [pollCount, setPollCount] = useState(0);
  const [error, setError] = useState("");

  const MAX_POLLS = 30; // ~90 seconds at 3s intervals
  const POLL_INTERVAL = 3000;

  useEffect(() => {
    if (!user?.uid) return;

    let active = true;
    let pollTimer: NodeJS.Timeout | null = null;

    async function poll() {
      try {
        const result = await api.getPremiumStatus();
        if (!active) return;

        setStatus(result);
        if (result.entitlements.isPremium) {
          setState("success");
          if (pollTimer) clearTimeout(pollTimer);
          return;
        }

        setPollCount((c) => {
          const next = c + 1;
          if (next >= MAX_POLLS) {
            setState("timeout");
            return next;
          }
          pollTimer = setTimeout(poll, POLL_INTERVAL);
          return next;
        });
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Erro ao verificar status");
        setState("error");
      }
    }

    poll();

    return () => {
      active = false;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [user?.uid]);

  if (loading || !user) {
    return (
      <AppShell>
        <div className="flex min-h-[60vh] items-center justify-center">
          <Loader2 size={28} className="animate-spin text-violet-400" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
        {state === "confirming" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <div className="mb-6 flex justify-center">
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
              >
                <div className="relative h-20 w-20">
                  <div
                    className="absolute inset-0 rounded-full blur-xl"
                    style={{
                      background: "radial-gradient(circle, rgba(139,92,246,.4), transparent 70%)",
                    }}
                  />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <PremiumIcon size={64} alt="" />
                  </div>
                </div>
              </motion.div>
            </div>
            <h1 className="text-3xl font-bold text-white">Confirmando seu pagamento...</h1>
            <p className="mt-2 text-[var(--text-muted)]">
              Isso pode levar alguns segundos. Não feche esta página.
            </p>
            <div className="mt-6 flex justify-center">
              <Loader2 size={24} className="animate-spin text-violet-400" />
            </div>
          </motion.div>
        )}

        {state === "success" && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: "spring", stiffness: 100 }}
            className="text-center"
          >
            {/* Confetti-like animation */}
            {[...Array(12)].map((_, i) => (
              <motion.div
                key={i}
                className="pointer-events-none absolute h-2 w-2 rounded-full bg-violet-400"
                initial={{
                  x: "50%",
                  y: "50%",
                  opacity: 1,
                }}
                animate={{
                  x: `${50 + (Math.random() - 0.5) * 200}%`,
                  y: `${50 + (Math.random() - 0.5) * 200}%`,
                  opacity: 0,
                }}
                transition={{
                  duration: 1.5,
                  ease: "easeOut",
                }}
              />
            ))}

            <div className="mb-6 flex justify-center">
              <motion.div
                animate={{ scale: [1, 1.1, 1] }}
                transition={{ duration: 0.6, repeat: Infinity, repeatDelay: 2 }}
              >
                <PremiumIcon size={80} alt="" className="drop-shadow-[0_0_40px_rgba(139,92,246,.6)]" />
              </motion.div>
            </div>

            <h1 className="text-4xl font-bold text-white">Premium ativado!</h1>
            <p className="mt-2 text-lg text-emerald-300">Bem-vindo ao próximo nível</p>

            <div className="mt-8 rounded-xl border border-white/[.07] bg-white/[.02] p-6">
              <h2 className="mb-4 text-lg font-bold text-white">Você desbloqueou:</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {UNLOCKED_PERKS.map(({ icon: Icon, label }) => (
                  <motion.div
                    key={label}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: Math.random() * 0.3 }}
                    className="flex items-center gap-3 rounded-lg border border-violet-400/20 bg-violet-500/[.08] px-3 py-2 text-sm text-[var(--text)]"
                  >
                    <Icon size={16} className="text-violet-300" />
                    {label}
                  </motion.div>
                ))}
              </div>
            </div>

            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 font-semibold text-white transition hover:brightness-110"
              >
                Ir ao Dashboard
              </Link>
              <Link
                href="/configuracoes"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[.04] px-6 py-3 font-semibold text-[var(--text)] transition hover:bg-white/[.08]"
              >
                Explorar Premium
              </Link>
            </div>
          </motion.div>
        )}

        {state === "timeout" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <div className="mb-6 flex justify-center">
              <div className="rounded-full bg-amber-500/10 p-4">
                <AlertCircle size={48} className="text-amber-300" />
              </div>
            </div>
            <h1 className="text-3xl font-bold text-white">Pagamento em processamento</h1>
            <p className="mt-2 text-[var(--text-muted)]">
              Pagamentos via Pix ou boleto podem levar alguns minutos para serem confirmados.
            </p>
            <p className="mt-4 text-sm text-cyan-200">
              Você receberá um e-mail de confirmação assim que o pagamento for aprovado.
            </p>

            <div className="mt-8 space-y-3">
              <button
                type="button"
                onClick={() => {
                  setState("confirming");
                  setPollCount(0);
                }}
                className="w-full rounded-xl bg-violet-600 px-6 py-3 font-semibold text-white transition hover:brightness-110 flex items-center justify-center gap-2"
              >
                <RefreshCw size={16} /> Verificar novamente
              </button>
              <Link
                href="/dashboard"
                className="block rounded-xl border border-white/15 bg-white/[.04] px-6 py-3 font-semibold text-[var(--text)] transition hover:bg-white/[.08]"
              >
                Voltar ao Dashboard
              </Link>
            </div>

            <div className="mt-8 rounded-xl border border-cyan-400/20 bg-cyan-500/[.08] p-4">
              <p className="text-sm font-semibold text-cyan-200">Comprou com outro e-mail?</p>
              <p className="mt-1 text-xs text-cyan-300/80">
                Você pode vincular a compra em{" "}
                <Link href="/premium" className="underline hover:text-cyan-100">
                  /premium
                </Link>
              </p>
            </div>
          </motion.div>
        )}

        {state === "error" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <div className="mb-6 flex justify-center">
              <div className="rounded-full bg-red-500/10 p-4">
                <AlertCircle size={48} className="text-red-300" />
              </div>
            </div>
            <h1 className="text-3xl font-bold text-white">Erro ao verificar status</h1>
            <p className="mt-2 text-[var(--text-muted)]">{error}</p>

            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setState("confirming");
                  setPollCount(0);
                  setError("");
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 font-semibold text-white transition hover:brightness-110"
              >
                <RefreshCw size={16} /> Tentar novamente
              </button>
              <Link
                href="/premium"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[.04] px-6 py-3 font-semibold text-[var(--text)] transition hover:bg-white/[.08]"
              >
                Voltar aos planos
              </Link>
            </div>
          </motion.div>
        )}
      </main>
    </AppShell>
  );
}
