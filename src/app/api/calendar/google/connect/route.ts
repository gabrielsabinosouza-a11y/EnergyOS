import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonError } from "@/lib/http";
import { buildAuthUrl } from "@/lib/calendar-sync";

/**
 * GET /api/calendar/google/connect — inicia o OAuth do Google.
 * State assinado (HMAC) carrega o profileId; o callback não tem header de auth.
 */
function stateSecret(): string {
  return process.env.GOOGLE_TOKEN_ENC_KEY ?? process.env.KIWIFY_WEBHOOK_TOKEN ?? "";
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
    const a = Buffer.from(sig); const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return profileId;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    if (!stateSecret()) return jsonError(500, "OAuth state secret não configurado.");
    const url = buildAuthUrl(signOAuthState(profileId));
    if (!url) return jsonError(500, "Google OAuth não configurado (GOOGLE_CLIENT_ID/REDIRECT_URI).");
    return NextResponse.redirect(url, 302);
  });
}

/** POST — retorna a URL de consentimento (o cliente navega para ela).
 *  Necessário porque a navegação top-level não envia o Bearer token. */
export async function POST(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    if (!stateSecret()) return jsonError(500, "OAuth state secret não configurado.");
    const url = buildAuthUrl(signOAuthState(profileId));
    if (!url) return jsonError(500, "Google OAuth não configurado (GOOGLE_CLIENT_ID/REDIRECT_URI).");
    return NextResponse.json({ url });
  });
}
