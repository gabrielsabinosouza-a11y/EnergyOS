"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, Loader2, Mail, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api-client";
import { PremiumIcon } from "@/components/premium-icon";

/**
 * "Comprei com outro e-mail?" — fluxo de vínculo de compra Kiwify.
 * Etapa 1 pede o e-mail da compra e envia um código de 6 dígitos;
 * etapa 2 verifica o código e ativa/vincula o Premium.
 * Reutilizado em /premium, /premium/obrigado e Configurações > Premium.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SECONDS = 60;

type Step = "email" | "code" | "success";

interface Props {
  /** Chamado após vínculo bem-sucedido para a página recarregar o status. */
  onLinked?: () => void;
}

export function PurchaseEmailLink({ onLinked }: Props) {
  const reduced = useReducedMotion() ?? false;
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [premiumActive, setPremiumActive] = useState(false);
  const [hasPurchase, setHasPurchase] = useState(false);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (step === "code") codeInputRef.current?.focus();
  }, [step]);

  const emailValid = EMAIL_PATTERN.test(email.trim()) && email.trim().length <= 254;
  const codeValid = /^\d{6}$/.test(code.trim());

  async function requestCode() {
    if (!emailValid || loading) return;
    setLoading(true);
    setMessage("");
    setIsError(false);
    try {
      await api.requestPurchaseLinkCode(email.trim());
      setStep("code");
      setCode("");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setMessage("Enviamos um código de 6 dígitos para o e-mail informado. Ele expira em 10 minutos.");
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : "Não foi possível enviar o código agora.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode() {
    if (!codeValid || loading) return;
    setLoading(true);
    setMessage("");
    setIsError(false);
    try {
      const res = await api.verifyPurchaseLinkCode(email.trim(), code.trim());
      setPremiumActive(res.premiumActive);
      setHasPurchase(res.hasPurchase || res.claimed > 0);
      setStep("success");
      onLinked?.();
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : "Não foi possível verificar o código.");
    } finally {
      setLoading(false);
    }
  }

  function resetToEmail() {
    setStep("email");
    setCode("");
    setMessage("");
    setIsError(false);
    setCooldown(0);
  }

  return (
    <div className="glass-card w-full max-w-lg space-y-4 p-4 text-left">
      {step === "success" ? (
        <motion.div
          initial={reduced ? false : { opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 18 }}
          className="py-2 text-center"
        >
          <motion.div
            initial={reduced ? false : { scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.05 }}
            className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full"
            style={{
              background: "linear-gradient(135deg,rgba(16,185,129,.25),rgba(34,211,238,.2))",
              boxShadow: "0 0 30px rgba(52,211,153,.35)",
            }}
          >
            {premiumActive ? (
              <PremiumIcon size={30} alt="" />
            ) : (
              <CheckCircle2 size={28} className="text-emerald-300" />
            )}
          </motion.div>
          <h3 className="text-base font-bold text-white">
            {premiumActive ? "Compra vinculada! Seu Premium está ativo" : "E-mail confirmado"}
          </h3>
          <p className="mt-1.5 min-h-10 text-xs leading-relaxed text-[var(--text-muted)]">
            {premiumActive
              ? "Aproveite todos os recursos Premium da sua conta."
              : hasPurchase
                ? "Assim que o pagamento for aprovado, seu Premium ativa automaticamente."
                : "Assim que a compra for concluída, seu Premium ativa automaticamente."}
          </p>
          <button
            type="button"
            onClick={resetToEmail}
            className="mt-3 text-xs text-cyan-200 underline-offset-4 hover:underline"
          >
            Vincular outro e-mail
          </button>
        </motion.div>
      ) : step === "code" ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5">
            <Mail size={16} className="mt-0.5 shrink-0 text-violet-300" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Digite o código enviado</p>
              <p className="truncate text-xs text-[var(--text-muted)]">
                Para <span className="text-[var(--text)]">{email}</span>
              </p>
            </div>
          </div>

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void verifyCode();
            }}
          >
            <input
              ref={codeInputRef}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                if (pasted) {
                  event.preventDefault();
                  setCode(pasted);
                }
              }}
              placeholder="••••••"
              aria-label="Código de verificação de 6 dígitos"
              className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2.5 text-center text-lg font-bold tracking-[0.5em] text-white placeholder:tracking-[0.5em] placeholder:text-[var(--text-faint)] focus:border-violet-400/60 focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={!codeValid || loading}
                className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {loading && <Loader2 size={14} className="animate-spin" />}
                Verificar código
              </button>
              <button
                type="button"
                onClick={() => void requestCode()}
                disabled={cooldown > 0 || loading}
                className="inline-flex items-center gap-1.5 text-xs text-cyan-200 underline-offset-4 transition hover:underline disabled:cursor-not-allowed disabled:text-[var(--text-faint)] disabled:no-underline"
              >
                <RefreshCw size={12} />
                {cooldown > 0 ? `Reenviar em ${cooldown}s` : "Reenviar código"}
              </button>
              <button
                type="button"
                onClick={resetToEmail}
                className="text-xs text-[var(--text-muted)] underline-offset-4 transition hover:text-white hover:underline"
              >
                Trocar e-mail
              </button>
            </div>
          </form>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void requestCode();
          }}
        >
          <div>
            <label htmlFor="purchase-link-email" className="block text-xs text-[var(--text-muted)]">
              E-mail usado na compra
            </label>
            <input
              id="purchase-link-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="voce@exemplo.com"
              className="mt-1 w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2 text-sm text-white placeholder:text-[var(--text-faint)] focus:border-violet-400/60 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!emailValid || loading}
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            <ShieldCheck size={14} />
            Enviar código seguro
          </button>
        </form>
      )}

      {/* Mensagem de status sempre reservada — sem layout shift. */}
      <p
        role="status"
        aria-live="polite"
        className={`min-h-8 text-xs leading-relaxed ${
          isError ? "text-red-300" : "text-[var(--text-muted)]"
        }`}
      >
        {message ||
          (step === "email"
            ? "O código comprova o acesso à caixa de e-mail usada na compra. Ele expira em 10 minutos."
            : step === "code"
              ? "Não recebeu? Verifique o spam ou aguarde o cooldown para reenviar."
              : "")}
      </p>
    </div>
  );
}
