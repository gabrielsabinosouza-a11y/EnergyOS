import { randomInt } from "node:crypto";
import type { NextRequest } from "next/server";
import type { NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { createPremiumLinkChallenge, verifyPremiumLinkChallenge } from "@/lib/db/subscriptions";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  return handleRoute(async (): Promise<NextResponse> => {
    const { profileId } = await requireAuth(request);
    const body = await readJsonBody(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return jsonError(400, "Informe um e-mail válido.");
    }

    if (body.action === "verify") {
      const code = typeof body.code === "string" ? body.code.trim() : "";
      if (!/^\d{8}$/.test(code)) {
        return jsonError(400, "Código inválido ou expirado.");
      }
      const claimed = await verifyPremiumLinkChallenge(profileId, email, code);
      if (!claimed) {
        return jsonError(400, "Código inválido, expirado ou sem compra elegível.");
      }
      return jsonOk({ claimed });
    }

    if (body.action !== "request") {
      return jsonError(400, "Ação inválida.");
    }

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      console.error("[premium-link] Resend is not configured");
      return jsonError(503, "Vinculação por e-mail indisponível no momento.");
    }

    const code = String(randomInt(10_000_000, 100_000_000));
    const created = await createPremiumLinkChallenge(profileId, email, code);
    if (created) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: email,
          subject: "Código para vincular seu EnergyOS Premium",
          text: `Seu código de vinculação do EnergyOS é ${code}. Ele expira em 10 minutos. Se você não solicitou, ignore esta mensagem.`,
          html: `<p>Seu código de vinculação do EnergyOS é:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${code}</p><p>Ele expira em 10 minutos. Se você não solicitou, ignore esta mensagem.</p>`,
        }),
        cache: "no-store",
      });
      if (!response.ok) {
        console.error("[premium-link] Resend rejected the verification email", response.status);
        return jsonError(502, "Não foi possível enviar o código agora.");
      }
    }

    return jsonOk({
      message: "Se houver uma compra elegível para esse e-mail, enviaremos um código de vinculação.",
    });
  });
}
