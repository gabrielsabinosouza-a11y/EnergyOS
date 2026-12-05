"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  useScroll,
  useMotionValueEvent,
} from "framer-motion";
import {
  Shield,
  Palmtree,
  Wrench,
  Music,
  CalendarSync,
  Sparkles,
  Check,
  X,
  ChevronDown,
  ExternalLink,
  Loader2,
  AlertCircle,
  Eye,
  EyeOff,
  Infinity as InfinityIcon,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useAuthRedirect } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import { PremiumBadge } from "@/components/premium-badge";
import { PremiumIcon } from "@/components/premium-icon";
import { getKiwifyCheckoutUrl } from "@/lib/kiwify-checkout";
import {
  PREMIUM_PRICES,
  annualSavingsPercent,
  KIWIFY_CHECKOUT_URLS,
  KIWIFY_CUSTOMER_AREA_URL,
  REFUND_POLICY_URL,
} from "@/config/premium";
import {
  PREMIUM_LIMITS,
  type PremiumStatus,
} from "@/lib/premium";
import type { PremiumPlan } from "@/config/premium";

/* ------------------------------------------------------------------ */
/*  Dados                                                              */
/* ------------------------------------------------------------------ */

const BENEFITS = [
  {
    icon: PremiumIcon,
    title: "Selo Premium ao lado do seu nome",
    desc: "O ícone EnergyOS Premium visível no perfil, amigos, chat, grupos e rankings.",
  },
  {
    icon: Sparkles,
    title: "Temas exclusivos para o app",
    desc: "Visuais premium para o energyOS, sazonais e colecionáveis.",
  },
  {
    icon: Shield,
    title: `${PREMIUM_LIMITS.SHIELD_SLOTS_PREMIUM} espaços de escudo`,
    desc: `O plano grátis tem ${PREMIUM_LIMITS.SHIELD_SLOTS_FREE}. Premium libera +2 espaços — os escudos continuam comprados com moedas na Loja.`,
  },
  {
    icon: Palmtree,
    title: "Modo férias",
    desc: `Pause sua sequência por até ${PREMIUM_LIMITS.VACATION_MAX_DAYS_PER_YEAR} dias por ano sem perder o progresso.`,
  },
  {
    icon: Wrench,
    title: "Reparo de sequência",
    desc: `Recupere uma sequência perdida em até ${PREMIUM_LIMITS.STREAK_REPAIR_WINDOW_HOURS}h — ${PREMIUM_LIMITS.STREAK_REPAIR_LIMIT_PER_PERIOD}x por semana.`,
  },
  {
    icon: Music,
    title: "Sua própria música no foco",
    desc: `Envie sua playlist (até ${PREMIUM_LIMITS.MUSIC_MAX_FILE_MB} MB) — os arquivos ficam só no seu dispositivo.`,
  },
  {
    icon: InfinityIcon,
    title: "Sem anúncios",
    desc: "Foco total, sem distrações.",
  },
  {
    icon: CalendarSync,
    title: "Sincronização com Google Calendar",
    desc: "Suas tarefas e sessões de foco aparecem no seu calendário — e o contrário também.",
  },
];

const COMPARISON: { label: string; free: string | boolean; premium: string | boolean }[] = [
  { label: "Selo Premium no perfil e rankings", free: false, premium: true },
  { label: "Espaços de escudo", free: `${PREMIUM_LIMITS.SHIELD_SLOTS_FREE}`, premium: `${PREMIUM_LIMITS.SHIELD_SLOTS_PREMIUM}` },
  { label: "Modo férias", free: false, premium: true },
  { label: "Reparo de sequência", free: false, premium: true },
  { label: "Música própria no timer", free: false, premium: true },
  { label: "Temas exclusivos", free: false, premium: true },
  { label: "Google Calendar sync", free: false, premium: true },
  { label: "Anúncios", free: "Com anúncios", premium: "Sem anúncios" },
];

const FAQS = [
  {
    q: "Como funciona a assinatura?",
    a: "Você escolhe mensal ou anual e conclui o pagamento no checkout seguro da Kiwify. A assinatura e as cobranças recorrentes são gerenciadas pela Kiwify; o EnergyOS libera o Premium após a confirmação enviada pelo webhook.",
  },
  {
    q: "Como cancelar?",
    a: "A gestão e o cancelamento são feitos pela Kiwify, usando o fluxo/link informado por ela na compra. Ao cancelar, você mantém o acesso até o fim do período já pago — nada é apagado.",
  },
  {
    q: "O que acontece quando a assinatura termina?",
    a: "O selo some, os temas voltam ao padrão e a sincronização de calendário pausa — mas seus escudos comprados continuam funcionando, e nenhum dado é apagado. Ao reassinar, tudo volta.",
  },
  {
    q: "Quais formas de pagamento?",
    a: "As formas disponíveis para o plano escolhido aparecem no checkout seguro da Kiwify.",
  },
  {
    q: "Tem reembolso?",
    a: "Sim — veja a política de reembolso da Kiwify. Compras têm direito de arrependimento legal em até 7 dias.",
  },
  {
    q: "Preciso de ajuda?",
    a: "Fale com o suporte pelo e-mail de contato do energyOS ou pela área do cliente Kiwify.",
  },
];

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}
function subscriptionStatusLabel(status: string) {
  switch (status) {
    case "active": return "Ativa";
    case "late": return "Pagamento em atraso";
    case "canceled": return "Cancelada — acesso até o fim do período pago";
    case "ended": return "Encerrada";
    default: return status;
  }
}
function secureExternalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Sub-componentes                                                    */
/* ------------------------------------------------------------------ */

function PremiumHero({ reduced }: { reduced: boolean }) {
  return (
    <div className="relative mx-auto h-44 w-44 sm:h-56 sm:w-56" aria-hidden="true">
      {/* halo */}
      <div
        className="absolute inset-0 rounded-full blur-2xl"
        style={{ background: "radial-gradient(circle, rgba(139,92,246,.5), rgba(34,211,238,.25) 55%, transparent 75%)" }}
      />
      <motion.div
        className="absolute inset-0 flex items-center justify-center"
        animate={reduced ? undefined : { y: [0, -10, 0], rotate: [0, 4, -3, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      >
        <PremiumIcon
          size={144}
          alt=""
          className="drop-shadow-[0_0_44px_rgba(139,92,246,.5)]"
        />
      </motion.div>
      {/* partículas */}
      {!reduced && [0, 1, 2, 3, 4, 5].map((i) => (
        <motion.span
          key={i}
          className="absolute h-1.5 w-1.5 rounded-full bg-cyan-300"
          style={{
            left: `${15 + i * 14}%`,
            top: `${10 + (i % 3) * 30}%`,
            boxShadow: "0 0 8px rgba(34,211,238,.9)",
          }}
          animate={{ y: [0, -18, 0], opacity: [0.3, 1, 0.3] }}
          transition={{ duration: 3 + i * 0.4, repeat: Infinity, delay: i * 0.5 }}
        />
      ))}
    </div>
  );
}

function PlanCard({
  plan,
  selected,
  onSelect,
  onCheckout,
  reduced,
}: {
  plan: PremiumPlan;
  selected: boolean;
  onSelect: () => void;
  onCheckout: (plan: PremiumPlan) => void;
  reduced: boolean;
}) {
  const isAnnual = plan === "annual";
  const price = isAnnual ? PREMIUM_PRICES.annualBRL : PREMIUM_PRICES.monthlyBRL;
  const monthlyEquiv = isAnnual && price !== null ? price / 12 : price;
  const savings = annualSavingsPercent();
  return (
    <div
      className={`relative w-full rounded-2xl border p-5 transition-all duration-300 ${selected ? "border-violet-400/60 bg-violet-500/[.08]" : "border-white/10 bg-white/[.03] hover:border-white/25 hover:bg-white/[.05]"}`}
      style={selected ? { boxShadow: "0 0 0 1px rgba(167,139,250,.4), 0 0 40px rgba(139,92,246,.25), inset 0 1px 0 rgba(255,255,255,.08)" } : undefined}
    >
      {isAnnual && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow-[0_0_16px_rgba(139,92,246,.6)]">
          Melhor valor
        </span>
      )}
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex w-full items-start justify-between rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
      >
        <div>
          <p className="text-sm font-semibold text-white">{isAnnual ? "Anual" : "Mensal"}</p>
          <p className="mt-3 text-3xl font-bold tracking-tight text-white">
            {monthlyEquiv === null
              ? "Preço no checkout"
              : <>{formatBRL(monthlyEquiv)}<span className="text-sm font-normal text-[var(--text-muted)]">/mês</span></>}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {isAnnual
              ? price === null ? "Cobrança anual recorrente via Kiwify" : `${formatBRL(price)} cobrados por ano`
              : "Cobrança mensal recorrente via Kiwify"}
          </p>
        </div>
        <motion.span
          animate={selected && !reduced ? { scale: [1, 1.15, 1] } : undefined}
          transition={{ duration: 0.4 }}
          className={`grid h-6 w-6 place-items-center rounded-full border transition-colors ${selected ? "border-violet-300 bg-violet-500 text-white" : "border-white/20 text-transparent"}`}
        >
          <Check size={14} strokeWidth={3} />
        </motion.span>
      </button>
      {isAnnual && price !== null && PREMIUM_PRICES.monthlyBRL !== null && (
        <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
          Economize {savings}% vs. mensal
        </p>
      )}
      <button
        type="button"
        onClick={() => onCheckout(plan)}
        className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 px-4 py-3 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
      >
        Assinar plano {isAnnual ? "anual" : "mensal"} <ExternalLink size={15} />
      </button>
      <p className="mt-3 text-center text-[11px] text-[var(--text-muted)]">Pagamento processado com segurança pela Kiwify</p>
    </div>
  );
}

function FaqItem({ q, a, open, onToggle, reduced }: { q: string; a: string; open: boolean; onToggle: () => void; reduced: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-white/[.07] bg-white/[.02]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-medium text-[var(--text)] transition-colors hover:bg-white/[.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-400"
      >
        {q}
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduced ? 0 : 0.25 }}>
          <ChevronDown size={16} className="shrink-0 text-[var(--text-muted)]" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.25, ease: "easeInOut" }}
          >
            <p className="px-5 pb-4 text-sm leading-relaxed text-[var(--text-muted)]">{a}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Página                                                             */
/* ------------------------------------------------------------------ */

export default function PremiumPage() {
  const { user, loading } = useAuthRedirect({ ifGuest: "/" });
  const reduced = useReducedMotion() ?? false;
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [plan, setPlan] = useState<PremiumPlan>("annual");
  const [claiming, setClaiming] = useState(false);
  const [claimMsg, setClaimMsg] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkEmail, setLinkEmail] = useState("");
  const [linkCode, setLinkCode] = useState("");
  const [linkCodeSent, setLinkCodeSent] = useState(false);
  const [linkMessage, setLinkMessage] = useState("");
  const [linkLoading, setLinkLoading] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [showSticky, setShowSticky] = useState(false);
  const heroRef = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll();

  useMotionValueEvent(scrollY, "change", () => {
    const el = heroRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setShowSticky(rect.bottom < 0);
  });

  useEffect(() => {
    let active = true;
    api
      .getPremiumStatus()
      .then((s) => active && setStatus(s))
      .catch(() => active && setLoadError(true));
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const isPremium = status?.entitlements.isPremium === true;
  const savings = annualSavingsPercent();
  const customerAreaUrl = secureExternalUrl(KIWIFY_CUSTOMER_AREA_URL);
  const refundPolicyUrl = secureExternalUrl(REFUND_POLICY_URL);

  function handleCheckout(selectedPlan: PremiumPlan) {
    setCheckoutError("");
    const checkout = getKiwifyCheckoutUrl(selectedPlan, KIWIFY_CHECKOUT_URLS);
    if (!checkout) {
      setCheckoutError(`O checkout ${selectedPlan === "annual" ? "anual" : "mensal"} ainda não está configurado. Tente novamente mais tarde.`);
      return;
    }
    window.location.assign(checkout);
  }

  async function handleClaim() {
    setClaiming(true);
    setClaimMsg("");
    try {
      const res = await api.claimPremium();
      setStatus({ entitlements: res.entitlements, subscription: res.subscription });
      setClaimMsg(
        res.claimed > 0
          ? res.entitlements.isPremium
            ? "Assinatura vinculada! Bem-vindo ao Premium."
            : "Compra encontrada, mas o período já encerrou."
          : "Nenhuma compra pendente encontrada para este e-mail ainda.",
      );
    } catch {
      setClaimMsg("Não foi possível verificar agora. Tente novamente em instantes.");
    } finally {
      setClaiming(false);
    }
  }

  async function handlePremiumLink() {
    setLinkLoading(true);
    setLinkMessage("");
    try {
      if (!linkCodeSent) {
        await api.linkPremium({ action: "request", email: linkEmail });
        setLinkCodeSent(true);
        setLinkMessage("Se houver uma compra elegível para esse e-mail, enviaremos um código.");
      } else {
        await api.linkPremium({ action: "verify", email: linkEmail, code: linkCode });
        const refreshed = await api.getPremiumStatus();
        setStatus(refreshed);
        setLinkMessage(refreshed.entitlements.isPremium
          ? "Assinatura vinculada e Premium ativado."
          : "Código confirmado, mas não há período Premium ativo.");
        setLinkCodeSent(false);
        setLinkCode("");
      }
    } catch (error) {
      setLinkMessage(error instanceof Error ? error.message : "Não foi possível vincular a compra agora.");
    } finally {
      setLinkLoading(false);
    }
  }

  const cta = (
    <button
      type="button"
      onClick={() => handleCheckout(plan)}
      className="group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-2xl px-8 py-4 text-sm font-bold text-white transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
      style={{
        background: "linear-gradient(120deg,#7c3aed,#6366f1 50%,#22d3ee)",
        boxShadow: "0 0 30px rgba(139,92,246,.45), 0 8px 30px rgba(34,211,238,.2)",
      }}
    >
      {!reduced && (
        <motion.span
          className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/30 to-transparent"
          animate={{ x: ["0%", "200%"] }}
          transition={{ duration: 2.8, repeat: Infinity, repeatDelay: 2 }}
        />
      )}
      <PremiumIcon size={22} alt="" />
      Continuar com plano {plan === "annual" ? "anual" : "mensal"}
    </button>
  );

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
      <main className="mx-auto w-full max-w-5xl px-4 pb-32 sm:px-6">
        {/* ── HERO ─────────────────────────────────────────── */}
        <div ref={heroRef} className="relative pt-10 text-center sm:pt-14">
          <PremiumHero reduced={reduced} />
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <p className="eyebrow mb-3">ENERGYOS PREMIUM</p>
            <h1 className="font-display mx-auto max-w-2xl text-4xl font-bold tracking-[-0.03em] text-white sm:text-5xl">
              Foque sem limites.
              <span className="block bg-gradient-to-r from-violet-400 via-indigo-400 to-cyan-300 bg-clip-text text-transparent">
                Evolua com estilo.
              </span>
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[var(--text-muted)] sm:text-base">
              Selo exclusivo, mais escudos, modo férias, reparo de sequência, música própria
              no timer e sincronização com Google Calendar.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {isPremium ? (
                <span className="inline-flex items-center gap-2 rounded-2xl bg-emerald-400/10 px-6 py-4 text-sm font-semibold text-emerald-300">
                  <PremiumIcon size={22} alt="" /> Você já é Premium
                </span>
              ) : (
                cta
              )}
              <a
                href="#beneficios"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/[.04] px-6 py-4 text-sm font-semibold text-[var(--text)] backdrop-blur transition hover:bg-white/[.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
              >
                Ver o que está incluso
              </a>
            </div>
          </motion.div>
        </div>

        {/* ── PAINEL PREMIUM (já assinante) ────────────────── */}
        {isPremium && status?.subscription ? (
          <motion.section
            initial={reduced ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass-card mt-12 p-6 sm:p-8"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="flex items-center gap-2 text-xl font-bold text-white">
                  <PremiumIcon size={26} alt="" /> Você é Premium
                </h2>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  Plano <strong className="text-white">{status.subscription.plan === "annual" ? "Anual" : "Mensal"}</strong>
                  {" · "}status <strong className="text-emerald-300">{subscriptionStatusLabel(status.subscription.status)}</strong>
                  {" · "}ativa até <strong className="text-white">{formatDate(status.subscription.accessUntil)}</strong>
                </p>
              </div>
              {customerAreaUrl ? (
                <a
                  href={customerAreaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[.04] px-4 py-2.5 text-sm font-semibold text-[var(--text)] transition hover:bg-white/[.08]"
                >
                  Gerenciar assinatura na Kiwify <ExternalLink size={14} />
                </a>
              ) : (
                <p className="max-w-sm text-xs text-[var(--text-muted)]">
                  Para gerenciar ou cancelar, use a área de gestão indicada pela Kiwify no e-mail da compra.
                </p>
              )}
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { href: "/configuracoes", label: "Temas premium", icon: Sparkles },
                { href: "/configuracoes", label: "Modo férias", icon: Palmtree },
                { href: "/configuracoes", label: "Google Calendar", icon: CalendarSync },
                { href: "/loja", label: "Música no foco", icon: Music },
              ].map(({ href, label, icon: Icon }) => (
                <Link
                  key={label}
                  href={href}
                  className="flex items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.02] px-4 py-3 text-sm text-[var(--text)] transition hover:border-violet-400/40 hover:bg-violet-500/[.06]"
                >
                  <Icon size={16} className="text-violet-300" /> {label}
                </Link>
              ))}
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.02] px-4 py-3">
              <span className="text-sm text-[var(--text-muted)]">Prévia do selo:</span>
              <span className="flex items-center gap-2 text-sm font-semibold text-white">
                Seu Nome <PremiumBadge />
              </span>
              {status.entitlements.showPremiumBadge ? (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-300"><Eye size={12} /> Visível para outros</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]"><EyeOff size={12} /> Oculto nas suas configurações</span>
              )}
            </div>
          </motion.section>
        ) : null}

        {/* ── PLANOS ───────────────────────────────────────── */}
        {!isPremium && (
          <section id="planos" className="mt-14 scroll-mt-24">
            <h2 className="text-center text-2xl font-bold tracking-tight text-white">Escolha seu plano</h2>
            <p className="mt-2 text-center text-sm text-[var(--text-muted)]">
              Cancele quando quiser · Pagamento seguro via Kiwify
            </p>
            <div className="mx-auto mt-8 grid max-w-2xl gap-4 sm:grid-cols-2">
              <PlanCard plan="monthly" selected={plan === "monthly"} onSelect={() => setPlan("monthly")} onCheckout={handleCheckout} reduced={reduced} />
              <PlanCard plan="annual" selected={plan === "annual"} onSelect={() => setPlan("annual")} onCheckout={handleCheckout} reduced={reduced} />
            </div>
            <div className="mt-6 flex flex-col items-center gap-4">
              {cta}
              {checkoutError && (
                <p role="alert" className="max-w-lg text-center text-sm text-amber-300">{checkoutError}</p>
              )}
              <button
                type="button"
                onClick={handleClaim}
                disabled={claiming}
                className="inline-flex items-center gap-2 text-sm text-[var(--text-muted)] underline-offset-4 transition hover:text-white hover:underline disabled:opacity-50"
              >
                {claiming && <Loader2 size={14} className="animate-spin" />}
                Já assinou? Atualizar status
              </button>
              {claimMsg && (
                <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <Zap size={12} className="text-amber-300" /> {claimMsg}
                </p>
              )}
              <button
                type="button"
                onClick={() => setLinkOpen((open) => !open)}
                className="text-sm text-cyan-200 underline-offset-4 hover:underline"
              >
                Comprou com outro e-mail?
              </button>
              {linkOpen && (
                <form
                  className="glass-card w-full max-w-lg space-y-3 p-4 text-left"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handlePremiumLink();
                  }}
                >
                  <label className="block text-xs text-[var(--text-muted)]">
                    E-mail usado na compra
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={linkEmail}
                      onChange={(event) => setLinkEmail(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2 text-sm text-white"
                    />
                  </label>
                  {linkCodeSent && (
                    <label className="block text-xs text-[var(--text-muted)]">
                      Código enviado para esse e-mail
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{8}"
                        maxLength={8}
                        required
                        value={linkCode}
                        onChange={(event) => setLinkCode(event.target.value)}
                        className="mt-1 w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2 text-sm tracking-[0.3em] text-white"
                      />
                    </label>
                  )}
                  <button
                    type="submit"
                    disabled={linkLoading}
                    className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {linkLoading ? "Verificando..." : linkCodeSent ? "Vincular compra" : "Enviar código seguro"}
                  </button>
                  <p role="status" aria-live="polite" className="text-xs text-[var(--text-muted)]">
                    {linkMessage || "O código comprova o acesso à caixa de e-mail usada na compra. Ele expira em 10 minutos."}
                  </p>
                </form>
              )}
              <p className="text-xs text-[var(--text-faint)]">O pagamento é concluído no checkout seguro da Kiwify. Preços e opções finais são exibidos antes da confirmação.</p>
            </div>
          </section>
        )}

        {/* ── BENEFÍCIOS ───────────────────────────────────── */}
        <section id="beneficios" className="mt-20 scroll-mt-24">
          <h2 className="text-center text-2xl font-bold tracking-tight text-white">Tudo que o Premium libera</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {BENEFITS.map(({ icon: Icon, title, desc }, i) => (
              <motion.div
                key={title}
                initial={reduced ? false : { opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.4, delay: (i % 4) * 0.06 }}
                className="glass-card group p-5 transition-transform duration-300 hover:-translate-y-1"
              >
                <div
                  className="mb-3 grid h-10 w-10 place-items-center rounded-xl transition-shadow group-hover:shadow-[0_0_20px_rgba(139,92,246,.4)]"
                  style={{ background: "linear-gradient(135deg,rgba(124,58,237,.25),rgba(34,211,238,.15))" }}
                >
                  <Icon size={18} className="text-violet-300" />
                </div>
                <h3 className="text-sm font-semibold text-white">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">{desc}</p>
              </motion.div>
            ))}
          </div>
        </section>

        {/* ── COMPARAÇÃO ───────────────────────────────────── */}
        <section className="mt-20">
          <h2 className="text-center text-2xl font-bold tracking-tight text-white">Grátis vs Premium</h2>
          <div className="glass-card mt-8 overflow-hidden p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[.08] text-left">
                  <th className="px-5 py-4 font-medium text-[var(--text-muted)]">Recurso</th>
                  <th className="px-5 py-4 text-center font-medium text-[var(--text-muted)]">Grátis</th>
                  <th className="px-5 py-4 text-center font-semibold text-violet-300">
                    <span className="inline-flex items-center gap-1.5 align-middle">
                      <PremiumIcon size={16} alt="" /> Premium
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((row) => (
                  <tr key={row.label} className="border-b border-white/[.04] last:border-0">
                    <td className="px-5 py-3.5 text-[var(--text)]">{row.label}</td>
                    <td className="px-5 py-3.5 text-center">
                      {typeof row.free === "boolean" ? (
                        row.free ? <Check size={16} className="mx-auto text-emerald-400" /> : <X size={16} className="mx-auto text-[var(--text-faint)]" />
                      ) : (
                        <span className="text-[var(--text-muted)]">{row.free}</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      {typeof row.premium === "boolean" ? (
                        row.premium ? <Check size={16} className="mx-auto text-violet-300" /> : <X size={16} className="mx-auto text-[var(--text-faint)]" />
                      ) : (
                        <span className="font-semibold text-violet-300">{row.premium}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── FAQ ──────────────────────────────────────────── */}
        <section className="mt-20">
          <h2 className="text-center text-2xl font-bold tracking-tight text-white">Perguntas frequentes</h2>
          <div className="mx-auto mt-8 max-w-2xl space-y-3">
            {FAQS.map((f, i) => (
              <FaqItem
                key={f.q}
                q={f.q}
                a={f.a}
                open={openFaq === i}
                onToggle={() => setOpenFaq(openFaq === i ? null : i)}
                reduced={reduced}
              />
            ))}
            <p className="pt-2 text-center text-xs text-[var(--text-faint)]">
              Reembolso: {refundPolicyUrl
                ? <a href={refundPolicyUrl} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-white hover:underline">política de reembolso</a>
                : "consulte a política apresentada pela Kiwify no checkout."}
            </p>
          </div>
        </section>

        {/* ── CTA FINAL ────────────────────────────────────── */}
        {!isPremium && (
          <section className="mt-20">
            <div
              className="relative overflow-hidden rounded-3xl p-8 text-center sm:p-12"
              style={{
                background: "linear-gradient(135deg, rgba(124,58,237,.18), rgba(34,211,238,.12))",
                border: "1px solid rgba(139,92,246,.3)",
                boxShadow: "0 0 60px rgba(139,92,246,.2)",
              }}
            >
              <PremiumHero reduced />
              <h2 className="mt-2 text-2xl font-bold text-white sm:text-3xl">Pronto para o próximo nível?</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-muted)]">
                {plan === "annual"
                  ? PREMIUM_PRICES.annualBRL === null
                    ? "Cobrança anual recorrente via Kiwify."
                    : `Cobrança anual de ${formatBRL(PREMIUM_PRICES.annualBRL)}${PREMIUM_PRICES.monthlyBRL !== null ? ` — economize ${savings}%.` : "."}`
                  : PREMIUM_PRICES.monthlyBRL === null
                    ? "Cobrança mensal recorrente via Kiwify."
                    : `Cobrança mensal de ${formatBRL(PREMIUM_PRICES.monthlyBRL)}.`}
              </p>
              <div className="mt-6 flex justify-center">{cta}</div>
            </div>
          </section>
        )}
      </main>

      {/* ── Sticky bottom CTA ─────────────────────────────── */}
      <AnimatePresence>
        {showSticky && !isPremium && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.3 }}
            className="fixed inset-x-0 bottom-20 z-40 border-t border-violet-400/20 bg-[#0a0f1e]/90 px-4 py-3 backdrop-blur-xl lg:bottom-0 lg:pl-[268px]"
          >
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate text-sm font-semibold text-white">
                  <PremiumIcon size={20} alt="" /> Premium
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {plan === "annual"
                    ? PREMIUM_PRICES.annualBRL === null ? "Anual via Kiwify" : `${formatBRL(PREMIUM_PRICES.annualBRL)}/ano`
                    : PREMIUM_PRICES.monthlyBRL === null ? "Mensal via Kiwify" : `${formatBRL(PREMIUM_PRICES.monthlyBRL)}/mês`}
                </p>
              </div>
              {cta}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {loadError && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2 text-xs text-red-300 backdrop-blur">
          <AlertCircle size={14} /> Não foi possível carregar seu status Premium.
        </div>
      )}
      {checkoutError && (
        <div role="alert" className="fixed bottom-4 left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border border-amber-400/30 bg-[#101427]/95 px-4 py-3 text-center text-xs text-amber-200 shadow-xl backdrop-blur">
          {checkoutError}
        </div>
      )}

    </AppShell>
  );
}
