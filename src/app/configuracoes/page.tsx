"use client";

import { useEffect, useState } from "react";
import { motion, LayoutGroup } from "framer-motion";
import { deleteUser, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from "firebase/auth";
import { useAuthRedirect } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-provider";
import { auth } from "@/lib/firebase";
import { Loader2, LogOut, Trash2, Check, ChevronLeft, Bell, Smartphone, HelpCircle, KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { UserSettings } from "@/types";
import { api } from "@/lib/api-client";
import { AppShell } from "@/components/app-shell";
import { Header } from "@/components/navigation";
import { requestNotificationPermission, notificationPermission } from "@/lib/reminders";

type SettingsForm = Omit<UserSettings, "profileId" | "dailyFocusRankingVisible">;

const defaultSettings: SettingsForm = {
  notificationsEnabled: true,
  soundNotificationsEnabled: true,
  preferredTheme: "dark",
  sleepTime: "23:00",
  focusTime: "08:00",
  coins: 0,
  onboardingCompleted: true,
  reminderCheckinEnabled: false,
  reminderFocusEnabled: true,
  reminderSleepEnabled: false,
  seasonalThemesEnabled: true,
  seasonalTheme: "auto",
};

export default function ConfiguracoesPage() {
  const { user, loading, logout } = useAuthRedirect({ ifGuest: "/" });
  const userId = user?.uid;
  const { setTheme: setUITheme } = useTheme();
  const router = useRouter();

  const [form, setForm] = useState<SettingsForm>(defaultSettings);
  const [savedForm, setSavedForm] = useState<SettingsForm>(defaultSettings);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [permTick, setPermTick] = useState(0);
  const [dailyFocusRankingVisible, setDailyFocusRankingVisible] = useState(true);
  const [savingDailyFocusVisibility, setSavingDailyFocusVisibility] = useState(false);

  // Password change state
  const [pwdCurrent, setPwdCurrent] = useState("");
  const [pwdNew, setPwdNew] = useState("");
  const [pwdConfirm, setPwdConfirm] = useState("");
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdError, setPwdError] = useState("");
  const [pwdSuccess, setPwdSuccess] = useState(false);

  // Check if user has a password provider (email/password auth)
  const hasPassword = user?.providerData?.some((p) => p.providerId === "password") ?? false;

  const isDirty = JSON.stringify(form) !== JSON.stringify(savedForm);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void api.getSettings().then((s) => {
      if (!active) return;
      const loaded: SettingsForm = {
        notificationsEnabled: s.notificationsEnabled,
        soundNotificationsEnabled: s.soundNotificationsEnabled ?? true,
        preferredTheme: s.preferredTheme,
        sleepTime: s.sleepTime ?? defaultSettings.sleepTime,
        focusTime: s.focusTime ?? defaultSettings.focusTime,
        coins: s.coins ?? 0,
        onboardingCompleted: s.onboardingCompleted ?? true,
        reminderCheckinEnabled: s.reminderCheckinEnabled ?? false,
        reminderFocusEnabled: s.reminderFocusEnabled ?? false,
        reminderSleepEnabled: s.reminderSleepEnabled ?? false,
        seasonalThemesEnabled: s.seasonalThemesEnabled ?? true,
        seasonalTheme: s.seasonalTheme ?? "auto",
      };
      setSavedForm(loaded);
      setForm(loaded);
      setDailyFocusRankingVisible(s.dailyFocusRankingVisible ?? true);
      setUITheme(s.preferredTheme);
    }).catch(() => {
      if (active) setLoadError("Não foi possível carregar suas preferências.");
    });
    return () => { active = false; };
  }, [userId, setUITheme]);

  if (loading || !user) return <LoadingScreen />;

  function setField<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    // Apply theme to UI immediately for live preview — but don't persist yet
    if (key === "preferredTheme") setUITheme(value as SettingsForm["preferredTheme"]);
  }

  async function handleDailyFocusVisibilityChange(visible: boolean) {
    if (savingDailyFocusVisibility) return;
    const previous = dailyFocusRankingVisible;
    setDailyFocusRankingVisible(visible);
    setSavingDailyFocusVisibility(true);
    setSaveError("");
    try {
      await api.updateDailyFocusRankingVisible(visible);
    } catch (error) {
      setDailyFocusRankingVisible(previous);
      setSaveError(`Não foi possível salvar a privacidade do ranking: ${error instanceof Error ? error.message : "Erro desconhecido."}`);
    } finally {
      setSavingDailyFocusVisibility(false);
    }
  }

  // Enabling a reminder requests notification permission on the gesture when
  // the browser hasn't decided yet, so the toggle is self-serve.
  async function setReminderField<K extends "reminderCheckinEnabled" | "reminderFocusEnabled" | "reminderSleepEnabled">(
    key: K,
    value: boolean,
  ) {
    if (value) {
      const perm = notificationPermission();
      if (perm === "granted") {
        setField(key, value);
      } else if (perm === "default") {
        const granted = (await requestNotificationPermission()) === "granted";
        if (granted) setField(key, value);
        else setField(key, false);
      }
    } else {
      setField(key, false);
    }
    setPermTick((t) => t + 1);
  }

  async function handleReplayTour() {
    await api.saveSettings({ onboardingCompleted: false }).catch(() => {});
    try {
      localStorage.removeItem("energyos:onboarded");
    } catch { /* ignore */ }
    router.push("/dashboard");
  }

  async function handleSave() {
    setSaving(true);
    setSaveError("");
    setSaveSuccess(false);
    try {
      await api.saveSettings({
        notificationsEnabled: form.notificationsEnabled,
        soundNotificationsEnabled: form.soundNotificationsEnabled,
        preferredTheme: form.preferredTheme,
        sleepTime: form.sleepTime,
        focusTime: form.focusTime,
        reminderCheckinEnabled: form.reminderCheckinEnabled,
        reminderFocusEnabled: form.reminderFocusEnabled,
        reminderSleepEnabled: form.reminderSleepEnabled,
        seasonalThemesEnabled: form.seasonalThemesEnabled,
        seasonalTheme: form.seasonalTheme ?? "auto",
      });
      setSavedForm({ ...form });
      setSaveSuccess(true);
      // Re-apply reminders app-wide without waiting for the next focus/visibility.
      window.dispatchEvent(new Event("energyos:settings-changed"));
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro desconhecido.";
      setSaveError(`Não foi possível salvar as preferências: ${msg}`);
      // Revert theme preview to last saved value on failure
      setUITheme(savedForm.preferredTheme);
      setForm({ ...savedForm });
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    // `logout()` now centralises the navigation: it clears the session cookie,
    // forces the null user, then `router.replace("/")` so a logged-out user
    // always lands on the index page (no longer at "/dashboard").
    await logout({ redirectTo: "/" });
  }

  async function handleDelete() {
    if (!auth?.currentUser) return;
    setDeleting(true);
    try {
      await deleteUser(auth.currentUser);
      router.push("/cadastro");
    } catch {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    if (!auth?.currentUser) return;
    setPwdError("");
    setPwdSuccess(false);

    // Validation
    if (pwdNew.length < 6) {
      setPwdError("A nova senha deve ter ao menos 6 caracteres.");
      return;
    }
    if (pwdNew !== pwdConfirm) {
      setPwdError("As senhas não coincidem.");
      return;
    }
    // For users with existing password, current password is required
    if (hasPassword && !pwdCurrent) {
      setPwdError("Digite sua senha atual.");
      return;
    }

    setPwdLoading(true);
    try {
      const currentUser = auth.currentUser;
      // Re-authenticate if user has an existing password
      if (hasPassword) {
        const credential = EmailAuthProvider.credential(currentUser.email!, pwdCurrent);
        await reauthenticateWithCredential(currentUser, credential);
      }
      await updatePassword(currentUser, pwdNew);
      setPwdSuccess(true);
      setPwdCurrent("");
      setPwdNew("");
      setPwdConfirm("");
      setTimeout(() => setPwdSuccess(false), 4000);
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
        setPwdError("Senha atual incorreta.");
      } else if (code === "auth/requires-recent-login") {
        setPwdError("Por favor, saia e entre novamente para alterar a senha.");
      } else if (code === "auth/weak-password") {
        setPwdError("A nova senha é muito fraca.");
      } else {
        setPwdError("Não foi possível alterar a senha. Tente novamente.");
      }
    } finally {
      setPwdLoading(false);
    }
  }

  return (
    <AppShell>
      <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-2xl">
          <div className="mb-10">
            <Link href="/dashboard" className="flex items-center gap-2 text-sm text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
              <ChevronLeft size={18} /> Voltar
            </Link>
          </div>
          <Header eyebrow="CONFIGURAÇÕES" title="Configurações" />

        {loadError && <p className="mb-5 rounded-lg border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-400">{loadError}</p>}

        <div className="space-y-4">
          {/* Preferências */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.05 } }} className="panel p-6">
            <span className="eyebrow muted mb-4 block">PREFERÊNCIAS</span>
            <div className="space-y-5">
              <ToggleRow
                label="Notificações"
                description="Receber lembretes de check-in e metas"
                checked={form.notificationsEnabled}
                onChange={(v) => setField("notificationsEnabled", v)}
              />
              <ToggleRow
                label="Sons de notificação"
                description="Tocar um som suave quando sua sessão de foco terminar"
                checked={form.soundNotificationsEnabled}
                onChange={(v) => setField("soundNotificationsEnabled", v)}
              />
              <ToggleRow
                label="Temas sazonais"
                description="Cores, decorações e clima especiais durante datas comemorativas (a loja sempre mostra os itens sazonais)"
                checked={form.seasonalThemesEnabled ?? true}
                onChange={(v) => setField("seasonalThemesEnabled", v)}
              />
              <div>
                <div className="text-sm font-medium mb-1">Tema sazonal</div>
                <p className="mb-2 text-xs text-[var(--text-muted)]">
                  Automático segue o calendário. Escolher uma data força o tema, as decorações e a prévia da loja — a compra de itens sazonais continua liberada só na temporada real.
                </p>
                <div className="flex flex-wrap gap-2">
                  {([["auto", "Automático"], ["halloween", "Halloween"], ["christmas", "Natal"], ["newyear", "Ano Novo"], ["easter", "Páscoa"]] as const).map(([v, label]) => (
                    <button
                      key={v}
                      onClick={() => setField("seasonalTheme", v)}
                      className={`answer-option px-3 py-2 text-xs ${form.seasonalTheme === v ? "selected" : ""}`}
                      style={{ width: "auto" }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-sm font-medium mb-2">Tema da interface</div>
                <div className="flex gap-2">
                  {(["system", "light", "dark"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setField("preferredTheme", t)}
                      className={`answer-option px-4 py-2 text-xs ${form.preferredTheme === t ? "selected" : ""}`}
                      style={{ width: "auto" }}
                    >
                      {{ system: "Sistema", light: "Claro", dark: "Escuro" }[t]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.07 } }} className="panel p-6">
            <span className="eyebrow muted mb-4 block">SOCIAL</span>
            <ToggleRow
              label="Aparecer no ranking de foco do dia"
              description="Quando desativado, seu perfil não aparece para outras pessoas. Sua posição continua visível somente para você."
              checked={dailyFocusRankingVisible}
              onChange={handleDailyFocusVisibilityChange}
            />
            {savingDailyFocusVisibility && <p className="mt-3 text-xs text-[var(--text-muted)]">Salvando preferência…</p>}
          </motion.div>

          {/* Horários */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.1 } }} className="panel p-6">
            <span className="eyebrow muted mb-4 block">HORÁRIOS PADRÃO</span>
            <div className="grid gap-4 sm:grid-cols-2">
              <TimeField label="Horário de sono" value={form.sleepTime ?? ""} onChange={(v) => setField("sleepTime", v)} />
              <TimeField label="Horário de foco" value={form.focusTime ?? ""} onChange={(v) => setField("focusTime", v)} />
            </div>
          </motion.div>

          {/* Lembretes */}
          <motion.div id="lembretes" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.11 } }} className="panel p-6">
            <span className="eyebrow muted mb-4 flex items-center gap-2"><Bell size={14} /> LEMBRETES</span>
            <p className="mb-5 text-xs leading-relaxed text-[var(--text-muted)]">
              Notificações locais no seu navegador (ou app instalado) quando você estiver com o energyOS aberto. O check-in usa o horário de foco como referência.
            </p>
            <div className="space-y-5">
              <ToggleRow
                label="Lembrete de foco"
                description={`Avisar às ${form.focusTime ?? "08:00"} para iniciar uma sessão`}
                checked={form.reminderFocusEnabled}
                onChange={(v) => setReminderField("reminderFocusEnabled", v)}
              />
              <ToggleRow
                label="Lembrete de check-in"
                description="Lembrar de registrar sono, estudo e energia"
                checked={form.reminderCheckinEnabled}
                onChange={(v) => setReminderField("reminderCheckinEnabled", v)}
              />
              <ToggleRow
                label="Hora de dormir"
                description={`Avisar às ${form.sleepTime ?? "23:00"} para encerrar o dia`}
                checked={form.reminderSleepEnabled}
                onChange={(v) => setReminderField("reminderSleepEnabled", v)}
              />
              {permTick >= 0 && notificationPermission() === "denied" && (
                <p className="rounded-lg border border-red-400/20 bg-red-400/8 px-3 py-2 text-xs text-red-300">
                  Notificações bloqueadas no navegador. Libere nas configurações do site para reativar os lembretes.
                </p>
              )}
              {permTick >= 0 && notificationPermission() === "granted" && (
                <p className="rounded-lg border border-emerald-400/20 bg-emerald-400/8 px-3 py-2 text-xs text-emerald-300">
                  Notificações ativas no navegador.
                </p>
              )}
            </div>
          </motion.div>

          {/* App (móvel / desktop) */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.12 } }} className="panel p-6">
            <span className="eyebrow muted mb-4 block">APP</span>
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="flex w-full cursor-not-allowed items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-3 text-sm font-semibold text-[var(--text-faint)] opacity-60"
            >
              <Smartphone size={16} /> Aplicativos para celular e desktop — em breve
            </button>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Os apps nativos estão a caminho. Você pode continuar usando pelo navegador com lembretes e modo offline básico.
            </p>
          </motion.div>

          {/* Save button */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.13 } }}>
            {saveError && (
              <p className="mb-3 rounded-lg border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-400">
                {saveError}
              </p>
            )}
            {saveSuccess && (
              <p className="mb-3 rounded-lg border border-green-500/20 bg-green-500/8 px-4 py-3 text-sm text-green-400 flex items-center gap-2">
                <Check size={14} /> Preferências salvas com sucesso
              </p>
            )}
            <button
              onClick={handleSave}
              disabled={!isDirty || saving}
              className="primary-button w-full justify-center"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : null}
              {saving ? "Salvando…" : "Salvar alterações"}
            </button>
          </motion.div>

          {/* Conta */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.15 } }} className="panel p-6">
            <span className="eyebrow muted mb-4 block">CONTA</span>
            <div className="space-y-3">
              <button onClick={handleReplayTour} className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text)] transition-colors">
                <HelpCircle size={16} /> Ver tour de boas-vindas novamente
              </button>
              <button onClick={handleLogout} className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text)] transition-colors">
                <LogOut size={16} /> Sair da conta
              </button>
              {!confirmDelete ? (
                <button onClick={() => setConfirmDelete(true)} className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-sm text-red-400/70 hover:bg-red-500/8 hover:text-red-400 transition-colors">
                  <Trash2 size={16} /> Excluir conta
                </button>
              ) : (
                <div className="rounded-lg border border-red-500/20 bg-red-500/8 p-4">
                  <p className="text-sm text-red-400 mb-3">Tem certeza? Esta ação é irreversível.</p>
                  <div className="flex gap-2">
                    <button onClick={handleDelete} disabled={deleting} className="flex items-center gap-2 rounded-lg bg-red-500/20 px-4 py-2 text-sm text-red-400 hover:bg-red-500/30 transition-colors">
                      {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} Confirmar exclusão
                    </button>
                    <button onClick={() => setConfirmDelete(false)} className="rounded-lg px-4 py-2 text-sm text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors">
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Alterar senha */}
            <div className="mt-6 border-t border-[var(--border-subtle)] pt-6">
              <h3 className="text-sm font-semibold text-[var(--text)] mb-1 flex items-center gap-2">
                <KeyRound size={15} /> {hasPassword ? "Alterar senha" : "Definir senha"}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mb-4">
                {hasPassword
                  ? "Digite sua senha atual e escolha uma nova senha."
                  : "Você entrou com o Google. Defina uma senha para também poder entrar com e-mail e senha."}
              </p>

              {pwdSuccess && (
                <p className="mb-3 rounded-lg border border-green-500/20 bg-green-500/8 px-3 py-2 text-xs text-green-400 flex items-center gap-2">
                  <Check size={13} /> Senha alterada com sucesso!
                </p>
              )}
              {pwdError && (
                <p className="mb-3 rounded-lg border border-red-500/20 bg-red-500/8 px-3 py-2 text-xs text-red-400">
                  {pwdError}
                </p>
              )}

              <form onSubmit={handlePasswordChange} className="space-y-3">
                {hasPassword && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Senha atual
                    </label>
                    <input
                      type="password"
                      value={pwdCurrent}
                      onChange={(e) => setPwdCurrent(e.target.value)}
                      className="auth-input"
                      placeholder="••••••••"
                      required
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Nova senha
                  </label>
                  <input
                    type="password"
                    value={pwdNew}
                    onChange={(e) => setPwdNew(e.target.value)}
                    className="auth-input"
                    placeholder="Mínimo 6 caracteres"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Confirmar nova senha
                  </label>
                  <input
                    type="password"
                    value={pwdConfirm}
                    onChange={(e) => setPwdConfirm(e.target.value)}
                    className="auth-input"
                    placeholder="Repita a nova senha"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={pwdLoading}
                  className="primary-button w-full justify-center"
                >
                  {pwdLoading ? <Loader2 size={15} className="animate-spin" /> : null}
                  {pwdLoading ? "Alterando…" : hasPassword ? "Alterar senha" : "Definir senha"}
                </button>
              </form>
            </div>
          </motion.div>
        </div>
        </div>
      </main>
    </AppShell>
  );
}

function ToggleRow({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex-1">
        <div className="text-sm font-medium text-[var(--text)]">{label}</div>
        <div className="text-xs text-[var(--text-muted)]">{description}</div>
      </div>
      <LayoutGroup>
        <button
          role="switch"
          aria-checked={checked}
          aria-label={label}
          onClick={() => onChange(!checked)}
          className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          style={{ backgroundColor: checked ? "var(--accent)" : "var(--bg-surface-active)" }}
        >
          <motion.span
            layout
            transition={{ type: "spring", stiffness: 500, damping: 30 }}
            className="block h-5 w-5 rounded-full bg-white shadow-sm"
            style={{ marginLeft: checked ? 20 : 0 }}
          />
        </button>
      </LayoutGroup>
    </div>
  );
}

function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">{label}</label>
      <input type="time" value={value} onChange={(e) => onChange(e.target.value)} className="auth-input" />
    </div>
  );
}

function LoadingScreen() {
  return (
    <AppShell>
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
      </div>
    </AppShell>
  );
}
