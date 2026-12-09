"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, Suspense } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { deleteUser, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from "firebase/auth";
import { useAuthRedirect } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-provider";
import { auth } from "@/lib/firebase";
import {
  AlertCircle, Bell, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, HelpCircle, KeyRound,
  ExternalLink, Loader2, LogOut, Monitor, Moon, Palette, RefreshCw, ShieldCheck, Smartphone,
  Sparkles, Sun, Trash2, Users, Zap, CalendarSync,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import type { UserSettings, PremiumReminderSettingsState, PremiumReminderScheduleSlot, PremiumReminderType } from "@/types";
import { api } from "@/lib/api-client";
import { AppShell } from "@/components/app-shell";
import { Header } from "@/components/navigation";
import { notificationPermission, requestNotificationPermission, osNotify } from "@/lib/reminders";
import { subscribeToPush } from "@/lib/push-client";
import { getActiveSeason, SEASONS } from "@/config/seasons";
import { normalizeSettingsTime, sleepDurationMinutes } from "@/lib/settings-time";
import { GoogleCalendarCard } from "@/components/settings/google-calendar-card";
import { PremiumIcon } from "@/components/premium-icon";
import { PurchaseEmailLink } from "@/components/premium/purchase-email-link";
import { KIWIFY_CUSTOMER_AREA_URL } from "@/config/premium";
import type { PremiumStatus } from "@/lib/premium";
import { getMyRole } from "@/lib/api-client";
import { AdminPanelCard } from "@/components/settings/admin-panel-link";

type SettingsForm = Omit<UserSettings, "profileId">;
type SettingKey = keyof SettingsForm;
type SaveState = "saving" | "saved" | "error";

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
  primeEffectsEnabled: true,
  dailyFocusRankingVisible: true,
  showPremiumBadge: true,
};

export default function ConfiguracoesPage() {
  const { user, loading, logout } = useAuthRedirect({ ifGuest: "/" });
  const userId = user?.uid;
  const { setTheme: setUITheme } = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<SettingsForm>(defaultSettings);
  const formRef = useRef(form);
  const saveQueue = useRef(Promise.resolve());
  const failedSaves = useRef(new Map<SettingKey, SettingsForm[SettingKey]>());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [saveStates, setSaveStates] = useState<Partial<Record<SettingKey, SaveState>>>({});
  const [saveError, setSaveError] = useState("");
  const [retryAvailable, setRetryAvailable] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [premiumStatus, setPremiumStatus] = useState<PremiumStatus | null>(null);
  const [testNotificationMessage, setTestNotificationMessage] = useState("");
  const [permissionVersion, setPermissionVersion] = useState(0);
  const [activeSection, setActiveSection] = useState("appearance");
  const [isAdmin, setIsAdmin] = useState(false);
  const notificationPermissionState = notificationPermission();

  useEffect(() => {
    let cancelled = false;
    getMyRole()
      .then((r) => { if (!cancelled) setIsAdmin(r === "admin"); })
      .catch(() => { if (!cancelled) setIsAdmin(false); });
    return () => { cancelled = true; };
  }, []);

  const reduceMotion = useReducedMotion() ?? false;
  const isPremium = premiumStatus?.entitlements.isPremium === true;

  // Password change state
  const [pwdCurrent, setPwdCurrent] = useState("");
  const [pwdNew, setPwdNew] = useState("");
  const [pwdConfirm, setPwdConfirm] = useState("");
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdError, setPwdError] = useState("");
  const [pwdSuccess, setPwdSuccess] = useState(false);

  // Check if user has a password provider (email/password auth)
  const hasPassword = user?.providerData?.some((p) => p.providerId === "password") ?? false;

  const readCache = useCallback((uid: string): SettingsForm | null => {
    try {
      const raw = localStorage.getItem(`energyos:settings:${uid}`);
      if (!raw) return null;
      const cached = JSON.parse(raw) as Partial<SettingsForm>;
      if (!cached || typeof cached !== "object") return null;
      return {
        ...defaultSettings,
        ...cached,
        sleepTime: normalizeSettingsTime(cached.sleepTime) ?? defaultSettings.sleepTime,
        focusTime: normalizeSettingsTime(cached.focusTime) ?? defaultSettings.focusTime,
      };
    } catch {
      return null;
    }
  }, []);

  const loadSettings = useCallback(async () => {
    if (!userId) return;
    setLoadError("");
    const cached = readCache(userId);
    if (cached) {
      formRef.current = cached;
      setForm(cached);
      setUITheme(cached.preferredTheme);
      setSettingsLoading(false);
    } else {
      setSettingsLoading(true);
    }
    try {
      const s = await api.getSettings();
      const loaded: SettingsForm = {
        ...defaultSettings,
        ...s,
        sleepTime: normalizeSettingsTime(s.sleepTime) ?? defaultSettings.sleepTime,
        focusTime: normalizeSettingsTime(s.focusTime) ?? defaultSettings.focusTime,
        seasonalTheme: s.seasonalTheme ?? "auto",
        dailyFocusRankingVisible: s.dailyFocusRankingVisible ?? true,
        showPremiumBadge: s.showPremiumBadge ?? true,
      };
      formRef.current = loaded;
      setForm(loaded);
      setUITheme(loaded.preferredTheme);
    } catch {
      setLoadError("Não foi possível carregar suas preferências. Verifique sua conexão e tente novamente.");
    } finally {
      setSettingsLoading(false);
    }
  }, [readCache, setUITheme, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSettings(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSettings]);

  useEffect(() => {
    let active = true;
    if (userId) {
      api.getPremiumStatus()
        .then((current) => {
          if (!active) return;
          setPremiumStatus(current);
          window.dispatchEvent(new Event("energyos:premium-changed"));
        })
        .catch(() => active && setPremiumStatus(null));
    }
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const ids = ["appearance", "social", "schedule", "reminders", "premium", "integrations", "app"];
    const elements = ids.map((id) => document.getElementById(id)).filter((element): element is HTMLElement => !!element);
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) setActiveSection(visible[0].target.id);
    }, { rootMargin: "-15% 0px -70% 0px", threshold: 0 });
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [settingsLoading]);

  if (loading || !user) return <LoadingScreen />;

  function persistField<K extends SettingKey>(key: K, value: SettingsForm[K]) {
    const previous = formRef.current[key];
    const optimistic = { ...formRef.current, [key]: value };
    formRef.current = optimistic;
    setForm(optimistic);
    setSaveStates((states) => ({ ...states, [key]: "saving" }));
    if (key === "preferredTheme") setUITheme(value as SettingsForm["preferredTheme"]);
    try {
      localStorage.setItem(`energyos:settings:${userId}`, JSON.stringify(optimistic));
    } catch {
      formRef.current = { ...optimistic, [key]: previous };
      setForm(formRef.current);
      setSaveStates((states) => ({ ...states, [key]: "error" }));
      setSaveError("Não foi possível salvar esta preferência neste dispositivo. Libere espaço e tente novamente.");
      failedSaves.current.set(key, value);
      setRetryAvailable(true);
      return;
    }

    const save = saveQueue.current.then(async () => {
      try {
        if (key === "dailyFocusRankingVisible") {
          await api.updateDailyFocusRankingVisible(value as boolean);
        } else {
          await api.saveSettings({ [key]: value });
        }
        failedSaves.current.delete(key);
        setRetryAvailable(failedSaves.current.size > 0);
        setSaveStates((states) => ({ ...states, [key]: "saved" }));
        if (failedSaves.current.size === 0) setSaveError("");
        window.dispatchEvent(new Event("energyos:settings-changed"));
        window.setTimeout(() => {
          setSaveStates((states) => states[key] === "saved" ? { ...states, [key]: undefined } : states);
        }, 2400);
      } catch (error) {
        if (Object.is(formRef.current[key], value)) {
          formRef.current = { ...formRef.current, [key]: previous };
          setForm(formRef.current);
          if (key === "preferredTheme") setUITheme(formRef.current.preferredTheme);
          try {
            localStorage.setItem(`energyos:settings:${userId}`, JSON.stringify(formRef.current));
          } catch {
            // The primary save error below still explains the failed preference.
          }
        }
        failedSaves.current.set(key, value);
        setRetryAvailable(true);
        setSaveStates((states) => ({ ...states, [key]: "error" }));
        setSaveError(`Não foi possível salvar a preferência: ${error instanceof Error ? error.message : "Erro desconhecido."}`);
      }
    });
    saveQueue.current = save;
  }

  // Enabling a reminder requests notification permission on the gesture when
  // the browser hasn't decided yet, so the toggle is self-serve.
  async function setReminderField<K extends "reminderCheckinEnabled" | "reminderFocusEnabled" | "reminderSleepEnabled">(
    key: K,
    value: boolean,
  ) {
    if (value) {
      let permission = notificationPermission();
      if (permission === "default") {
        permission = await requestNotificationPermission();
      }
      if (permission !== "granted") {
        setSaveError(permission === "denied"
          ? "As notificações estão bloqueadas. Libere a permissão nas configurações do site para ativar os lembretes."
          : "Este navegador não disponibilizou notificações. Você pode tentar novamente nas configurações do site.");
        return;
      }
    }
    persistField(key, value);
  }

  async function handleReplayTour() {
    try {
      await api.saveSettings({ onboardingCompleted: false });
    } catch (error) {
      setSaveError(`Não foi possível preparar o tour: ${error instanceof Error ? error.message : "Erro desconhecido."}`);
      return;
    }
    try {
      localStorage.removeItem("energyos:onboarded");
    } catch {
      setSaveError("Não foi possível limpar o estado do tour neste dispositivo.");
    }
    router.push("/dashboard");
  }

  function retryFailedSave() {
    const failed = failedSaves.current.entries().next().value as [SettingKey, SettingsForm[SettingKey]] | undefined;
    if (failed) persistField(failed[0], failed[1]);
  }

  async function enableReminder<K extends "reminderCheckinEnabled" | "reminderFocusEnabled" | "reminderSleepEnabled">(
    key: K,
    value: boolean,
  ) {
    await setReminderField(key, value);
  }

  function verifyNotificationPermission() {
    setPermissionVersion((version) => version + 1);
  }

  async function sendTestNotification() {
    try {
      if (isPremium) {
        // Premium users test a real personalized reminder message.
        const message = await api.testPremiumReminder("focus", 1);
        osNotify(message.title, message.body, "energyos-test-premium", message.url);
        setTestNotificationMessage("Notificação de teste Premium enviada.");
        return;
      }
      const notification = new Notification("Notificação de teste", {
        body: "Os lembretes do energyOS estão funcionando.",
        tag: "energyos-test",
        icon: "/Icons_energy_OS/icon-192.png",
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      setTestNotificationMessage("Notificação de teste enviada.");
    } catch (error) {
      setTestNotificationMessage(`Não foi possível enviar: ${error instanceof Error ? error.message : "erro do navegador"}.`);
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
      <main className="settings-page min-h-screen px-4 py-8 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10">
            <Link href="/dashboard" className="flex items-center gap-2 text-sm text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
              <ChevronLeft size={18} /> Voltar
            </Link>
          </div>
          <Header eyebrow="CONFIGURAÇÕES" title="Configurações" />
          <p className="mb-7 mt-2 text-sm text-[var(--text-muted)]">Seu ritmo, suas regras. Personalize a experiência do energyOS.</p>

        {loadError && (
          <div role="alert" className="settings-alert settings-alert-error mb-5">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{loadError}</span>
            <button type="button" onClick={() => void loadSettings()} className="settings-alert-action">
              <RefreshCw size={14} /> Tentar novamente
            </button>
          </div>
        )}
        {saveError && (
          <div role="alert" aria-live="assertive" className="settings-alert settings-alert-error mb-5">
            <AlertCircle size={18} aria-hidden="true" />
            <span className="min-w-0 flex-1">{saveError}</span>
            {retryAvailable && (
              <button type="button" onClick={retryFailedSave} className="settings-alert-action">
                <RefreshCw size={14} /> Tentar de novo
              </button>
            )}
          </div>
        )}

        <div className="settings-layout">
          <nav aria-label="Navegação das configurações" className="settings-nav">
            {[
              ["appearance", "Aparência", Palette],
              ["social", "Social", Users],
              ["schedule", "Horários", Clock3],
              ["reminders", "Lembretes", Bell],
              ["app", "App", Smartphone],
              ...(isAdmin ? [["administration", "Admin", ShieldCheck]] : []),
            ].map(([id, label, Icon]) => {
              const SectionIcon = Icon as typeof Palette;
              return (
                <a
                  key={id as string}
                  href={`#${id as string}`}
                  onClick={(event) => {
                    event.preventDefault();
                    setActiveSection(id as string);
                    document.getElementById(id as string)?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
                  }}
                  className={activeSection === id ? "settings-nav-link active" : "settings-nav-link"}
                  aria-current={activeSection === id ? "location" : undefined}
                >
                  <SectionIcon size={16} aria-hidden="true" /> {label as string}
                </a>
              );
            })}
          </nav>

          <div className="settings-content">
            {settingsLoading ? (
              <div className="space-y-5" aria-label="Carregando configurações" aria-busy="true">
                {[0, 1, 2, 3].map((item) => <div key={item} className="settings-skeleton" />)}
              </div>
            ) : (
              <>
                <SettingsSection id="appearance" title="Aparência" kicker="PERSONALIZE SEU ESPAÇO" icon={<Palette size={18} />} delay={0} reducedMotion={reduceMotion}>
                  <ToggleRow
                    label="Temas sazonais"
                    description="Cores e decorações acompanham as datas comemorativas; a loja continua ligada à temporada real."
                    checked={form.seasonalThemesEnabled ?? true}
                    status={saveStates.seasonalThemesEnabled}
                    onChange={(value) => persistField("seasonalThemesEnabled", value)}
                  />
                  {isPremium ? (
                  <div className="settings-control-group">
                    <div className="settings-control-heading">
                      <div>
                        <h3>Tema sazonal</h3>
                        <p>Automático acompanha o calendário. Temas manuais mudam a decoração e a prévia, sem liberar compras fora da temporada.</p>
                      </div>
                    </div>
                    <div className="season-cards">
                      {[
                        { id: "auto", label: "Automático", colors: ["#40c9ff", "#9d7bff"], icon: <Sparkles size={19} />, description: `Calendário real${getActiveSeason() ? ` · ${getActiveSeason()?.name} agora` : " · sem temporada ativa"}` },
                        ...SEASONS.map((season) => ({
                          id: season.id,
                          label: season.name,
                          colors: [season.accent, season.id === "christmas" ? "#4ade80" : season.id === "halloween" ? "#8b5cf6" : "#ffd76b"],
                          icon: <span aria-hidden="true">{season.id === "christmas" ? "🎄" : season.id === "halloween" ? "🎃" : season.id === "newyear" ? "✨" : "🐣"}</span>,
                          description: `Prévia ${season.name}`,
                        })),
                        {
                          id: "prime",
                          label: "EnergyOS Prime",
                          colors: ["var(--prime-electric-blue)", "var(--prime-purple)"],
                          icon: <Sparkles size={18} />,
                          description: "Vidro, profundidade e LED",
                        },
                      ].map((season) => (
                        <SeasonCard
                          key={season.id}
                          label={season.label}
                          description={season.description}
                          colors={season.colors}
                          icon={season.icon}
                          selected={(form.seasonalTheme ?? "auto") === season.id}
                          disabled={season.id !== "auto" && season.id !== "prime" && form.seasonalThemesEnabled === false}
                          onClick={() => persistField("seasonalTheme", season.id)}
                        />
                      ))}
                    </div>
                    <SaveStatus state={saveStates.seasonalTheme} />
                  </div>
                  ) : (
                    <Link href="/premium" className="prime-locked-card">
                      <ShieldCheck size={17} aria-hidden="true" />
                      <span>
                        <strong>Temas personalizados · Premium</strong>
                        <small>O tema automático segue o calendário para você.</small>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  )}
                  {isPremium && (
                    <ToggleRow
                      label="Efeitos avançados"
                      description="Ative ou reduza os efeitos de profundidade, parallax e LED do EnergyOS Prime."
                      checked={form.primeEffectsEnabled !== false}
                      status={saveStates.primeEffectsEnabled}
                      onChange={(value) => persistField("primeEffectsEnabled", value)}
                    />
                  )}
                  <div className="settings-control-group">
                    <div className="settings-control-heading">
                      <div><h3>Tema da interface</h3><p>Aplicado imediatamente em todas as telas.</p></div>
                      <SaveStatus state={saveStates.preferredTheme} />
                    </div>
                    <div className="theme-segment" role="group" aria-label="Tema da interface">
                      {([
                        ["system", "Sistema", <Sparkles key="system" size={15} />],
                        ["light", "Claro", <Sun key="light" size={15} />],
                        ["dark", "Escuro", <Moon key="dark" size={15} />],
                      ] as const).map(([theme, label, icon]) => (
                        <button
                          key={theme}
                          type="button"
                          aria-pressed={form.preferredTheme === theme}
                          onClick={() => persistField("preferredTheme", theme)}
                          className="theme-segment-option"
                        >
                          {form.preferredTheme === theme && <motion.span layoutId="theme-segment" className="theme-segment-indicator" transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 32 }} />}
                          <span className="relative z-10 inline-flex items-center gap-2">{icon}{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </SettingsSection>

                <SettingsSection id="social" title="Social" kicker="SUA PRESENÇA" icon={<Users size={18} />} delay={0.04} reducedMotion={reduceMotion}>
                  <ToggleRow
                    label="Aparecer no ranking de foco do dia"
                    description="Quando desativado, seu perfil não aparece para outras pessoas. Sua posição continua visível somente para você."
                    checked={form.dailyFocusRankingVisible ?? true}
                    status={saveStates.dailyFocusRankingVisible}
                    onChange={(value) => persistField("dailyFocusRankingVisible", value)}
                  />
                  <ToggleRow
                    label="Mostrar badge Premium"
                    description="Exibe o selo Premium ao lado do seu nome no perfil e na barra lateral. Outros usuários continuam vendo seu selo."
                    checked={form.showPremiumBadge ?? true}
                    status={saveStates.showPremiumBadge}
                    onChange={(value) => persistField("showPremiumBadge", value)}
                  />
                </SettingsSection>

                <SettingsSection id="schedule" title="Horários padrão" kicker="SEU RITMO" icon={<Clock3 size={18} />} delay={0.08} reducedMotion={reduceMotion}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TimeField
                      label="Horário de sono"
                      value={form.sleepTime ?? "23:00"}
                      icon={<Moon size={16} />}
                      status={saveStates.sleepTime}
                      onChange={(value) => persistField("sleepTime", value)}
                    />
                    <TimeField
                      label="Horário de foco"
                      value={form.focusTime ?? "08:00"}
                      icon={<Zap size={16} />}
                      status={saveStates.focusTime}
                      onChange={(value) => persistField("focusTime", value)}
                    />
                  </div>
                  {form.sleepTime === form.focusTime ? (
                    <div className="settings-inline-warning" role="status">
                      <AlertCircle size={16} /> Os horários de sono e foco estão iguais. Ajuste um deles para calcular sua duração de descanso.
                    </div>
                  ) : (
                    <div className="sleep-summary">
                      <span className="sleep-summary-icon"><Moon size={17} /></span>
                      <div>
                        <strong>
                          {(() => {
                            const minutes = sleepDurationMinutes(form.sleepTime ?? "23:00", form.focusTime ?? "08:00");
                            return minutes === null ? "Defina seus horários" : `Você dorme ${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}min` : ""} por noite`;
                          })()}
                        </strong>
                        <span>Considerando o intervalo até seu horário de foco, inclusive atravessando a meia-noite.</span>
                      </div>
                    </div>
                  )}
                </SettingsSection>

                <SettingsSection id="reminders" title="Lembretes" kicker="NO SEU TEMPO" icon={<Bell size={18} />} delay={0.12} reducedMotion={reduceMotion}>
                  <p className="settings-helper">
                    <ShieldCheck size={15} />
                    Lembretes locais enquanto o energyOS estiver aberto. O check-in usa o horário de foco como referência ({form.focusTime ?? "08:00"}).
                  </p>
                  <div className="settings-toggle-list">
                    <ToggleRow
                      label="Notificações"
                      description="Ativar ou pausar todos os lembretes locais."
                      checked={form.notificationsEnabled}
                      status={saveStates.notificationsEnabled}
                      onChange={(value) => persistField("notificationsEnabled", value)}
                    />
                    <ToggleRow
                      label="Sons de notificação"
                      description="Tocar um som suave quando sua sessão de foco terminar."
                      checked={form.soundNotificationsEnabled}
                      status={saveStates.soundNotificationsEnabled}
                      onChange={(value) => persistField("soundNotificationsEnabled", value)}
                    />
                    <ToggleRow
                      label="Lembrete de foco"
                      description={`Avisar às ${form.focusTime ?? "08:00"} para iniciar uma sessão.`}
                      checked={form.reminderFocusEnabled}
                      status={saveStates.reminderFocusEnabled}
                      onChange={(value) => void enableReminder("reminderFocusEnabled", value)}
                    />
                    <ToggleRow
                      label="Lembrete de check-in"
                      description={`Lembrar de registrar sono, estudo e energia às ${form.focusTime ?? "08:00"}.`}
                      checked={form.reminderCheckinEnabled}
                      status={saveStates.reminderCheckinEnabled}
                      onChange={(value) => void enableReminder("reminderCheckinEnabled", value)}
                    />
                    <ToggleRow
                      label="Hora de dormir"
                      description={`Avisar às ${form.sleepTime ?? "23:00"} para encerrar o dia.`}
                      checked={form.reminderSleepEnabled}
                      status={saveStates.reminderSleepEnabled}
                      onChange={(value) => void enableReminder("reminderSleepEnabled", value)}
                    />
                  </div>
                  {notificationPermissionState === "denied" ? (
                    <div key={permissionVersion} role="status" className="settings-alert settings-alert-error">
                      <AlertCircle size={18} />
                      <div className="min-w-0 flex-1">
                        <strong>Notificações bloqueadas</strong>
                        <p>Clique no ícone de controles/cadeado ao lado do endereço do site e permita notificações.</p>
                      </div>
                      <button type="button" onClick={verifyNotificationPermission} className="settings-alert-action">Verificar de novo</button>
                    </div>
                  ) : notificationPermissionState === "granted" ? (
                    <div key={permissionVersion} className="settings-notification-granted">
                      <span><CheckCircle2 size={16} /> Permissão de notificações ativa</span>
                      <button type="button" onClick={sendTestNotification} className="settings-secondary-button">Enviar notificação de teste</button>
                    </div>
                  ) : (
                    <p className="settings-permission-hint">Ao ativar um lembrete, o navegador solicitará permissão para notificações.</p>
                  )}
                  {testNotificationMessage && <p role="status" aria-live="polite" className="settings-permission-hint">{testNotificationMessage}</p>}
                  <PremiumRemindersCard isPremium={isPremium} />
                </SettingsSection>

                <SettingsSection id="premium" title="Premium" kicker="EXCLUSIVO" icon={<PremiumIcon size={22} alt="" />} delay={0.18} reducedMotion={reduceMotion}>
                  {premiumStatus?.subscription && (
                    <div className="mb-3 rounded-xl border border-violet-300/20 bg-violet-500/[.06] p-4">
                      <p className="text-sm font-semibold text-white">
                        Assinatura {premiumStatus.entitlements.isPremium ? "Premium" : "anterior"}
                        {" · "}{premiumStatus.subscription.plan === "annual" ? "Anual" : "Mensal"}
                      </p>
                      <dl className="mt-3 grid gap-2 text-xs text-[var(--text-muted)] sm:grid-cols-2">
                        <div>
                          <dt>Status</dt>
                          <dd className="text-[var(--text)]">{premiumStatus.subscription.status}</dd>
                        </div>
                        <div>
                          <dt>Pagamento</dt>
                          <dd className="text-[var(--text)]">{premiumStatus.subscription.paymentStatus ?? "Sem atualização recente"}</dd>
                        </div>
                        <div>
                          <dt>Início</dt>
                          <dd className="text-[var(--text)]">
                            {premiumStatus.subscription.startedAt
                              ? new Date(premiumStatus.subscription.startedAt).toLocaleDateString("pt-BR")
                              : "Não informado"}
                          </dd>
                        </div>
                        <div>
                          <dt>Próxima cobrança / acesso até</dt>
                          <dd className="text-[var(--text)]">
                            {premiumStatus.subscription.nextBillingAt
                              ? new Date(premiumStatus.subscription.nextBillingAt).toLocaleDateString("pt-BR")
                              : new Date(premiumStatus.subscription.accessUntil).toLocaleDateString("pt-BR")}
                          </dd>
                        </div>
                      </dl>
                      {premiumStatus.subscription.status === "late" && (
                        <p className="mt-3 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" role="alert">
                          Houve um problema na renovação do seu Premium — regularize o pagamento na Kiwify.
                        </p>
                      )}
                      {premiumStatus.subscription.status === "canceled" && (
                        <p className="mt-3 rounded-lg border border-cyan-400/25 bg-cyan-500/[.08] px-3 py-2 text-xs text-cyan-200" role="status">
                          Assinatura cancelada — acesso até {new Date(premiumStatus.subscription.accessUntil).toLocaleDateString("pt-BR")}.
                        </p>
                      )}
                      {KIWIFY_CUSTOMER_AREA_URL ? (
                        <a
                          href={KIWIFY_CUSTOMER_AREA_URL}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-cyan-200 hover:underline"
                        >
                          Gerenciar ou cancelar na Kiwify <ExternalLink size={13} />
                        </a>
                      ) : (
                        <p className="mt-3 text-xs text-[var(--text-muted)]">
                          Para gerenciar ou cancelar, use a área de gestão indicada pela Kiwify no e-mail da compra.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="mb-3">
                    <p className="text-sm font-semibold text-white">Já comprou com outro e-mail?</p>
                    <p className="mt-1 mb-3 text-xs text-[var(--text-muted)]">
                      Enviaremos um código de confirmação para o e-mail usado na compra para vincular o Premium à sua conta.
                    </p>
                    <PurchaseEmailLink
                      onLinked={() => {
                        api.getPremiumStatus().then(setPremiumStatus).catch(() => {});
                      }}
                    />
                  </div>
                  <Link
                    href="/premium"
                    className="flex items-center gap-3 rounded-xl border border-violet-400/30 bg-gradient-to-r from-violet-500/15 to-cyan-400/10 px-4 py-3.5 text-sm font-semibold text-white transition hover:border-violet-300/60 hover:from-violet-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                  >
                    <PremiumIcon size={22} alt="" className="shrink-0" />
                    <span className="min-w-0 flex-1">
                      Conhecer o EnergyOS Premium
                      <span className="block text-xs font-normal text-[var(--text-muted)]">Selo exclusivo, mais escudos, calendário e mais</span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-[var(--text-muted)]" />
                  </Link>
                </SettingsSection>

                {isAdmin && (
                  <SettingsSection id="administration" title="Administração" kicker="GERENCIE A COMUNIDADE" icon={<ShieldCheck size={18} />} delay={0.2} reducedMotion={reduceMotion}>
                    <AdminPanelCard />
                  </SettingsSection>
                )}

                <SettingsSection id="integrations" title="Integrações" kicker="SINCRONIZE SEU FLUXO" icon={<CalendarSync size={18} />} delay={0.19} reducedMotion={reduceMotion}>
                  <Suspense fallback={null}><GoogleCalendarCard /></Suspense>
                </SettingsSection>

                <SettingsSection id="app" title="App" kicker="ENERGYOS EM TODO LUGAR" icon={<Smartphone size={18} />} delay={0.16} reducedMotion={reduceMotion}>
                  <div className="app-teaser">
                    <motion.div className="app-teaser-devices" animate={reduceMotion ? undefined : { y: [0, -5, 0] }} transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}>
                      <span><Smartphone size={25} /></span><span><Monitor size={34} /></span>
                    </motion.div>
                    <div>
                      <span className="app-coming-soon">EM BREVE</span>
                      <h3>Aplicativos para celular e desktop</h3>
                      <p>Estamos preparando experiências nativas para acompanhar seu ritmo em qualquer lugar.</p>
                    </div>
                  </div>
                </SettingsSection>
              </>
            )}
          </div>
        </div>

          {/* Conta */}
          <motion.div initial={reduceMotion ? false : { opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="settings-card mt-8 p-6">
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
      </main>
    </AppShell>
  );
}

function SettingsSection({
  id,
  title,
  kicker,
  icon,
  delay,
  reducedMotion,
  children,
}: {
  id: string;
  title: string;
  kicker: string;
  icon: React.ReactNode;
  delay: number;
  reducedMotion: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.section
      id={id}
      className="settings-card"
      initial={reducedMotion ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.42, delay, ease: [0.16, 1, 0.3, 1] }}
      whileHover={reducedMotion ? undefined : { y: -2, rotateX: 0.35, rotateY: -0.35 }}
    >
      <span className="settings-lights" aria-hidden="true" />
      <header className="settings-section-heading">
        <span className="settings-section-icon">{icon}</span>
        <div>
          <span className="settings-kicker">{kicker}</span>
          <h2>{title}</h2>
        </div>
      </header>
      <div className="settings-section-body">{children}</div>
    </motion.section>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  status,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  status?: SaveState;
  onChange: (value: boolean) => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <div className="settings-toggle-row">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-[var(--text)]">{label}</div>
        <div className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{description}</div>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <SaveStatus state={status} />
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          onClick={() => onChange(!checked)}
          className={`settings-switch ${checked ? "is-on" : ""}`}
        >
          <motion.span
            className="settings-switch-thumb"
            animate={{ x: checked ? 20 : 0 }}
            transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 32 }}
          />
        </button>
      </div>
    </div>
  );
}

function SaveStatus({ state }: { state?: SaveState }) {
  const label = state === "saving" ? "Salvando…" : state === "error" ? "Falha ao salvar" : state === "saved" ? "Salvo ✓" : "";
  return (
    <span className={`settings-save-status ${state ?? ""}`} aria-live="polite">
      {state === "saving" && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
      {state === "saved" && <Check size={12} aria-hidden="true" />}
      {label}
    </span>
  );
}

// ── Premium Smart Reminders ─────────────────────────────────────────────────

const PREMIUM_REMINDER_META: Record<PremiumReminderType, { label: string; slot1: string; slot2: string }> = {
  focus: { label: "Foco", slot1: "Manhã — iniciar o dia focado", slot2: "Tarde — segunda rodada de foco" },
  checkin: { label: "Check-in", slot1: "Manhã — registrar sono e energia", slot2: "Noite — registrar estudo e revisar o dia" },
  sleep: { label: "Hora de dormir", slot1: "Desacelerar — 1h antes de deitar", slot2: "Chamada final — na hora de dormir" },
};

function SlotChip({
  slot,
  reminderType,
  slotIndex,
  disabled,
  busy,
  onChange,
  onTimeChange,
}: {
  slot: PremiumReminderSettingsState["slots"][number] | undefined;
  reminderType: PremiumReminderType;
  slotIndex: 1 | 2;
  disabled: boolean;
  busy: boolean;
  onChange: (value: boolean) => void;
  onTimeChange: (value: string) => void;
}) {
  const enabled = slot?.enabled ?? false;
  return (
    <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${enabled ? "border-violet-300/30 bg-violet-500/[.08]" : "border-white/10 bg-white/[.03]"}`}>
      <div className="flex flex-col">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Slot {slotIndex}</span>
        <TimeField
          label={`Slot ${slotIndex}`}
          value={slot?.time ?? "08:00"}
          icon={<Clock3 size={13} />}
          onChange={(value) => onTimeChange(value)}
        />
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={`${PREMIUM_REMINDER_META[reminderType].label} slot ${slotIndex}`}
        disabled={disabled || busy}
        onClick={() => onChange(!enabled)}
        className={`settings-switch ${enabled ? "is-on" : ""} ${disabled || busy ? "opacity-50" : ""}`}
      >
        <span className="settings-switch-thumb" style={{ transform: enabled ? "translateX(20px)" : "translateX(0)" }} />
      </button>
    </div>
  );
}

function PremiumRemindersCard({ isPremium }: { isPremium: boolean }) {
  const [settings, setSettings] = useState<PremiumReminderSettingsState | null>(null);
  const [schedule, setSchedule] = useState<PremiumReminderScheduleSlot[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");
  const [pushHint, setPushHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [reduceBusy, setReduceBusy] = useState(false);
  const [reduceDone, setReduceDone] = useState(false);

  const reloadSchedule = useCallback(async (enabled: boolean) => {
    if (!enabled) {
      setSchedule([]);
      return;
    }
    try {
      const next = await api.getPremiumReminderSchedule();
      setSchedule(next.slots ?? []);
    } catch {
      setSchedule([]);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getPremiumReminders()
      .then((next) => {
        if (!active) return;
        setSettings(next);
        void reloadSchedule(next.enabled);
      })
      .catch(() => active && setLoadFailed(true));
    return () => {
      active = false;
    };
  }, [isPremium, reloadSchedule]);

  async function save(input: Parameters<typeof api.savePremiumReminders>[0], optimistic: PremiumReminderSettingsState) {
    setBusy(true);
    setError("");
    const previous = settings;
    setSettings(optimistic);
    try {
      const next = await api.savePremiumReminders(input);
      setSettings(next);
      void reloadSchedule(next.enabled);
      window.dispatchEvent(new Event("energyos:settings-changed"));
    } catch (saveError) {
      setSettings(previous);
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleMaster(value: boolean) {
    if (!settings) return;
    if (value) {
      let permission = notificationPermission();
      if (permission === "default") permission = await requestNotificationPermission();
      if (permission !== "granted") {
        setError("Ative a permissão de notificações no navegador para receber os lembretes Premium.");
        return;
      }
      // Web push: the browser that subscribed receives reminders with the tab
      // closed. Without it, reminders fall back to local scheduling.
      const push = await subscribeToPush();
      setPushHint(
        push.ok
          ? "Push ativo — você recebe lembretes mesmo com o energyOS fechado."
          : "Sem push neste navegador: os lembretes Premium funcionam enquanto o energyOS estiver aberto.",
      );
    }
    await save({ enabled: value }, { ...settings, enabled: value });
  }

  async function toggleSlot(reminderType: PremiumReminderType, slotIndex: 1 | 2, value: boolean) {
    if (!settings) return;
    await save(
      { slots: [{ reminderType, slotIndex, enabled: value }] },
      {
        ...settings,
        slots: settings.slots.map((slot) =>
          slot.reminderType === reminderType && slot.slotIndex === slotIndex ? { ...slot, enabled: value } : slot,
        ),
      },
    );
  }

  async function changeSlotTime(reminderType: PremiumReminderType, slotIndex: 1 | 2, time: string) {
    if (!settings) return;
    await save(
      { slots: [{ reminderType, slotIndex, time }] },
      {
        ...settings,
        slots: settings.slots.map((slot) =>
          slot.reminderType === reminderType && slot.slotIndex === slotIndex ? { ...slot, time } : slot,
        ),
      },
    );
  }

  async function reduceNotifications() {
    setReduceBusy(true);
    try {
      const next = await api.reducePremiumNotifications();
      setSettings(next);
      void reloadSchedule(next.enabled);
      setReduceDone(true);
      window.dispatchEvent(new Event("energyos:settings-changed"));
    } catch (reduceError) {
      setError(reduceError instanceof Error ? reduceError.message : "Não foi possível reduzir as notificações.");
    } finally {
      setReduceBusy(false);
    }
  }

  async function acceptSuggestion(reminderType: PremiumReminderType, slotIndex: 1 | 2) {
    if (!settings) return;
    setBusy(true);
    setError("");
    try {
      const next = await api.acceptPremiumSuggestion(reminderType, slotIndex);
      setSettings(next);
      void reloadSchedule(next.enabled);
      window.dispatchEvent(new Event("energyos:settings-changed"));
    } catch (acceptError) {
      setError(acceptError instanceof Error ? acceptError.message : "Não foi possível aceitar a sugestão.");
    } finally {
      setBusy(false);
    }
  }

  if (!isPremium) {
    return (
      <div className="mt-4 rounded-xl border border-violet-300/20 bg-violet-500/[.06] p-4">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-violet-300" />
          <p className="text-sm font-semibold text-white">Premium Smart Reminders</p>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          Recurso exclusivo Premium: dois horários por lembrete, mensagens personalizadas com seu streak, XP e Liga,
          além de notificações mesmo com o energyOS fechado.
        </p>
        <Link
          href="/premium"
          className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-cyan-200 hover:underline"
        >
          Conhecer o Premium <ExternalLink size={13} />
        </Link>
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="settings-inline-warning mt-4" role="status">
        <AlertCircle size={16} /> Não foi possível carregar os Premium Smart Reminders. Tente novamente mais tarde.
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="mt-4 flex items-center gap-2 text-xs text-[var(--text-muted)]" role="status">
        <Loader2 size={14} className="animate-spin" /> Carregando Premium Smart Reminders…
      </div>
    );
  }

  const types: PremiumReminderType[] = ["focus", "checkin", "sleep"];
  const preview = schedule[0];

  return (
    <div className="mt-4 rounded-xl border border-violet-300/20 bg-violet-500/[.06] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles size={16} className="text-violet-300" /> Premium Smart Reminders
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
            Dois horários por lembrete, com mensagens montadas a partir do seu streak, XP, Liga e escudos.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.enabled}
          aria-label="Premium Smart Reminders"
          disabled={busy}
          onClick={() => void toggleMaster(!settings.enabled)}
          className={`settings-switch shrink-0 ${settings.enabled ? "is-on" : ""} ${busy ? "opacity-50" : ""}`}
        >
          <span className="settings-switch-thumb" style={{ transform: settings.enabled ? "translateX(20px)" : "translateX(0)" }} />
        </button>
      </div>

      {settings.enabled && (
        <>
          {settings.vacationMode ? (
            <div className="settings-inline-warning mt-3" role="status">
              <AlertCircle size={16} /> Modo férias ativo — os lembretes estão pausados.
            </div>
          ) : (
            <>
              <div className="mt-4 space-y-3">
                {types.map((type) => {
                  const meta = PREMIUM_REMINDER_META[type];
                  const slot1 = settings.slots.find((slot) => slot.reminderType === type && slot.slotIndex === 1);
                  const slot2 = settings.slots.find((slot) => slot.reminderType === type && slot.slotIndex === 2);
                  const rowPreview = schedule.find((slot) => slot.reminderType === type);
                  return (
                    <div key={type} className="rounded-xl border border-white/10 bg-white/[.03] p-3">
                      <p className="text-sm font-semibold text-[var(--text)]">{meta.label}</p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{meta.slot1} · {meta.slot2}</p>
                      <div className="mt-2 flex flex-wrap items-stretch gap-2">
                        <SlotChip
                          slot={slot1}
                          reminderType={type}
                          slotIndex={1}
                          disabled={busy}
                          busy={busy}
                          onChange={(value) => void toggleSlot(type, 1, value)}
                          onTimeChange={(value) => void changeSlotTime(type, 1, value)}
                        />
                        <SlotChip
                          slot={slot2}
                          reminderType={type}
                          slotIndex={2}
                          disabled={busy}
                          busy={busy}
                          onChange={(value) => void toggleSlot(type, 2, value)}
                          onTimeChange={(value) => void changeSlotTime(type, 2, value)}
                        />
                      </div>
                      {slot1?.suggestedTime && (
                        <div className="mt-2 flex items-center gap-2 text-[11px] text-cyan-200" role="status">
                          <Sparkles size={12} />
                          <span>Ignoramos este horário algumas vezes. Sugestão: {slot1.suggestedTime}.</span>
                          <button
                            type="button"
                            onClick={() => void acceptSuggestion(type, 1)}
                            className="settings-secondary-button !px-2 !py-1 !text-[11px]"
                          >
                            Aceitar
                          </button>
                        </div>
                      )}
                      {slot2?.suggestedTime && (
                        <div className="mt-2 flex items-center gap-2 text-[11px] text-cyan-200" role="status">
                          <Sparkles size={12} />
                          <span>Sugestão para o slot 2: {slot2.suggestedTime}.</span>
                          <button
                            type="button"
                            onClick={() => void acceptSuggestion(type, 2)}
                            className="settings-secondary-button !px-2 !py-1 !text-[11px]"
                          >
                            Aceitar
                          </button>
                        </div>
                      )}
                      {rowPreview && (
                        <div className="mt-3 flex items-start gap-2 rounded-lg border border-white/10 bg-black/30 p-2.5">
                          <Image src="/Icons_energy_OS/icon-192.png" alt="" width={28} height={28} className="mt-0.5 rounded-md" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white">{rowPreview.title}</p>
                            <p className="text-[11px] leading-snug text-[var(--text-muted)]">{rowPreview.body}</p>
                          </div>
                          <span className="ml-auto shrink-0 text-[10px] text-[var(--text-muted)]">prévia</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--text)]">Silêncio a partir de</p>
                  <TimeField label="Silêncio a partir de" value={settings.quietStart} icon={<Moon size={14} />} onChange={(value) => void save({ quietStart: value }, { ...settings, quietStart: value })} />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[var(--text)]">Silêncio até</p>
                  <TimeField label="Silêncio até" value={settings.quietEnd} icon={<Sun size={14} />} onChange={(value) => void save({ quietEnd: value }, { ...settings, quietEnd: value })} />
                </div>
              </div>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Nenhuma notificação nesse intervalo — exceto a sua Hora de dormir, que nunca é bloqueada.
              </p>

              <div className="mt-3">
                <p className="text-xs font-semibold text-[var(--text)]">Limite diário de notificações</p>
                <div className="mt-1 flex items-center gap-2">
                  <select
                    aria-label="Limite diário de notificações"
                    value={settings.dailyCap}
                    disabled={busy}
                    onChange={(event) => void save({ dailyCap: Number(event.target.value) }, { ...settings, dailyCap: Number(event.target.value) })}
                    className="rounded-lg border border-white/10 bg-white/[.04] px-2 py-1.5 text-xs text-[var(--text)]"
                  >
                    {Array.from({ length: 9 }, (_, index) => index + 4).map((value) => (
                      <option key={value} value={value} className="bg-[#1a1030] text-white">
                        {value} por dia
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[var(--text-muted)]">mínimo de 45 minutos entre notificações</span>
                </div>
              </div>

              {pushHint && <p className="mt-3 text-[11px] text-[var(--text-muted)]">{pushHint}</p>}
              {!settings.pushActive && (
                <p className="mt-1 text-[11px] text-amber-200/80">
                  Push não está ativo neste navegador: os lembretes chegam enquanto o energyOS estiver aberto. Toque em um
                  toggle acima para solicitar a permissão de push.
                </p>
              )}

              <div className="mt-4">
                <button type="button" onClick={() => void reduceNotifications()} disabled={reduceBusy} className="settings-secondary-button">
                  {reduceBusy ? <Loader2 size={13} className="animate-spin" /> : <Bell size={13} />}
                  {reduceDone ? "Notificações reduzidas" : "Reduzir notificações (1 toque)"}
                </button>
                <span className="ml-2 text-[11px] text-[var(--text-muted)]">Desliga o slot 2 e baixa o limite para 4/dia.</span>
              </div>

              {preview && (
                <p className="mt-3 text-[11px] text-[var(--text-muted)]">
                  Prévia gerada com seus dados de hoje — atualiza todos os dias.
                </p>
              )}
            </>
          )}
        </>
      )}

      {error && (
        <p className="mt-3 text-xs text-red-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SeasonCard({
  label,
  description,
  colors,
  icon,
  selected,
  disabled,
  onClick,
}: {
  label: string;
  description: string;
  colors: string[];
  icon: React.ReactNode;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className={`season-card ${selected ? "selected" : ""}`}
      style={{ "--season-primary": colors[0], "--season-secondary": colors[1] } as React.CSSProperties}
    >
      <span className="season-card-preview">{icon}</span>
      <span className="season-card-name">{label}</span>
      <span className="season-card-description">{description}</span>
      {selected && <span className="season-card-check"><Check size={12} /></span>}
    </button>
  );
}

function TimeField({
  label,
  value,
  icon,
  status,
  onChange,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  status?: SaveState;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const hourSelectRef = useRef<HTMLSelectElement>(null);
  const [hours, minutes] = (draft || value).split(":");
  const reduceMotion = useReducedMotion() ?? false;

  const closePicker = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;

    const updatePosition = () => {
      const rect = trigger.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const margin = 12;
      const width = Math.min(320, Math.max(280, rect.width), viewportWidth - margin * 2);
      const height = popover.getBoundingClientRect().height;
      const belowTop = rect.bottom + 8;
      const belowFits = belowTop + height <= viewportHeight - margin;
      const aboveFits = rect.top - height - 8 >= margin;
      const placeBelow = belowFits || (!aboveFits && viewportHeight - rect.bottom >= rect.top);
      const desiredTop = placeBelow ? belowTop : rect.top - height - 8;
      const top = Math.max(margin, Math.min(desiredTop, viewportHeight - height - margin));
      const left = Math.max(
        margin,
        Math.min(rect.left, viewportWidth - width - margin),
      );
      setPosition((previous) => (
        previous?.top === top && previous.left === left && previous.width === width
          ? previous
          : { top, left, width }
      ));
    };

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(trigger);
    observer.observe(popover);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    window.visualViewport?.addEventListener("resize", updatePosition);
    window.visualViewport?.addEventListener("scroll", updatePosition);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      window.visualViewport?.removeEventListener("resize", updatePosition);
      window.visualViewport?.removeEventListener("scroll", updatePosition);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    hourSelectRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      closePicker(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, closePicker]);

  function handlePopoverKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closePicker();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = Array.from(
      popoverRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="time-field">
      <div className="time-field-label">
        <label>{label}</label>
        <SaveStatus state={status} />
      </div>
      <button
        type="button"
        ref={triggerRef}
        className="time-field-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${value}. Alterar horário`}
        onClick={() => {
          if (open) {
            closePicker();
            return;
          }
          setDraft(value);
          setOpen(true);
        }}
      >
        <span className="time-field-icon">{icon}</span>
        <span className="time-field-value">{value}</span>
        <span className="time-field-clock"><Clock3 size={20} aria-hidden="true" /></span>
      </button>
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={popoverRef}
              role="dialog"
              aria-label={`Escolher ${label.toLowerCase()}`}
              className="time-picker-popover"
              style={{
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                width: position?.width ?? undefined,
                visibility: position ? "visible" : "hidden",
              }}
              onKeyDown={handlePopoverKeyDown}
              initial={reduceMotion ? false : { opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
            >
              <div className="time-picker-value">{draft}</div>
              <div className="time-picker-selects">
                <label>
                  <span>Hora</span>
                  <select
                    ref={hourSelectRef}
                    value={hours}
                    aria-label="Hora"
                    onChange={(event) => setDraft(`${event.target.value}:${minutes}`)}
                  >
                    {Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0")).map((hour) => (
                      <option key={hour} value={hour}>{hour}</option>
                    ))}
                  </select>
                </label>
                <span className="time-picker-separator">:</span>
                <label>
                  <span>Minuto</span>
                  <select
                    value={minutes}
                    aria-label="Minuto"
                    onChange={(event) => setDraft(`${hours}:${event.target.value}`)}
                  >
                    {Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0")).map((minute) => (
                      <option key={minute} value={minute}>{minute}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="time-picker-actions">
                <button type="button" className="time-picker-cancel" onClick={() => closePicker()}>Cancelar</button>
                <button
                  type="button"
                  className="time-picker-save"
                  onClick={() => {
                    onChange(draft);
                    closePicker();
                  }}
                >
                  Salvar horário
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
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
