"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CheckCircle2, Clock3, Loader2, XCircle } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PremiumIcon } from "@/components/premium-icon";
import { useAuthRedirect } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import type { PremiumStatus } from "@/lib/premium";

type ResultKind = "success" | "pending" | "failed" | "canceled";

function readResultKind(): ResultKind {
  const value = new URLSearchParams(window.location.search).get("status");
  if (value === "pending" || value === "failed" || value === "canceled") return value;
  return "success";
}
const subscribeToSearch = () => () => {};

export default function PremiumResultPage() {
  const { user, loading } = useAuthRedirect({ ifGuest: "/" });
  const kind = useSyncExternalStore(subscribeToSearch, readResultKind, () => "success");
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [error, setError] = useState("");

  const refreshStatus = useCallback(async () => {
    setError("");
    try {
      const current = await api.getPremiumStatus();
      setStatus(current);
      return current;
    } catch {
      setError("Não foi possível consultar o status agora. Tente novamente.");
      return null;
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshStatus(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshStatus]);

  useEffect(() => {
    if (!user || status?.entitlements.isPremium) return;
    let active = true;
    let attempts = 0;
    const timer = window.setInterval(async () => {
      attempts += 1;
      const current = await api.getPremiumStatus().catch(() => null);
      if (!active) return;
      if (current) setStatus(current);
      if (current?.entitlements.isPremium || attempts >= 20) window.clearInterval(timer);
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [status?.entitlements.isPremium, user]);

  const isPremium = status?.entitlements.isPremium === true;
  const resultCopy = isPremium
    ? {
        icon: <CheckCircle2 className="text-emerald-300" size={38} />,
        title: "Premium ativado!",
        message: "O pagamento foi confirmado pela Kiwify e seu Premium já está disponível.",
      }
    : kind === "failed"
      ? {
          icon: <XCircle className="text-rose-300" size={38} />,
          title: "Pagamento não concluído",
          message: "A Kiwify não confirmou este pagamento. Você pode tentar novamente pelo checkout.",
        }
      : kind === "canceled"
        ? {
            icon: <XCircle className="text-[var(--text-muted)]" size={38} />,
            title: "Checkout cancelado",
            message: "Nenhuma cobrança foi confirmada. Volte à página Premium para escolher um plano.",
          }
        : {
            icon: <Clock3 className="text-cyan-300" size={38} />,
            title: refreshing ? "Verificando pagamento..." : "Aguardando confirmação",
            message: kind === "pending"
              ? "O pagamento pode estar pendente, como um Pix aguardando compensação. O Premium só será liberado após a confirmação da Kiwify."
              : "Ainda não recebemos a confirmação do pagamento. Não é necessário pagar novamente; atualizaremos o status quando a Kiwify confirmar.",
          };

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
      <main className="mx-auto flex min-h-[70vh] max-w-2xl items-center px-4 py-12">
        <section className="glass-card w-full rounded-3xl p-7 text-center sm:p-10">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-violet-500/20 to-cyan-400/15">
            {isPremium ? <PremiumIcon size={42} alt="" /> : resultCopy.icon}
          </div>
          <p className="eyebrow mb-2">ENERGYOS PREMIUM · KIWIFY</p>
          <h1 className="text-2xl font-bold text-white sm:text-3xl">{resultCopy.title}</h1>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[var(--text-muted)]">
            {resultCopy.message}
          </p>
          {refreshing && !isPremium && <Loader2 size={18} className="mx-auto mt-5 animate-spin text-cyan-300" />}
          {error && <p role="alert" className="mt-4 text-sm text-rose-300">{error}</p>}
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            {!isPremium && (
              <button
                type="button"
                onClick={() => {
                  setRefreshing(true);
                  void refreshStatus();
                }}
                className="rounded-xl border border-white/15 bg-white/[.04] px-5 py-3 text-sm font-semibold text-white hover:bg-white/[.08]"
              >
                Verificar status
              </button>
            )}
            <Link
              href="/"
              className="rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 px-5 py-3 text-sm font-semibold text-white"
            >
              Voltar ao EnergyOS
            </Link>
            {!isPremium && (
              <Link
                href="/premium"
                className="rounded-xl border border-violet-300/30 px-5 py-3 text-sm font-semibold text-violet-200"
              >
                {kind === "failed" || kind === "canceled"
                  ? "Escolher outro plano"
                  : "Ver assinatura ou vincular e-mail"}
              </Link>
            )}
          </div>
        </section>
      </main>
    </AppShell>
  );
}
