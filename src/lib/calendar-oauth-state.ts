import { createHmac, timingSafeEqual } from "crypto";

/**
 * Estado assinado (HMAC) do fluxo OAuth do Google Calendar.
 *
 * O `state` carrega o profileId porque o callback do Google é uma navegação
 * top-level sem header de autenticação. Vive fora da route module —
 * Next.js só permite exports de handlers HTTP nas rotas.
 */

function stateSecret(): string {
  return process.env.GOOGLE_TOKEN_ENC_KEY ?? process.env.KIWIFY_WEBHOOK_TOKEN ?? "";
}

export function oauthStateSecretConfigured(): boolean {
  return Boolean(stateSecret());
}

export function signOAuthState(profileId: string): string {
  const exp = Date.now() + 10 * 60_000;
  const payload = `${profileId}.${exp}`;
  const sig = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  return Buffer.from(`${payload}.${sig}`).toString("base64url");
}

export function verifyOAuthState(state: string): string | null {
  try {
    const raw = Buffer.from(state, "base64url").toString("utf8");
    const [profileId, expStr, sig] = raw.split(".");
    if (!profileId || !expStr || !sig) return null;
    if (Number(expStr) < Date.now()) return null;
    const expected = createHmac("sha256", stateSecret()).update(`${profileId}.${expStr}`).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return profileId;
  } catch {
    return null;
  }
}
