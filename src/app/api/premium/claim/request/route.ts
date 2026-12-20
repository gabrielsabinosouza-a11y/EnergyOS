import type { NextRequest } from "next/server";
import type { NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { sendEmail } from "@/lib/email";
import {
  claimCodeEmail,
  generateClaimCode,
  normalizeBuyerEmail,
} from "@/lib/premium-claim";
import {
  createPremiumLinkChallenge,
  premiumLinkCooldownActive,
  recordPremiumLinkRequest,
} from "@/lib/db/subscriptions";

/**
 * POST /api/premium/claim/request — etapa 1 do "Comprei com outro e-mail".
 * Sempre responde o mesmo JSON genérico (anti-enumeração): o cliente não
 * descobre se existe compra para o e-mail informado.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async (): Promise<NextResponse> => {
    const { profileId } = await requireAuth(request);
    const body = await readJsonBody(request);
    const email = normalizeBuyerEmail(body.email);
    if (!email) {
      return jsonError(400, "Informe um e-mail válido.");
    }

    // Cooldown de reenvio (60s) antes de consumir a cota horária.
    if (await premiumLinkCooldownActive(profileId)) {
      return jsonError(
        429,
        "Aguarde um minuto antes de solicitar um novo código.",
      );
    }

    // Rate limits (3/user/hora, 5/e-mail/hora) — lança 429 com msg pt-BR.
    await recordPremiumLinkRequest(profileId, email);

    const code = generateClaimCode();
    const created = await createPremiumLinkChallenge(profileId, email, code);
    if (!created) {
      return jsonError(
        429,
        "Aguarde um minuto antes de solicitar um novo código.",
      );
    }

    const message = claimCodeEmail(code);
    const result = await sendEmail({ to: email, ...message });
    if (!result.sent) {
      console.error("[premium-claim] failed to send verification email");
      return jsonError(502, "Não foi possível enviar o código agora. Tente novamente.");
    }

    return jsonOk({
      message: "Se houver uma compra para esse e-mail, enviaremos um código de verificação.",
    });
  });
}
