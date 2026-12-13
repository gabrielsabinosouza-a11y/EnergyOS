import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Helpers puros do fluxo "Comprei com outro e-mail" (vínculo de compra Kiwify).
 * Sem acesso a banco — testáveis isoladamente. A persistência fica em
 * src/lib/db/subscriptions.ts.
 */

export const CLAIM_CODE_LENGTH = 6;
export const CLAIM_CODE_TTL_MINUTES = 10;
export const CLAIM_MAX_ATTEMPTS = 5;
/** Janela de reenvio mínimo entre pedidos de código (segundos). */
export const CLAIM_RESEND_COOLDOWN_SECONDS = 60;
/** Rate limits por janela de 1 hora. */
export const CLAIM_RATE_LIMIT = {
  perUserPerHour: 3,
  perEmailPerHour: 5,
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normaliza e valida o e-mail do comprador (lowercase + trim). */
export function normalizeBuyerEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

/** Código numérico de 6 dígitos, criptograficamente seguro. */
export function generateClaimCode(): string {
  return String(randomInt(0, 10 ** CLAIM_CODE_LENGTH)).padStart(CLAIM_CODE_LENGTH, "0");
}

export function isValidClaimCodeFormat(value: unknown): value is string {
  return typeof value === "string" && new RegExp(`^\\d{${CLAIM_CODE_LENGTH}}$`).test(value.trim());
}

/**
 * Hash do código: HMAC-SHA256 sobre profileId:email:code com segredo do
 * servidor. O código puro nunca é persistido.
 */
export function hashClaimCode(profileId: string, email: string, code: string): string {
  const secret =
    process.env.PREMIUM_LINK_CODE_SECRET ??
    process.env.KIWIFY_WEBHOOK_TOKEN ??
    (process.env.NODE_ENV === "production" ? undefined : "premium-link-dev-secret");
  if (!secret) {
    throw new Error("PREMIUM_LINK_CODE_SECRET (or KIWIFY_WEBHOOK_TOKEN) must be set in production.");
  }
  return createHmac("sha256", secret)
    .update(`${profileId}:${email.trim().toLowerCase()}:${code}`)
    .digest("hex");
}

/** Comparação em tempo constante entre o hash esperado e o armazenado. */
export function claimCodeMatches(
  storedHash: string,
  profileId: string,
  email: string,
  code: string,
): boolean {
  const expected = Buffer.from(hashClaimCode(profileId, email, code), "hex");
  const actual = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export type ClaimRateLimitVerdict =
  | { ok: true }
  | { ok: false; scope: "user" | "email" };

/**
 * Avalia os contadores da janela de 1h (já agregados pelo banco).
 * Retorna qual limite estourou para mensagem pt-BR específica.
 */
export function evaluateClaimRateLimits(counts: {
  userLastHour: number;
  emailLastHour: number;
}): ClaimRateLimitVerdict {
  if (counts.userLastHour >= CLAIM_RATE_LIMIT.perUserPerHour) {
    return { ok: false, scope: "user" };
  }
  if (counts.emailLastHour >= CLAIM_RATE_LIMIT.perEmailPerHour) {
    return { ok: false, scope: "email" };
  }
  return { ok: true };
}

export function claimRateLimitMessage(scope: "user" | "email"): string {
  return scope === "user"
    ? "Muitos códigos solicitados. Tente novamente em alguns minutos."
    : "Muitos códigos solicitados para este e-mail. Tente novamente mais tarde.";
}

/** Template do e-mail de verificação (pt-BR, sem links). */
export function claimCodeEmail(code: string): { subject: string; text: string; html: string } {
  const minutes = CLAIM_CODE_TTL_MINUTES;
  return {
    subject: "Seu código de verificação do EnergyOS",
    text: [
      `Seu código de verificação do EnergyOS é ${code}.`,
      ``,
      `Ele expira em ${minutes} minutos.`,
      `Se não foi você, ignore este e-mail.`,
    ].join("\n"),
    html: [
      `<p>Seu código de verificação do EnergyOS é:</p>`,
      `<p style="font-size:32px;font-weight:bold;letter-spacing:8px;margin:16px 0">${code}</p>`,
      `<p>Ele expira em ${minutes} minutos.</p>`,
      `<p>Se não foi você, ignore este e-mail.</p>`,
    ].join(""),
  };
}
