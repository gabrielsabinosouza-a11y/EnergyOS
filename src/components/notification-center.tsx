"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bell,
  CalendarDays,
  CheckCheck,
  CircleUserRound,
  Clock3,
  Flame,
  Gift,
  MessageCircle,
  Moon,
  Crown,
  CreditCard,
  Timer,
  CheckCircle2,
  RotateCw,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { useLanguage } from "@/lib/language-context";
import type { AppNotification, NotificationType } from "@/lib/db/notifications";

type Filter = "all" | "unread";

const PAGE_SIZE = 20;
const HEADER_POPOVER_OPEN_EVENT = "energyos:header-popover-open";

const NOTIFICATION_ICONS: Record<NotificationType, LucideIcon> = {
  friend_request: UserPlus,
  message: MessageCircle,
  group_invite: Users,
  achievement: Trophy,
  level_up: Sparkles,
  league_change: Trophy,
  streak_warning: Flame,
  streak_shield: Shield,
  seasonal_event: CalendarDays,
  daily_missions: CalendarDays,
  store_event: Gift,
  habit: CheckCircle2,
  sleep_checkin: Moon,
  focus_session: Timer,
  premium: Crown,
  payment: CreditCard,
  admin: ShieldCheck,
};

function notificationHref(notification: AppNotification): string {
  const rawUrl = notification.data.url;
  if (typeof rawUrl === "string" && rawUrl.startsWith("/") && !rawUrl.startsWith("//")) return rawUrl;
  switch (notification.type) {
    case "friend_request": return "/social?panel=friends";
    case "message": return "/social";
    case "group_invite": return "/grupos";
    case "achievement": return "/perfil#conquistas";
    case "level_up": return "/perfil";
    case "league_change": return "/liga";
    case "streak_warning":
    case "streak_shield": return "/dashboard";
    case "seasonal_event":
    case "store_event": return "/loja";
    case "daily_missions": return "/dashboard";
    case "habit": return "/dashboard";
    case "sleep_checkin": return "/sono";
    case "focus_session": return "/dashboard";
    case "premium":
    case "payment": return "/premium";
    case "admin": return "/admin";
  }
  return "/dashboard";
}

function relativeTime(value: string): string {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  const formatter = new Intl.RelativeTimeFormat("pt-BR", { numeric: "always" });
  const unit = units.find(([, seconds]) => elapsedSeconds >= seconds);
  if (!unit) return "agora";
  const [name, seconds] = unit;
  return formatter.format(-Math.floor(elapsedSeconds / seconds), name);
}

function isToday(value: string): boolean {
  const key = (date: Date) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return key(new Date(value)) === key(new Date());
}

function NotificationItem({
  notification,
  index,
  reduced,
  onOpen,
  onDismiss,
}: {
  notification: AppNotification;
  index: number;
  reduced: boolean;
  onOpen: (notification: AppNotification) => void;
  onDismiss: (notification: AppNotification) => void;
}) {
  const { t } = useLanguage();
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const Icon = NOTIFICATION_ICONS[notification.type] ?? CircleUserRound;
  const unread = notification.readAt === null;

  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (reduced || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTilt({
      x: -((event.clientY - rect.top) / rect.height - 0.5) * 8,
      y: ((event.clientX - rect.left) / rect.width - 0.5) * 8,
    });
  };

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, z: -10 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, z: 0 }}
      exit={{ opacity: 0, height: 0, marginBottom: 0 }}
      transition={{ duration: reduced ? 0.12 : 0.22, delay: reduced ? 0 : Math.min(index * 0.035, 0.21) }}
      style={{ perspective: 700 }}
      className="relative mb-2"
    >
      <button
        type="button"
        onClick={() => onOpen(notification)}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setTilt({ x: 0, y: 0 })}
        className={`notification-item group relative flex w-full items-start gap-3 overflow-hidden rounded-xl border p-3 pr-11 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
          unread
            ? "border-cyan-200/20 bg-cyan-200/[0.07] hover:bg-cyan-200/[0.12]"
            : "border-white/[0.07] bg-white/[0.025] hover:bg-white/[0.06]"
        }`}
        style={reduced ? undefined : {
          transform: `perspective(700px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
          transformStyle: "preserve-3d",
          transition: "transform 120ms ease-out",
        }}
      >
        <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg ${unread ? "bg-cyan-200/10 text-cyan-100" : "bg-white/[0.06] text-slate-300"}`}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-slate-100">{notification.title}</span>
            {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-200 shadow-[0_0_10px_rgba(103,232,249,.8)]" aria-label={t("notifications.unreadDot", "Não lida")} />}
          </span>
          <span className="mt-1 line-clamp-1 block text-xs text-slate-300/75">{notification.body}</span>
          <span className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-400"><Clock3 size={11} aria-hidden="true" />{relativeTime(notification.createdAt)}</span>
        </span>
      </button>
      <button
        type="button"
        aria-label={`Dispensar: ${notification.title}`}
        className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-md text-slate-400 opacity-60 transition hover:bg-white/10 hover:text-white focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        onClick={() => onDismiss(notification)}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </motion.div>
  );
}

export function NotificationCenter() {
  const router = useRouter();
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const bellRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const initialUnreadRef = useRef<number | null>(null);
  const itemsRef = useRef<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bellPulse, setBellPulse] = useState(0);
  const restoreFocusRef = useRef(false);

  const loadNotifications = useCallback(async (replace = true) => {
    const offset = replace ? 0 : itemsRef.current.length;
    try {
      if (replace) setLoading((isLoading) => isLoading && itemsRef.current.length === 0);
      else setLoadingMore(true);
      const response = await api.getNotifications(PAGE_SIZE, offset);
      const nextItems = replace ? response.notifications : [...itemsRef.current, ...response.notifications];
      itemsRef.current = nextItems;
      setItems(nextItems);
      setUnreadCount(response.unreadCount);
      setHasMore(response.hasMore);
      setError(null);
      if (initialUnreadRef.current === null) {
        initialUnreadRef.current = response.unreadCount;
      } else if (response.unreadCount > initialUnreadRef.current) {
        setBellPulse((pulse) => pulse + 1);
        initialUnreadRef.current = response.unreadCount;
      } else {
        initialUnreadRef.current = response.unreadCount;
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : t("notifications.errors.load", "Não foi possível carregar as notificações."));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadNotifications();
    }, 30_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void loadNotifications();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [loadNotifications]);

  useEffect(() => {
    if (open) return;
    if (restoreFocusRef.current) {
      bellRef.current?.focus();
      restoreFocusRef.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current?.contains(event.target as Node) || bellRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        restoreFocusRef.current = true;
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    const onOtherPopoverOpen = () => setOpen(false);
    window.addEventListener(HEADER_POPOVER_OPEN_EVENT, onOtherPopoverOpen);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(HEADER_POPOVER_OPEN_EVENT, onOtherPopoverOpen);
    };
  }, [open]);

  const markRead = async (notification: AppNotification) => {
    if (notification.readAt) return;
    await api.markNotificationRead(notification.id);
    setItems((current) => {
      const next = current.map((item) =>
        item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item,
      );
      itemsRef.current = next;
      return next;
    });
    setUnreadCount((count) => Math.max(0, count - 1));
  };

  const openNotification = async (notification: AppNotification) => {
    try {
      await markRead(notification);
      setOpen(false);
      router.push(notificationHref(notification));
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : t("notifications.errors.update", "Não foi possível atualizar a notificação."));
    }
  };

  const dismiss = async (notification: AppNotification) => {
    try {
      await api.dismissNotification(notification.id);
      setItems((current) => {
        const next = current.filter((item) => item.id !== notification.id);
        itemsRef.current = next;
        return next;
      });
      if (!notification.readAt) setUnreadCount((count) => Math.max(0, count - 1));
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : t("notifications.errors.dismiss", "Não foi possível dispensar a notificação."));
    }
  };

  const markAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      const readAt = new Date().toISOString();
      setItems((current) => {
        const next = current.map((item) => ({ ...item, readAt: item.readAt ?? readAt }));
        itemsRef.current = next;
        return next;
      });
      setUnreadCount(0);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : t("notifications.errors.markAllRead", "Não foi possível marcar as notificações como lidas."));
    }
  };

  const visibleItems = filter === "unread" ? items.filter((item) => !item.readAt) : items;
  const todayItems = visibleItems.filter((item) => isToday(item.createdAt));
  const olderItems = visibleItems.filter((item) => !isToday(item.createdAt));
  const enterTransition = reduced
    ? { duration: 0.12 }
    : { type: "spring" as const, stiffness: 430, damping: 34, mass: 0.8, duration: 0.32 };

  return (
    <div className="relative shrink-0">
      <motion.button
        ref={bellRef}
        type="button"
        aria-label={`Notificações, ${unreadCount} não lidas`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) {
            window.dispatchEvent(new Event(HEADER_POPOVER_OPEN_EVENT));
            void loadNotifications();
          }
        }}
        whileHover={reduced ? undefined : { y: -2, boxShadow: "0 0 18px rgba(113,212,255,.25)" }}
        whileTap={{ scale: 0.94 }}
        transition={{ duration: 0.16 }}
        className="relative flex h-[34px] w-[38px] items-center justify-center rounded-full border border-cyan-200/25 bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)] text-cyan-100 shadow-lg backdrop-blur-md transition hover:border-cyan-100/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]"
      >
        <motion.span
          key={bellPulse}
          whileHover={reduced ? undefined : { rotate: [0, -11, 8, -6, 3, 0] }}
          animate={bellPulse > 0 && !reduced ? { rotate: [0, -11, 8, -6, 3, 0] } : { rotate: 0 }}
          transition={{ duration: 0.58, ease: "easeOut" }}
          style={{ transformOrigin: "top center" }}
          aria-hidden="true"
        >
          <Bell size={16} />
        </motion.span>
        <AnimatePresence>
          {unreadCount > 0 && (
            <motion.span
              key={bellPulse || "initial"}
              initial={{ opacity: 0, scale: 0.55 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.55 }}
              transition={{ type: "spring", stiffness: 500, damping: 24 }}
              className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full border border-[var(--bg-primary)] bg-rose-400 px-1 text-[9px] font-bold leading-none text-slate-950 shadow-[0_0_10px_rgba(251,113,133,.5)]"
              aria-hidden="true"
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-label={t("notifications.title", "Notificações")}
            initial={reduced
              ? { opacity: 0 }
              : { opacity: 0, rotateX: -12, z: -16, scale: 0.96, y: -4 }}
            animate={reduced
              ? { opacity: 1 }
              : { opacity: 1, rotateX: 0, z: 0, scale: 1, y: 0 }}
            exit={reduced
              ? { opacity: 0, transition: { duration: 0.12 } }
              : { opacity: 0, rotateX: -5, scale: 0.98, y: -3, transition: { duration: 0.18, ease: "easeIn" } }}
            transition={enterTransition}
            style={{ transformOrigin: "top right", perspective: 1000 }}
            className="notification-panel fixed inset-x-2 bottom-[calc(82px+env(safe-area-inset-bottom,0px))] z-[120] flex max-h-[min(76vh,680px)] flex-col overflow-hidden rounded-2xl border border-cyan-100/25 bg-[#081421]/95 p-3 shadow-[0_24px_70px_rgba(0,0,0,.62),0_0_30px_rgba(83,190,255,.12),inset_0_1px_0_rgba(255,255,255,.12)] backdrop-blur-2xl sm:inset-x-auto sm:right-4 sm:w-[min(24rem,calc(100vw-2rem))] md:absolute md:inset-x-auto md:bottom-auto md:right-0 md:top-[calc(100%+10px)] md:z-50 md:max-h-[min(72vh,680px)]"
          >
            <div className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-white/20 md:hidden" aria-hidden="true" />
            <header className="flex items-center justify-between gap-3 px-1 pb-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-slate-100">{t("notifications.title", "Notificações")}</h2>
                <p className="mt-0.5 text-[11px] text-slate-400">{unreadCount} {t("notifications.unreadCount", "não lidas")}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  disabled={unreadCount === 0}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-transparent px-2.5 py-1 text-[12px]! leading-none! font-medium! text-white/70 transition hover:bg-white/[.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-white/70"
                >
                  <CheckCheck size={14} aria-hidden="true" />
                  {t("notifications.markAllRead", "Marcar como lidas")}
                </button>
                <button
                  type="button"
                  aria-label={t("notifications.close", "Fechar notificações")}
                  onClick={() => { restoreFocusRef.current = true; setOpen(false); }}
                  className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </header>

            <div className="mb-2 flex items-center justify-between border-b border-white/[.08] px-1 pb-2">
              <div className="flex gap-1" role="tablist" aria-label={t("notifications.filterAria", "Filtrar notificações")}>
                {(["all", "unread"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={filter === value}
                    onClick={() => setFilter(value)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 ${filter === value ? "bg-cyan-200/10 font-semibold text-cyan-100" : "text-slate-400 hover:text-white"}`}
                  >
                    {value === "all" ? t("notifications.filterAll", "Todas") : t("notifications.filterUnread", "Não lidas")}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => { setOpen(false); router.push("/configuracoes#lembretes"); }}
                aria-label={t("notifications.reminderSettingsAria", "Abrir configurações de lembretes")}
                title={t("notifications.reminderSettings", "Configurações de lembretes")}
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
              >
                <Settings size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1" aria-live="polite">
              {error && (
                <div role="alert" className="mb-3 rounded-xl border border-rose-300/20 bg-rose-300/[.07] p-3 text-xs text-rose-100">
                  <p>{error}</p>
                  <button type="button" onClick={() => void loadNotifications()} className="mt-2 inline-flex items-center gap-1 font-semibold hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200">
                    <RotateCw size={12} aria-hidden="true" /> {t("notifications.retry", "Tentar novamente")}
                  </button>
                </div>
              )}
              {loading ? (
                <div className="space-y-2 py-1" aria-label={t("notifications.loading", "Carregando notificações")} aria-busy="true">
                  {[0, 1, 2].map((row) => <div key={row} className="h-[76px] animate-pulse rounded-xl border border-white/[.06] bg-white/[.03]" />)}
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="flex min-h-44 flex-col items-center justify-center px-6 text-center">
                  <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl border border-cyan-100/10 bg-cyan-100/[.05] text-cyan-100/80"><Bell size={20} aria-hidden="true" /></span>
                  <p className="text-sm font-semibold text-slate-200">{t("notifications.emptyTitle", "Tudo em dia")}</p>
                  <p className="mt-1 max-w-[230px] text-xs leading-5 text-slate-400">{t("notifications.emptyBody", "Quando houver novidades importantes, elas aparecerão aqui.")}</p>
                </div>
              ) : (
                <>
                  {todayItems.length > 0 && (
                    <section aria-label={t("notifications.today", "Hoje")}>
                      <h3 className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400">{t("notifications.today", "Hoje")}</h3>
                      {todayItems.map((item, index) => (
                        <NotificationItem key={item.id} notification={item} index={index} reduced={Boolean(reduced)} onOpen={(value) => void openNotification(value)} onDismiss={(value) => void dismiss(value)} />
                      ))}
                    </section>
                  )}
                  {olderItems.length > 0 && (
                    <section aria-label={t("notifications.earlier", "Antes")}>
                      <h3 className="mb-2 mt-3 px-1 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400">{t("notifications.earlier", "Antes")}</h3>
                      {olderItems.map((item, index) => (
                        <NotificationItem key={item.id} notification={item} index={todayItems.length + index} reduced={Boolean(reduced)} onOpen={(value) => void openNotification(value)} onDismiss={(value) => void dismiss(value)} />
                      ))}
                    </section>
                  )}
                  {hasMore && (
                    <button
                      type="button"
                      onClick={() => void loadNotifications(false)}
                      disabled={loadingMore}
                      className="mb-1 flex w-full items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-100/[.06] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                    >
                      {loadingMore ? <RotateCw size={13} className="animate-spin" aria-hidden="true" /> : null}
                      {t("notifications.seeAll", "Ver todas")}
                    </button>
                  )}
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
