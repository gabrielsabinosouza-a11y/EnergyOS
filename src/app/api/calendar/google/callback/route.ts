import type { NextRequest } from "next/server";
import { verifyOAuthState } from "@/lib/calendar-oauth-state";
import { exchangeCode, upsertConnection } from "@/lib/calendar-sync";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { parseProfileId } from "@/lib/db/validation";

/**
 * GET /api/calendar/google/callback — retorno do Google.
 * Troca o code, salva os tokens criptografados e volta para Configurações.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");
  const back = (q: string) => Response.redirect(new URL(`/configuracoes?calendar=${q}`, url.origin), 302);

  if (oauthError) return back(`error:${oauthError}`);
  if (!code || !state) return back("error:missing_params");
  const profileId = verifyOAuthState(state);
  if (!profileId) return back("error:invalid_state");

  try {
    parseProfileId(profileId);
    await ensureUserBootstrap(profileId);
    const tokens = await exchangeCode(code);
    const { getConnection } = await import("@/lib/calendar-sync");
    const existing = await getConnection(profileId);
    await upsertConnection(profileId, tokens, existing?.refresh_token_enc ?? null);
    // Primeira sync em background — não bloqueia o redirect.
    const { runSync } = await import("@/lib/calendar-sync");
    runSync(profileId).catch(() => {});
    return back("connected");
  } catch (error) {
    console.error("[calendar-callback]", error);
    return back("error:exchange_failed");
  }
}
