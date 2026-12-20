import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { claimPendingSubscriptions, getPremiumStatus } from "@/lib/db/subscriptions";

/**
 * POST /api/premium/claim — botão "Já assinou? Atualizar status".
 * Vincula compras Kiwify pendentes (webhook chegou antes do cadastro ou com
 * e-mail divergente) ao profile autenticado e devolve o status atualizado.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId, email, emailVerified } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const claimed = emailVerified && email
      ? await claimPendingSubscriptions(profileId, email)
      : 0;
    return jsonOk({ claimed, ...(await getPremiumStatus(profileId)) });
  });
}
