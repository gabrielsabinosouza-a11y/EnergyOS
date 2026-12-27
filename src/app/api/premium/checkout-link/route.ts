import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getKiwifyCheckoutUrl } from "@/lib/kiwify-checkout";
import type { PremiumPlan } from "@/config/premium";

/**
 * GET /api/premium/checkout-link
 *
 * Monta a URL de checkout da Kiwify NO SERVIDOR. As URLs podem viver em envs
 * server-side (KIWIFY_CHECKOUT_URL_MONTHLY/ANNUAL) ou públicas
 * (NEXT_PUBLIC_KIWIFY_*_CHECKOUT_URL) — o cliente nunca precisa conhecer nenhuma.
 * O tracking param s1 = profileId é adicionado aqui, onde o profileId é autoritativo.
 *
 * Resposta: { monthly: string|null, annual: string|null }
 */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId, email } = await requireAuth(request);
    await ensureUserBootstrap(profileId);

    const urls = {
      weekly: "",
      monthly:
        process.env.KIWIFY_CHECKOUT_URL_MONTHLY
        ?? process.env.NEXT_PUBLIC_KIWIFY_MONTHLY_CHECKOUT_URL
        ?? process.env.NEXT_PUBLIC_KIWIFY_CHECKOUT_URL_MONTHLY
        ?? "",
      bimonthly: "",
      quarterly: "",
      semiannual: "",
      annual:
        process.env.KIWIFY_CHECKOUT_URL_ANNUAL
        ?? process.env.NEXT_PUBLIC_KIWIFY_ANNUAL_CHECKOUT_URL
        ?? process.env.NEXT_PUBLIC_KIWIFY_CHECKOUT_URL_ANNUAL
        ?? "",
    } satisfies Record<PremiumPlan, string>;

    const params = { email: email ?? undefined, userId: profileId };
    return jsonOk({
      monthly: getKiwifyCheckoutUrl("monthly", urls, params),
      annual: getKiwifyCheckoutUrl("annual", urls, params),
    });
  });
}
