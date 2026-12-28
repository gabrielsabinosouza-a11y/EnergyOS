"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { createUserWithEmailAndPassword, getRedirectResult, updateProfile } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { getGoogleAuthErrorMessage, signInWithGoogle } from "@/lib/firebase-auth-errors";
import { getPostAuthRedirect, useAuthRedirect, setSessionCookie } from "@/lib/auth-context";
import { ArrowUpRight, Loader2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { trackEvent } from "@/lib/analytics";

export default function CadastroPage() {
  const { user, loading: authLoading } = useAuthRedirect({ ifAuthed: "/dashboard" });
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!auth) return;

    getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          setSessionCookie();
          router.replace(getPostAuthRedirect());
        }
      })
      .catch((e: unknown) => {
        const code = (e as { code?: string }).code;
        if (code !== "auth/missing-initial-state") {
          setError(getGoogleAuthErrorMessage(e, "signup"));
        }
      });
  }, [router]);

  function validate() {
    if (name.trim().length < 2) return "Nome deve ter ao menos 2 caracteres.";
    if (password.length < 8 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
      return "A senha deve ter ao menos 8 caracteres, incluindo uma letra e um número.";
    }
    if (password !== confirm) return "As senhas não coincidem.";
    return null;
  }

  async function handleCadastro(e: React.FormEvent) {
    e.preventDefault();
    const err = validate();
    if (err) { setError(err); return; }
    setError("");
    setLoading(true);
    try {
      if (!auth) throw new Error("Firebase não configurado");
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(user, { displayName: name.trim() });
      trackEvent("signup_completed", { method: "email" });
      setSessionCookie();
      router.replace(getPostAuthRedirect());
    } catch (e: unknown) {
      const code = (e as { code?: string }).code;
      setError(code === "auth/email-already-in-use" ? "E-mail já cadastrado." : "Erro ao criar conta. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignup() {
    setError("");
    setLoading(true);
    try {
      if (!auth) throw new Error("Firebase não configurado");
      const result = await signInWithGoogle(auth);
      if (result) {
        // Only count genuinely new accounts — a returning Google user landing
        // on the signup page is a login, not a signup.
        const createdAt = result.user.metadata.creationTime
          ? new Date(result.user.metadata.creationTime).getTime()
          : 0;
        if (createdAt && Date.now() - createdAt < 60_000) {
          trackEvent("signup_completed", { method: "google" });
        }
        setSessionCookie();
        router.replace(getPostAuthRedirect());
      }
    } catch (e: unknown) {
      setError(getGoogleAuthErrorMessage(e, "signup"));
    } finally {
      setLoading(false);
    }
  }

  if (authLoading || user) {
    return <Loader2 size={28} className="animate-spin text-[#71d4ff]" />;
  }

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="relative w-full max-w-sm">
      <div className="panel p-8">
        <div className="mb-8 flex items-center gap-3">
          <Image src="/premium_icons/logo.png" alt="energyOS" width={28} height={28} />
          <span className="font-display text-xl font-semibold tracking-[-0.04em]">
            energy<span className="text-[#71d4ff]">OS</span>
          </span>
        </div>

        <h1 className="font-display text-2xl tracking-[-0.03em] mb-1">Criar conta</h1>
        <p className="text-sm text-[var(--text-muted)] mb-8">Comece a construir seu ritmo hoje.</p>

        {error && (
          <div className="mb-5 rounded-lg border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-400">{error}</div>
        )}

        <form onSubmit={handleCadastro} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Nome</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="auth-input" placeholder="Seu nome" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">E-mail</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="auth-input" placeholder="voce@email.com" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Senha</label>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="auth-input" placeholder="Mínimo 8 caracteres, com letra e número" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Confirmar senha</label>
            <input type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" className="auth-input" placeholder="Repita a senha" />
          </div>
          <button type="submit" disabled={loading} className="primary-button w-full justify-center mt-2">
            {loading ? <Loader2 size={15} className="animate-spin" /> : <>Criar conta <ArrowUpRight size={15} /></>}
          </button>
        </form>

        <button type="button" onClick={handleGoogleSignup} disabled={loading} className="google-button mt-3 w-full">
          <Image src="/icons_8bits/Google.png" alt="Google" width={20} height={20} className="pixelated" />
          Criar conta com Google
        </button>

        <p className="mt-6 border-t border-[var(--border-subtle)] pt-5 text-center text-sm text-[var(--text-muted)]">
          Já tem conta?{" "}
          <Link href="/login" className="text-[#71d4ff] font-semibold hover:underline">Entrar</Link>
        </p>
      </div>
    </motion.div>
  );
}
