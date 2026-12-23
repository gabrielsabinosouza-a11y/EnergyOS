import { NextRequest, NextResponse } from "next/server";
import { getEntitlements } from "@/lib/db/subscriptions";
import { verifyOAuthState, GOOGLE_OAUTH_STATE_COOKIE } from "@/lib/calendar-oauth-state";
import { exchangeCode, getConnection, googleAccountChanged, googleOAuthConfig, hasCalendarWriteScope, upsertConnection, runSync } from "@/lib/calendar-sync";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { parseProfileId } from "@/lib/db/validation";

/** OAuth return: validate the browser-bound state before exchanging the code. */
export async function GET(request: NextRequest) {
  console.log(`[calendar-callback] hit ${Date.now()}`);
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
  // URLSearchParams trata "+" como espaço (form-encoding), mas códigos OAuth
  // do Google podem conter "+" literal — restaurar para não corromper o code.
  const code = requestUrl.searchParams.get("code")?.replace(/ /g, "+") ?? null;
  if (!code) return back("error:missing_params");

  try {
    parseProfileId(profileId);
    await ensureUserBootstrap(profileId);
    const entitlements = await getEntitlements(profileId);
    if (!entitlements.canSyncGoogleCalendar) return back("error:premium_required");

    // Google auth codes são single-use e expiram rápido. Se o callback for
    // invocado de novo (refresh, retry, duplo redirect) depois de uma conexão
    // recente, evita um exchange_failed espúrio reportando "connected".
    const recent = await getConnection(profileId);
    const recentlyConnected = recent?.updated_at
      && Date.now() - new Date(recent.updated_at).getTime() < 3 * 60_000;
    // A reconnect to upgrade an old read-only grant must not be swallowed by
    // the duplicate-callback guard: only ignore when the recent connection is
    // already healthy and has write scope.
    const recentAlreadyUsable = recentlyConnected
      && recent?.last_sync_error !== "reconnect_required"
      && hasCalendarWriteScope(recent?.granted_scopes ?? null);
    if (recentAlreadyUsable) {
      console.log(`[calendar-callback] duplicate callback ignored (connected ${recent!.updated_at})`);
      return back("connected");
    }

    // Diagnóstico seguro: nunca logar o código completo, segredos ou tokens.
    const { redirectUri } = googleOAuthConfig();
    console.log(
      `[calendar-callback] exchanging code len=${code.length} prefix=${code.slice(0, 6)}… ` +
      `redirect_uri=${redirectUri} origin=${requestUrl.origin} profile=${profileId.slice(0, 8)}…`,
    );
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
    // Superfície o código de erro do Google no redirect para diagnóstico.
    // exchangeCode marca o erro com `googleError`; fallback: extrai o token
    // <error> da mensagem "Falha na troca do código Google: <error> (...)".
    const googleError = (error as { googleError?: string } | null)?.googleError
      ?? /troca do código Google: ([a-z_][a-z0-9_]*)/i.exec(detail)?.[1];
    return back(googleError ? `error:${googleError}` : "error:exchange_failed");
  }
}
