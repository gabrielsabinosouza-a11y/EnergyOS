import { randomInt } from "node:crypto";
import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { createPremiumLinkChallenge, verifyPremiumLinkChallenge } from "@/lib/db/subscriptions";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    const body = await readJsonBody(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return Response.json({ error: "Informe um e-mail válido." }, { status: 400 });
    }

    if (body.action === "verify") {
      const code = typeof body.code === "string" ? body.code.trim() : "";
      if (!/^\d{8}$/.test(code)) {
        return Response.json({ error: "Código inválido ou expirado." }, { status: 400 });
      }
      const claimed = await verifyPremiumLinkChallenge(profileId, email, code);
      if (!claimed) {
        return Response.json({ error: "Código inválido, expirado ou sem compra elegível." }, { status: 400 });
      }
      return jsonOk({ claimed });
    }

    if (body.action !== "request") {
      return Response.json({ error: "Ação inválida." }, { status: 400 });
    }

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      console.error("[premium-link] Resend is not configured");
      return Response.json({ error: "Vinculação por e-mail indisponível no momento." }, { status: 503 });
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
        return Response.json({ error: "Não foi possível enviar o código agora." }, { status: 502 });
      }
    }

    return jsonOk({
      message: "Se houver uma compra elegível para esse e-mail, enviaremos um código de vinculação.",
    });
  });
}
