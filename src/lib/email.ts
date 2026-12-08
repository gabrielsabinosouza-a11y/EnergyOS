/**
 * Envio de e-mail transacional.
 *
 * Provider: Resend (https://resend.com) quando RESEND_API_KEY +
 * RESEND_FROM_EMAIL estão configurados. Em desenvolvimento sem chave, o
 * e-mail é impresso no console do servidor para não bloquear o fluxo local.
 * Em produção sem chave, retorna { sent: false } — o caller decide o erro.
 */

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SendEmailResult {
  sent: boolean;
  /** true quando o e-mail foi apenas logado no console (dev sem provider). */
  devLogged: boolean;
}

export function emailProviderConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
}

export async function sendEmail(message: OutgoingEmail): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;

  if (apiKey && from) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
      cache: "no-store",
    });
    if (!response.ok) {
      console.error("[email] Resend rejected the message", response.status);
      return { sent: false, devLogged: false };
    }
    return { sent: true, devLogged: false };
  }

  if (process.env.NODE_ENV !== "production") {
    // Dev fallback: nunca falha o fluxo local; o código aparece no console
    // do servidor (aceitável apenas fora de produção).
    console.log(
      `[email:dev] to=${message.to} subject="${message.subject}"\n---\n${message.text}\n---`,
    );
    return { sent: true, devLogged: true };
  }

  console.error("[email] RESEND_API_KEY/RESEND_FROM_EMAIL not configured in production");
  return { sent: false, devLogged: false };
}
