"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Shield,
  Palmtree,
  FlaskConical,
  CalendarSync,
  Sparkles,
  Check,
  ExternalLink,
  Loader2,
  AlertCircle,
  Lock,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useAuthRedirect } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import { PremiumIcon } from "@/components/premium-icon";
import { PREMIUM_PRICES } from "@/config/premium";
import { PREMIUM_LIMITS, type PremiumStatus } from "@/lib/premium";
import type { PremiumPlan } from "@/config/premium";

const PERKS = [
  { icon: PremiumIcon, label: "Selo Premium" },
  { icon: Shield, label: `${PREMIUM_LIMITS.SHIELD_SLOTS_PREMIUM} escudos` },
  { icon: Palmtree, label: "Modo férias" },
  { icon: FlaskConical, label: `+${PREMIUM_LIMITS.XP_BOOST_SLOTS_PREMIUM - PREMIUM_LIMITS.XP_BOOST_SLOTS_FREE} slot de poção XP` },
  { icon: Sparkles, label: "Temas exclusivos" },
  { icon: CalendarSync, label: "Google Calendar" },
  { icon: Zap, label: "Sem anúncios" },
];

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function CheckoutPage() {
  const searchParams = useSearchParams();
  const { user, loading } = useAuthRedirect({ ifGuest: "/auth/login?redirect=/premium/checkout" });

  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [checkoutLinks, setCheckoutLinks] = useState<{ monthly: string | null; annual: string | null } | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PremiumPlan>(
    (searchParams.get("plan") as PremiumPlan) || "annual"
  );
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user?.uid) return;
    let active = true;
    api
      .getPremiumStatus()
      .then((s) => active && (setStatus(s), setStatusLoading(false)))
      .catch(() => active && setStatusLoading(false));
    api
      .getPremiumCheckoutLinks()
      .then((links) => active && setCheckoutLinks(links))
      .catch(() => active && setCheckoutLinks({ monthly: null, annual: null }));
    return () => {
      active = false;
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

  const isPremium = status?.entitlements.isPremium === true;
  const monthlyPrice = PREMIUM_PRICES.monthlyBRL;
  const annualPrice = PREMIUM_PRICES.annualBRL;
  const annualSavingsBRL = Math.max(0, monthlyPrice * 12 - annualPrice);
  const checkoutAvailable = {
    monthly: Boolean(checkoutLinks?.monthly),
    annual: Boolean(checkoutLinks?.annual),
  } as const;
  const displayPrice = selectedPlan === "annual" ? annualPrice : monthlyPrice;
  const monthlyEquiv = selectedPlan === "annual" ? annualPrice / 12 : displayPrice;
  const selectedAvailable = checkoutAvailable[selectedPlan];

  function handleCheckout() {
    setError("");
    setIsRedirecting(true);

    const checkoutUrl = checkoutLinks?.[selectedPlan] ?? null;
    if (!checkoutUrl) {
      setError(
        `O checkout ${selectedPlan === "annual" ? "anual" : "mensal"} ainda não está configurado. Tente novamente mais tarde.`
      );
      setIsRedirecting(false);
      return;
    }

    // Audit server-side: início do checkout (nunca concede Premium).
    void api.premiumCheckoutStarted(selectedPlan).catch(() => {});

    // Detect if running in Tauri desktop
    if (typeof window !== "undefined" && "__TAURI__" in window) {
      import("@tauri-apps/plugin-shell").then(({ open }) => {
        open(checkoutUrl).catch((err) => {
          console.error("Failed to open checkout in browser:", err);
          setError("Não foi possível abrir o checkout. Tente novamente.");
          setIsRedirecting(false);
        });
      });
    } else {
      // Web: open Kiwify checkout in a new tab so the app stays open
      const win = window.open(checkoutUrl, "_blank", "noopener,noreferrer");
      if (!win) {
        // Popup blocked — fall back to same-tab redirect.
        window.location.assign(checkoutUrl);
      } else {
        setIsRedirecting(false);
      }
    }
  }

  if (isPremium) {
    return (
      <AppShell>
        <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
          <div className="text-center">
            <div className="mb-6 flex justify-center">
              <PremiumIcon size={80} alt="" className="drop-shadow-lg" />
            </div>
            <h1 className="text-3xl font-bold text-white">Você já é Premium</h1>
            <p className="mt-2 text-[var(--text-muted)]">
              {status?.subscription
                ? `Plano ${status.subscription.plan === "annual" ? "Anual" : "Mensal"} — ativo até ${new Date(status.subscription.accessUntil).toLocaleDateString("pt-BR")}`
                : "Seu acesso Premium está ativo."}
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 font-semibold text-white transition hover:brightness-110"
              >
                Voltar ao Dashboard
              </Link>
              <Link
                href="/premium"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[.04] px-6 py-3 font-semibold text-[var(--text)] transition hover:bg-white/[.08]"
              >
                Ver planos
              </Link>
            </div>
          </div>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        {/* Header */}
        <div className="mb-8 text-center">
          <Link href="/premium" className="inline-flex items-center gap-1 text-sm text-violet-300 hover:text-violet-200">
            ← Voltar aos planos
          </Link>
          <h1 className="mt-4 text-3xl font-bold text-white">Checkout Seguro</h1>
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            Você será redirecionado ao checkout seguro da Kiwify
          </p>
        </div>

        {/* Plan selector */}
        <div className="mb-8 grid gap-3 sm:grid-cols-2">
          {(["monthly", "annual"] as const).map((plan) => {
            const price = plan === "annual" ? annualPrice : monthlyPrice;
            const isSelected = selectedPlan === plan;
            const available = checkoutLinks === null ? true : checkoutAvailable[plan];
            return (
              <button
                key={plan}
                type="button"
                onClick={() => available && setSelectedPlan(plan)}
                disabled={!available}
                aria-disabled={!available}
                className={`relative rounded-xl border p-4 text-left transition-all ${
                  isSelected
                    ? "border-violet-400/60 bg-violet-500/[.08]"
                    : "border-white/10 bg-white/[.03] hover:border-white/25"
                } ${!available ? "cursor-not-allowed opacity-60" : ""}`}
              >
                {plan === "annual" && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 px-2 py-0.5 text-[10px] font-bold text-white">
                    MELHOR VALOR
                  </span>
                )}
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-semibold text-white">{plan === "annual" ? "Anual" : "Mensal"}</p>
                    <p className="mt-2 text-2xl font-bold text-white">
                      {`${formatBRL(price / (plan === "annual" ? 12 : 1))}/mês`}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      {plan === "annual"
                        ? `${formatBRL(price)}/ano`
                        : "Cobrança mensal"}
                    </p>
                    {!available && (
                      <span className="mt-2 inline-block rounded-full border border-white/15 bg-white/[.04] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        Em breve
                      </span>
                    )}
                  </div>
                  <div
                    className={`grid h-5 w-5 place-items-center rounded-full border transition-colors ${
                      isSelected ? "border-violet-300 bg-violet-500" : "border-white/20"
                    }`}
                  >
                    {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                  </div>
                </div>
                {plan === "annual" && annualSavingsBRL > 0 && (
                  <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    Economize {formatBRL(annualSavingsBRL)}
                  </p>
                )}
              </button>
            );
          })}
        </div>

        {/* Order summary */}
        <div className="glass-card mb-8 p-6">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-white">
            <PremiumIcon size={20} alt="" /> Resumo do pedido
          </h2>
          <div className="space-y-2 border-b border-white/10 pb-4">
            {PERKS.map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-3 text-sm text-[var(--text-muted)]">
                <Icon size={16} className="text-violet-300" />
                {label}
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <span className="text-sm font-semibold text-white">Total</span>
            <span className="text-2xl font-bold text-white">
              {formatBRL(monthlyEquiv)}
              <span className="text-sm font-normal text-[var(--text-muted)]">/mês</span>
            </span>
          </div>
        </div>

        {/* Trust row */}
        <div className="mb-8 flex flex-wrap items-center justify-center gap-4 rounded-xl border border-white/[.07] bg-white/[.02] px-4 py-3 text-center text-xs text-[var(--text-muted)]">
          <span className="flex items-center gap-1">
            <Lock size={14} className="text-emerald-400" /> Pagamento seguro via Kiwify
          </span>
          <span>·</span>
          <span>Cancele quando quiser</span>
        </div>

        {/* Email notice */}
        <div className="mb-8 rounded-xl border border-cyan-400/20 bg-cyan-500/[.08] px-4 py-3 text-sm text-cyan-200">
          <p className="font-semibold">Use o mesmo e-mail da sua conta EnergyOS</p>
          <p className="mt-1 text-xs text-cyan-300/80">
            {user?.email || "seu e-mail"} — o Premium ativará automaticamente após a confirmação.
          </p>
        </div>

        {/* CTA */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={handleCheckout}
            disabled={isRedirecting || statusLoading || checkoutLinks === null || !selectedAvailable}
            className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 px-6 py-4 font-bold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {isRedirecting || checkoutLinks === null ? (
              <>
                <Loader2 size={16} className="mr-2 inline animate-spin" /> {checkoutLinks === null ? "Carregando..." : "Redirecionando..."}
              </>
            ) : (
              <>
                Ir para o pagamento seguro <ExternalLink size={16} className="ml-2 inline" />
              </>
            )}
          </button>
          {!selectedAvailable && checkoutLinks !== null && (
            <p className="rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-center text-sm text-[var(--text-muted)]">
              O plano {selectedPlan === "annual" ? "anual" : "mensal"} ainda não está disponível — volte em breve.
            </p>
          )}
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              <AlertCircle size={16} /> {error}
            </div>
          )}
          <Link
            href="/premium"
            className="block rounded-xl border border-white/15 bg-white/[.04] px-6 py-3 text-center font-semibold text-[var(--text)] transition hover:bg-white/[.08]"
          >
            Cancelar
          </Link>
        </div>

        {/* Footer */}
        <p className="mt-8 text-center text-xs text-[var(--text-faint)]">
          O pagamento é processado com segurança pela Kiwify. Você receberá um e-mail de confirmação.
        </p>
      </main>
    </AppShell>
  );
}
