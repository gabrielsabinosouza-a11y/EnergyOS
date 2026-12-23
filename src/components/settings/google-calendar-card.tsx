"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, Lock, RefreshCw, Unplug, AlertCircle, ExternalLink } from "lucide-react";
import { api } from "@/lib/api-client";
import { PremiumIcon } from "@/components/premium-icon";
import { GoogleIcon } from "@/components/planning/google-events";
import { useLanguage } from "@/lib/language-context";

type Status = {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  needsWriteScope: boolean;
  canWrite: boolean;
  email: string | null;
  enabled: boolean;
  premium: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
};

const RESULT_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Google Calendar conectado! Sincronizando…" },
  "error:invalid_state": { ok: false, text: "Sessão expirada. Tente conectar novamente." },
  "error:exchange_failed": { ok: false, text: "Não foi possível concluir a conexão com o Google." },
  "error:missing_params": { ok: false, text: "Conexão cancelada ou incompleta." },
  "error:cancelled": { ok: false, text: "Conexão cancelada." },
  "error:premium_required": { ok: false, text: "A sincronização com Google Calendar requer Premium." },
  "error:account_mismatch": { ok: false, text: "Não foi possível confirmar a mesma conta Google. Desconecte a conta atual antes de conectar outra." },
};

function resultMessage(result: string | null): { ok: boolean; text: string } | null {
  if (!result) return null;
  return RESULT_MESSAGES[result]
    ?? (result.startsWith("error:")
      ? { ok: false, text: "Não foi possível concluir a conexão com o Google." }
      : null);
}

export function GoogleCalendarCard() {
  const { t } = useLanguage();
  const params = useSearchParams();
  const calendarResult = params.get("calendar");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(() => resultMessage(calendarResult));

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setStatus(await api.getCalendarSyncStatus());
    } catch {
      setStatus(null);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), calendarResult === "connected" ? 2500 : 0);
    return () => clearTimeout(timer);
  }, [calendarResult, load]);

  async function connect() {
    setBusy("connect");
    try {
      const { url } = await api.getCalendarConnectUrl();
      // Tauri shell: window.location.assign is blocked for external URLs —
      // hand off to the system browser via the shell plugin (same as premium-menu).
      if (typeof window !== "undefined" && "__TAURI__" in window) {
        const { open } = await import("@tauri-apps/plugin-shell");
        await open(url);
      } else {
        window.location.assign(url);
      }
    } catch {
      setNotice({ ok: false, text: t("premiumQuickPanel.calendarSync.unavailable", "Google Calendar is temporarily unavailable. Please try again later.") });
      setBusy(null);
    }
  }

  async function act(action: "sync" | "pause" | "resume" | "disconnect") {
    setBusy(action);
    try {
      const result = await api.calendarSyncAction(action);
      await load();
      if (action === "sync") {
        setNotice(result.ok
          ? { ok: true, text: t("premiumQuickPanel.calendarSync.completed", "Google Calendar sync completed.") }
          : { ok: false, text: result.error === "reconnect_required"
            ? t("premiumQuickPanel.calendarSync.reconnect", "Your Google connection expired or was revoked. Reconnect your account to resume sync.")
            : t("premiumQuickPanel.calendarSync.failed", "Google Calendar could not sync. Please try again.") });
      } else if (action === "disconnect") {
        setNotice({ ok: true, text: t("premiumQuickPanel.calendarSync.disconnected", "Google Calendar disconnected.") });
      }
    } catch {
      setNotice({ ok: false, text: t("premiumQuickPanel.calendarSync.failed", "Google Calendar could not sync. Please try again.") });
    } finally {
      setBusy(null);
    }
  }

  if (!status) {
    if (loadError) {
      return (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[.07] bg-white/[.02] px-4 py-3.5 text-sm text-[var(--text-muted)]">
          <span>{t("premiumQuickPanel.calendarSync.loadError", "Could not load Google Calendar status.")}</span>
          <button type="button" onClick={() => void load()} className="text-cyan-300 underline underline-offset-2">{t("premiumQuickPanel.calendarSync.retry", "Retry")}</button>
        </div>
      );
    }
    return <div className="flex items-center gap-2 rounded-xl border border-white/[.07] bg-white/[.02] px-4 py-3.5 text-sm text-[var(--text-muted)]"><Loader2 size={15} className="animate-spin" /> {t("common.loading", "Carregando…")}</div>;
  }

  if (!status.premium) {
    return (
      <div className="rounded-xl border border-violet-400/25 bg-violet-500/[.06] px-4 py-4">
        <div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-500/20"><Lock size={16} className="text-violet-300" /></span>
          <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-white">Google Calendar Sync</p><p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">{t("premiumQuickPanel.calendarSync.premiumDescription", "Sincronize planos e tarefas com seu Google Calendar e crie ou edite eventos por aqui — recurso Premium.")}</p>
            <Link href="/premium" className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-500 px-3.5 py-2 text-xs font-bold text-white shadow-[0_0_18px_rgba(139,92,246,.4)] transition hover:scale-[1.03]"><PremiumIcon size={16} alt="" /> Assinar Premium <ExternalLink size={12} /></Link>
          </div>
        </div>
      </div>
    );
  }

  if (!status.configured) {
    return <p className="rounded-xl border border-amber-400/25 bg-amber-500/[.07] px-4 py-3 text-xs text-amber-200">{t("premiumQuickPanel.calendarSync.notConfigured", "Google Calendar is not available right now. Please try again later.")}</p>;
  }

  const reconnectAction = status.needsReconnect || status.needsWriteScope;
  const lastSyncMessage = status.needsReconnect
    ? t("premiumQuickPanel.calendarSync.reconnect", "Your Google connection expired or was revoked. Reconnect your account to resume sync.")
    : status.needsWriteScope
      ? t("premiumQuickPanel.calendarSync.reconnectScope", "Your current access only allows reading events. Reconnect to create and edit events.")
      : status.lastSyncError
        ? t("premiumQuickPanel.calendarSync.failed", "Google Calendar could not sync. Please try again.")
        : null;

  return (
    <div className="rounded-xl border border-white/[.07] bg-white/[.02] px-4 py-4">
      <div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[.05]"><GoogleIcon size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">Google Calendar</p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {status.connected
              ? <>{status.needsReconnect
                ? t("premiumQuickPanel.calendarSync.reconnect", "Your Google connection expired or was revoked. Reconnect your account to resume sync.")
                : status.needsWriteScope
                  ? t("premiumQuickPanel.calendarSync.reconnectScope", "Your current access only allows reading events. Reconnect to create and edit events.")
                  : <>{t("premiumQuickPanel.calendarSync.connectedAsPrefix", "Connected as")} <strong className="text-[var(--text)]">{status.email ?? t("premiumQuickPanel.calendarSync.googleAccount", "Google account")}</strong>. {t("premiumQuickPanel.calendarSync.connectedDescription", "You can create and edit Google Calendar events in the Planner.")}</>}</>
              : t("premiumQuickPanel.calendarSync.connectHint", "Connect your Google account to sync plans and tasks and to create or edit events.")}
          </p>
          {notice && <p className={`mt-2 flex items-center gap-1.5 text-xs ${notice.ok ? "text-emerald-300" : "text-red-300"}`} role="status">{notice.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />} {notice.text}</p>}
          {lastSyncMessage && <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300" role="alert"><AlertCircle size={13} /> {lastSyncMessage}</p>}
          {status.lastSyncAt && <p className="mt-1 text-[11px] text-[var(--text-faint)]">Última sincronização: {new Date(status.lastSyncAt).toLocaleString("pt-BR")}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {!status.connected || reconnectAction ? (
              <button type="button" onClick={connect} disabled={busy !== null} className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-500 px-3.5 py-2 text-xs font-bold text-white transition hover:scale-[1.02] disabled:opacity-50">
                {busy === "connect" ? <Loader2 size={13} className="animate-spin" /> : <GoogleIcon size={14} />}{reconnectAction ? t("premiumQuickPanel.reconnectCalendar", "Reconnect Google") : t("premiumQuickPanel.connectCalendar", "Connect Google")}
              </button>
            ) : (
              <>
                <button type="button" onClick={() => void act("sync")} disabled={busy !== null || !status.enabled || reconnectAction} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[.05] px-3 py-2 text-xs font-semibold text-[var(--text)] transition hover:bg-white/[.09] disabled:opacity-50">{busy === "sync" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}Sincronizar agora</button>
                <button type="button" onClick={() => void act(status.enabled ? "pause" : "resume")} disabled={busy !== null} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[.05] px-3 py-2 text-xs font-semibold text-[var(--text)] transition hover:bg-white/[.09] disabled:opacity-50">{status.enabled ? "Pausar sync" : "Retomar sync"}</button>
              </>
            )}
            {status.connected && <button type="button" onClick={() => { if (window.confirm("Desconectar o Google Calendar? A sincronização para e os eventos importados somem — nada é apagado do Google.")) void act("disconnect"); }} disabled={busy !== null} className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/25 bg-red-500/[.07] px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-500/[.14] disabled:opacity-50">{busy === "disconnect" ? <Loader2 size={13} className="animate-spin" /> : <Unplug size={13} />}Desconectar</button>}
          </div>
          {!status.connected && <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-faint)]">{t("premiumQuickPanel.calendarSync.scopeNote", "energyOS creates a dedicated “energyOS” calendar and reads and edits events in your primary calendar that you choose to manage here. Tokens are stored encrypted on the server and you can revoke access at any time.")}</p>}
        </div>
      </div>
    </div>
  );
}
