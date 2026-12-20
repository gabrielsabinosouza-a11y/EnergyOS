import type { NextRequest } from "next/server";
import type { NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isValidClaimCodeFormat, normalizeBuyerEmail } from "@/lib/premium-claim";
import {
  getPremiumStatus,
  verifyPremiumLinkChallenge,
} from "@/lib/db/subscriptions";

/**
 * POST /api/premium/claim/verify — etapa 2 do "Comprei com outro e-mail".
 * Só após o código correto o cliente fica sabendo se havia compra.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async (): Promise<NextResponse> => {
    const { profileId } = await requireAuth(request);
    const body = await readJsonBody(request);
    const email = normalizeBuyerEmail(body.email);
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!email) {
      return jsonError(400, "Informe um e-mail válido.");
    }
    if (!isValidClaimCodeFormat(code)) {
      return jsonError(400, "Código inválido. Verifique os 6 dígitos e tente novamente.");
    }

    const result = await verifyPremiumLinkChallenge(profileId, email, code);
    if (!result.ok) {
      switch (result.reason) {
        case "linked_elsewhere":
          return jsonError(
            409,
            "Este e-mail já está vinculado a outra conta EnergyOS. Entre naquela conta para usar o Premium.",
          );
        case "too_many_attempts":
          return jsonError(
            429,
            "Muitas tentativas incorretas. Solicite um novo código.",
          );
        case "expired":
          return jsonError(
            400,
            "Código expirado ou não solicitado. Peça um novo código.",
          );
        default:
          return jsonError(400, "Código inválido. Tente novamente.");
      }
    }

    const status = await getPremiumStatus(profileId);
    const isPremium = status.entitlements.isPremium;
    return jsonOk({
      ok: true,
      claimed: result.claimed,
      hasPurchase: result.hasPurchase,
      alreadyLinked: result.alreadyLinked,
      premiumActive: isPremium,
      entitlements: status.entitlements,
      subscription: status.subscription,
      message: isPremium
        ? "Compra vinculada! Seu Premium está ativo."
        : result.hasPurchase
          ? "E-mail confirmado. Assim que o pagamento for aprovado, seu Premium ativa automaticamente."
          : "E-mail confirmado e vinculado. Quando a compra for concluída, o Premium ativa automaticamente.",
    });
  });
}
