import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import pool from "@/lib/db";
import { parsePlan } from "@/lib/db/subscriptions";
import type { PremiumPlan } from "@/config/premium";
import { ValidationError } from "@/lib/db/validation";

/**
 * POST /api/premium/checkout-started — registra que o usuário clicou em
 * "Ir para o pagamento" antes do redirect para o checkout da Kiwify.
 * Audit-only: nunca concede Premium. Idempotente por chamada (order_id único).
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    let plan: PremiumPlan;
    try {
      plan = parsePlan(body.plan);
    } catch (error) {
      if (error instanceof ValidationError) return jsonError(400, "Plano inválido.");
      throw error;
    }

    await pool.query(
      `insert into subscription_events
         (provider, event_type, provider_order_id, profile_id, payload)
       values ('energyos', 'checkout_started', $1, $2, $3)`,
      [
        `checkout-${profileId}-${plan}-${Date.now()}`,
        profileId,
        JSON.stringify({ plan, at: new Date().toISOString() }),
      ],
    );
    return jsonOk({ ok: true });
  });
}
