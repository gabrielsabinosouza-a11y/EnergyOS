import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { claimPendingSubscriptions, getPremiumStatus } from "@/lib/db/subscriptions";

/**
 * Estado Premium do usuário autenticado: entitlements + assinatura ativa.
 * O cliente usa isso para refletir limites na UI — o servidor é quem aplica.
 */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId, email, emailVerified } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    if (emailVerified && email) {
      await claimPendingSubscriptions(profileId, email);
    }
    return jsonOk(await getPremiumStatus(profileId));
  });
}
