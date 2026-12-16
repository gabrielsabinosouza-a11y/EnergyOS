import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export const GOOGLE_OAUTH_STATE_COOKIE = "energyos-google-oauth-state";
const STATE_TTL_MS = 10 * 60_000;

function stateSecret(): string {
  return process.env.GOOGLE_OAUTH_STATE_SECRET ?? "";
}

export function oauthStateSecretConfigured(): boolean {
  return stateSecret().length >= 32;
}

export function signOAuthState(profileId: string, now = Date.now()): string {
  const secret = stateSecret();
  if (secret.length < 32) throw new Error("Google OAuth state secret is not configured.");
  const payload = Buffer.from(JSON.stringify({
    profileId,
    expiresAt: now + STATE_TTL_MS,
    nonce: randomBytes(24).toString("base64url"),
  })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

/** State is valid only in the browser that initiated the OAuth redirect. */
export function verifyOAuthState(state: string, cookieState: string | undefined, now = Date.now()): string | null {
  try {
    if (!cookieState || state.length !== cookieState.length) return null;
    const stateBytes = Buffer.from(state);
    const cookieBytes = Buffer.from(cookieState);
    if (stateBytes.length !== cookieBytes.length || !timingSafeEqual(stateBytes, cookieBytes)) return null;

    const separator = state.lastIndexOf(".");
    if (separator <= 0) return null;
    const payload = state.slice(0, separator);
    const signature = state.slice(separator + 1);
    const secret = stateSecret();
    if (secret.length < 32 || !signature) return null;
    const expected = createHmac("sha256", secret).update(payload).digest();
    const supplied = Buffer.from(signature, "base64url");
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;

    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      profileId?: unknown;
      expiresAt?: unknown;
      nonce?: unknown;
    };
    if (typeof decoded.profileId !== "string" || !decoded.profileId) return null;
    if (typeof decoded.expiresAt !== "number" || decoded.expiresAt <= now) return null;
    if (typeof decoded.nonce !== "string" || decoded.nonce.length < 16) return null;
    return decoded.profileId;
  } catch {
    return null;
  }
}
