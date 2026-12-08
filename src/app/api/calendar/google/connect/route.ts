import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonError } from "@/lib/http";
import { buildAuthUrl } from "@/lib/calendar-sync";
import {
  oauthStateSecretConfigured,
  signOAuthState,
} from "@/lib/calendar-oauth-state";

/**
 * GET /api/calendar/google/connect — inicia o OAuth do Google.
 * State assinado (HMAC) carrega o profileId; o callback não tem header de auth.
 */
export async function GET(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    if (!oauthStateSecretConfigured()) {
      return jsonError(500, "OAuth state secret não configurado.");
    }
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
    if (!oauthStateSecretConfigured()) {
      return jsonError(500, "OAuth state secret não configurado.");
    }
    const url = buildAuthUrl(signOAuthState(profileId));
    if (!url) return jsonError(500, "Google OAuth não configurado (GOOGLE_CLIENT_ID/REDIRECT_URI).");
    return NextResponse.json({ url });
  });
}
