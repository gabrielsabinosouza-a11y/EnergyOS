import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { devSetPremium, getPremiumStatus } from "@/lib/db/subscriptions";

/**
 * DEV ONLY — concede/revoga Premium para a própria conta, sem Kiwify.
 * Bloqueado em produção e sem a flag DEV_PREMIUM_TOOLS=true.
 */
export async function POST(request: NextRequest) {
  if (process.env.NODE_ENV === "production" || process.env.DEV_PREMIUM_TOOLS !== "true") {
    return jsonOk({ error: "Indisponível." }, 404);
  }
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    const grant = body.grant === true;
    const plan = body.plan === "annual" ? "annual" : "monthly";
    await devSetPremium(profileId, grant, plan);
    return jsonOk(await getPremiumStatus(profileId));
  });
}
