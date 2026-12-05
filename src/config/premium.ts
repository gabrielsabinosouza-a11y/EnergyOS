/**
 * Configuração central do EnergyOS Premium — FONTE ÚNICA DE VERDADE.
 *
 * Todos os limites, preços e flags de entitlement vivem aqui para que a página
 * /premium, a Loja, as Configurações e o servidor leiam os MESMOS valores.
 * Ajuste os placeholders abaixo quando os valores reais forem definidos.
 *
 * Preços estão em REAIS (number). URLs de checkout vêm de env vars
 * NEXT_PUBLIC_KIWIFY_CHECKOUT_URL_MONTHLY / _ANNUAL (ver .env.example).
 */

export const PREMIUM_PRICES = {
  /** PLACEHOLDER — preço mensal em BRL. */
  monthlyBRL: 19.9,
  /** PLACEHOLDER — preço anual em BRL. */
  annualBRL: 199.9,
} as const;

/** Economia do plano anual vs. 12× mensal, em % (calculado, exibido na UI). */
export function annualSavingsPercent(): number {
  const monthlyTotal = PREMIUM_PRICES.monthlyBRL * 12;
  return Math.max(0, Math.round((1 - PREMIUM_PRICES.annualBRL / monthlyTotal) * 100));
}

export const KIWIFY_CHECKOUT_URLS = {
  monthly: process.env.NEXT_PUBLIC_KIWIFY_CHECKOUT_URL_MONTHLY ?? "",
  annual: process.env.NEXT_PUBLIC_KIWIFY_CHECKOUT_URL_ANNUAL ?? "",
} as const;

/** Link da área do cliente Kiwify (cancelamento/autogestão da assinatura). */
export const KIWIFY_CUSTOMER_AREA_URL =
  process.env.NEXT_PUBLIC_KIWIFY_CUSTOMER_AREA_URL ?? "https://kiwify.com.br";

/** Link da política de reembolso (FAQ). */
export const REFUND_POLICY_URL =
  process.env.NEXT_PUBLIC_REFUND_POLICY_URL ?? "https://kiwify.com.br";

/* ------------------------------------------------------------------ */
/*  Limites e regras — PLACEHOLDERS ajustáveis                          */
/* ------------------------------------------------------------------ */

export const SHIELD_SLOTS_FREE = 3;
export const SHIELD_SLOTS_PREMIUM = 5;

/** Janela para reparar a sequência perdida (horas desde a quebra). */
export const STREAK_REPAIR_WINDOW_HOURS = 48;
/** Máximo de reparos de sequência por período de 7 dias. */
export const STREAK_REPAIR_LIMIT_PER_PERIOD = 1;

/** Máximo de dias de modo férias por ano (protege a sequência sem check-in). */
export const VACATION_MAX_DAYS_PER_YEAR = 30;

/** Tamanho máximo do arquivo de música enviada para o timer de foco (MB). */
export const MUSIC_MAX_FILE_MB = 15;

/** Duração máxima de uma sessão de foco pausável por modo férias? Não — férias
 *  apenas congela a sequência; mantido aqui para documentação de produto. */
export const PREMIUM_SYNC_INTERVAL_MINUTES = 15;

export type PremiumPlan = "monthly" | "annual";
export type SubscriptionStatus = "active" | "late" | "canceled" | "ended";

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
