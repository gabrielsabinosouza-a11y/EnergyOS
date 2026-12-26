/**
 * Configuração central do EnergyOS Premium — FONTE ÚNICA DE VERDADE.
 *
 * Todos os limites, preços e flags de entitlement vivem aqui para que a página
 * /premium, a Loja, as Configurações e o servidor leiam os MESMOS valores.
 * Preços e URLs públicos vêm da configuração do deploy, sem valores fictícios.
 */

function priceFromEnv(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function httpsUrl(value: string | undefined): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

export const PREMIUM_PRICES = {
  /** Preço mensal em BRL — env NEXT_PUBLIC_PREMIUM_MONTHLY_PRICE_BRL, default R$ 20,00. */
  monthlyBRL: priceFromEnv(process.env.NEXT_PUBLIC_PREMIUM_MONTHLY_PRICE_BRL) ?? 20,
  /** Preço anual em BRL — env NEXT_PUBLIC_PREMIUM_ANNUAL_PRICE_BRL, default R$ 200,00. */
  annualBRL: priceFromEnv(process.env.NEXT_PUBLIC_PREMIUM_ANNUAL_PRICE_BRL) ?? 200,
} as const;

/** Economia do plano anual vs. 12× mensal, em % (calculado, exibido na UI). */
export function annualSavingsPercent(): number {
  if (PREMIUM_PRICES.monthlyBRL === null || PREMIUM_PRICES.annualBRL === null) return 0;
  const monthlyTotal = PREMIUM_PRICES.monthlyBRL * 12;
  return Math.max(0, Math.round((1 - PREMIUM_PRICES.annualBRL / monthlyTotal) * 100));
}

export const KIWIFY_CHECKOUT_URLS = {
  monthly:
    process.env.NEXT_PUBLIC_KIWIFY_MONTHLY_CHECKOUT_URL
    ?? process.env.NEXT_PUBLIC_KIWIFY_CHECKOUT_URL_MONTHLY
    ?? "",
  annual:
    process.env.NEXT_PUBLIC_KIWIFY_ANNUAL_CHECKOUT_URL
    ?? process.env.NEXT_PUBLIC_KIWIFY_CHECKOUT_URL_ANNUAL
    ?? "",
} as const;

/** Link da área do cliente Kiwify (cancelamento/autogestão da assinatura). */
export const KIWIFY_CUSTOMER_AREA_URL = httpsUrl(process.env.NEXT_PUBLIC_KIWIFY_CUSTOMER_AREA_URL);

/** Link da política de reembolso (FAQ). */
export const REFUND_POLICY_URL = httpsUrl(process.env.NEXT_PUBLIC_REFUND_POLICY_URL);

/* ------------------------------------------------------------------ */
/*  Limites e regras — PLACEHOLDERS ajustáveis                          */
/* ------------------------------------------------------------------ */

export const SHIELD_SLOTS_FREE = 3;
export const SHIELD_SLOTS_PREMIUM = 5;



/** Máximo de poções de XP em dobro guardadas no inventário (plano grátis). */
export const XP_BOOST_SLOTS_FREE = 2;
/** Premium libera +1 slot de poção de XP em dobro no inventário. */
export const XP_BOOST_SLOTS_PREMIUM = XP_BOOST_SLOTS_FREE + 1;

/** Teto de poções de XP em dobro que o plano do usuário permite guardar. */
export function xpBoostMaxSlots(isPremium: boolean): number {
  return isPremium ? XP_BOOST_SLOTS_PREMIUM : XP_BOOST_SLOTS_FREE;
}

/** Duração máxima de uma sessão de foco pausável por modo férias? Não — férias
 *  apenas congela a sequência; mantido aqui para documentação de produto. */
export const PREMIUM_SYNC_INTERVAL_MINUTES = 15;

export type PremiumPlan = "weekly" | "monthly" | "bimonthly" | "quarterly" | "semiannual" | "annual";
export type SubscriptionStatus = "active" | "late" | "canceled" | "ended" | "refunded" | "charged_back";

/**
 * Fator de conversão de cada frequência de cobrança para o equivalente mensal
 * (usado no MRR do painel admin). Valores em meses por ciclo.
 */
export const PLAN_CYCLE_MONTHS: Record<PremiumPlan, number> = {
  weekly: 7 / 30.4375,
  monthly: 1,
  bimonthly: 2,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

/** Providers que representam cortesia (não são receita). */
export const COURTESY_PROVIDERS = ["courtesy", "dev", "comp"] as const;

/**
 * Status que ainda concedem acesso (enquanto access_until estiver no futuro):
 * - active:   assinatura em dia.
 * - late:     renovação falhou, mas o período já pago continua válido.
 * - canceled: não renova mais, mas mantém acesso até access_until.
 * - ended:    encerrada — sem acesso.
 */
export const ACCESS_GRANTING_STATUSES: readonly SubscriptionStatus[] = [
  "active",
  "late",
  "canceled",
];