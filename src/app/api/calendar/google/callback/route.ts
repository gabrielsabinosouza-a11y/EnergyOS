import { NextRequest, NextResponse } from "next/server";
import { getEntitlements } from "@/lib/db/subscriptions";
import { verifyOAuthState, GOOGLE_OAUTH_STATE_COOKIE } from "@/lib/calendar-oauth-state";
import { exchangeCode, getConnection, googleAccountChanged, googleOAuthConfig, upsertConnection, runSync } from "@/lib/calendar-sync";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { parseProfileId } from "@/lib/db/validation";

/** OAuth return: validate the browser-bound state before exchanging the code. */
export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const callbackOrigin = googleOAuthConfig().redirectUri
    ? new URL(googleOAuthConfig().redirectUri!).origin
    : requestUrl.origin;
  const back = (result: string) => {
    const response = NextResponse.redirect(new URL(`/configuracoes?calendar=${result}`, callbackOrigin), 302);
    response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/calendar/google/callback",
      maxAge: 0,
    });
    return response;
  };

  const state = requestUrl.searchParams.get("state") ?? "";
  const cookieState = request.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  const profileId = verifyOAuthState(state, cookieState);
  if (!profileId) return back("error:invalid_state");

  const oauthError = requestUrl.searchParams.get("error");
  if (oauthError) return back(oauthError === "access_denied" ? "error:cancelled" : "error:oauth_failed");
  const code = requestUrl.searchParams.get("code");
  if (!code) return back("error:missing_params");

  try {
    parseProfileId(profileId);
    await ensureUserBootstrap(profileId);
    const entitlements = await getEntitlements(profileId);
    if (!entitlements.canSyncGoogleCalendar) return back("error:premium_required");

    const tokens = await exchangeCode(code);
    const existing = await getConnection(profileId);
    if (googleAccountChanged(existing?.google_email, tokens.email, Boolean(existing))) return back("error:account_mismatch");
    const reusableRefreshToken = existing?.last_sync_error === "reconnect_required"
      ? null
      : existing?.refresh_token_enc ?? null;
    await upsertConnection(profileId, tokens, reusableRefreshToken);
    void runSync(profileId).catch((error) => {
      console.error(`[calendar-callback] initial sync failed: ${String(error).slice(0, 200)}`);
    });
    return back("connected");
  } catch (error) {
    // Log seguro: mensagens de exchangeCode/upsertConnection trazem só códigos
    // de erro do Google e nomes de constraint — nunca tokens ou segredos.
    const detail = String(error instanceof Error ? error.message : error).slice(0, 200);
    console.error(`[calendar-callback] OAuth token exchange or connection setup failed: ${detail}`);
    return back("error:exchange_failed");
  }
}
