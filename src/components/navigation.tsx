"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { navigationItems } from "@/shared/navigation-config";
import type { NavigationItem } from "@/shared/navigation-config";
import { SeasonalLogoAccessory } from "@/components/seasonal/seasonal-decorations";
import { useStoreSeen } from "@/lib/store-seen";
import { SidebarProfile } from "@/components/sidebar-profile";
import { PremiumSidebarCard } from "@/components/premium-sidebar-card";
import { ShieldCheck } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { getMyRole, type AdminRole } from "@/lib/api-client";

/** Papel admin/owner buscado uma vez por sessão — a exibição do link é
 * cosmética; toda rota /admin revalida a permissão no servidor. */
let adminRolePromise: Promise<AdminRole> | null = null;
function fetchAdminRole(): Promise<AdminRole> {
  adminRolePromise ??= getMyRole().catch(() => "user" as AdminRole);
  return adminRolePromise;
}

function useIsAdmin() {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchAdminRole().then((role) => {
      if (!cancelled) setIsAdmin(role !== "user");
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return isAdmin;
}

function iconPath(icon: NavigationItem["icon"]) {
  if (icon === "social") return "/icons/social.png";
  return `/sidebar_menu/${icon === "league" ? "leaderboard" : icon}.png`;
}

function isActivePath(pathname: string, href: string) {
  // "/dashboard" é a raiz de subrotas (ex.: /dashboard/consistencia): só fica
  // ativo no path exato, senão a página filha acenderia o tab de "Início".
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Unread counts kept apart: `dmUnread` drives the Amigos badge and
 *  `groupUnread` drives the Grupos badge. One poller shared by the desktop
 *  sidebar and the mobile tab bar so we never double-poll `/api/social/unread`. */
function useUnreadCounts() {
  const [counts, setCounts] = useState({ dmUnread: 0, groupUnread: 0, seasonNew: false });
  useEffect(() => {
    let active = true;
    async function fetchUnread() {
      try {
        const { auth } = await import("@/lib/firebase");
        const token = await auth?.currentUser?.getIdToken();
        if (!token || !active) return;
        const headers = { Authorization: `Bearer ${token}` };
        const [res, seasonRes] = await Promise.all([
          fetch("/api/social/unread", { headers }),
          fetch("/api/seasons/status", { headers }),
        ]);
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setCounts((c) => ({
            ...c,
            dmUnread: Number(data.dmUnread ?? 0),
            groupUnread: Number(data.groupUnread ?? 0),
          }));
        }
        if (seasonRes.ok) {
          const data = await seasonRes.json();
          setCounts((c) => ({ ...c, seasonNew: data.active === true && Number(data.unowned ?? 0) > 0 }));
        }
      } catch { /* silent */ }
    }
    fetchUnread();
    const interval = setInterval(fetchUnread, 30_000);
    return () => { active = false; clearInterval(interval); };
  }, []);
  return counts;
}

/** Badge count for a nav item given its badge kind and the unread counts. */
function badgeCountFor(kind: "social" | "season" | null | undefined, counts: { dmUnread: number; groupUnread: number; seasonNew: boolean }): number {
  if (kind === "social") return counts.dmUnread + counts.groupUnread;
  if (kind === "season") return counts.seasonNew ? 1 : 0;
  return 0;
}

export function Sidebar({ pathname }: { pathname: string }) {
  const reduced = useReducedMotion();
  const unreadCounts = useUnreadCounts();
  const storeSeen = useStoreSeen();
  const isAdmin = useIsAdmin();
  const { t } = useLanguage();

  return (
    <aside className="prime-sidebar hidden w-[252px] shrink-0 flex-col border-r border-[var(--border-subtle)] px-6 py-8 lg:fixed lg:inset-y-0 lg:flex lg:h-full">
      <Link href="/" className="mb-16 flex items-center gap-3 px-2">
        <span className="relative inline-flex">
          <Image
            src="/premium_icons/logo.png"
            alt=""
            width={28}
            height={28}
            className="h-7 w-7 shrink-0 object-contain"
          />
          <SeasonalLogoAccessory />
        </span>
        <span className="font-display text-xl font-semibold tracking-[-0.04em]">
          energy<span className="text-[#71d4ff]">OS</span>
        </span>
      </Link>

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {navigationItems.map(({ route, label, icon, badge, id }) => {
          const isActive = pathname === route;
          const unreadCount = badgeCountFor(badge, unreadCounts);
          const navLabel = t(`navigation.${id}`, label);
          // The seasonal dot is a one-time "new items" notice: once the user
          // has opened /loja it stays dismissed forever (null = still loading
          // → hidden, so it never flashes for users who already dismissed it).
          const showBadge = unreadCount > 0 && (badge !== "season" || storeSeen === false);
          return (
            <Link
              key={route}
              href={route}
              className={`nav-item group relative ${isActive ? "active" : ""}`}
            >
              {isActive && (
                <motion.span
                  layoutId={reduced ? undefined : "nav-pill"}
                  className="absolute inset-0 rounded-lg bg-[var(--accent-bg)]"
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  aria-hidden
                />
              )}
              {isActive && (
                <motion.span
                  layoutId={reduced ? undefined : "nav-bar"}
                  className="absolute left-0 top-[6px] bottom-[6px] w-[3px] rounded-r-[3px] bg-[var(--accent)]"
                  style={{ boxShadow: "0 0 10px var(--accent-glow)" }}
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  aria-hidden
                />
              )}
              <span className="relative z-10 flex items-center gap-[13px]">
                <Image
                  src={icon === "sono" ? "/sidebar_menu/sleep_page.png" : iconPath(icon)}
                  alt=""
                  width={30}
                  height={30}
                  className="shrink-0 object-contain transition-transform duration-200 group-hover:scale-110"
                />
                <span>{navLabel}</span>
                {showBadge && badge === "season" ? (
                  <span className="ml-auto h-2 w-2 rounded-full bg-[var(--orange)]" aria-label="Novidades sazonais na loja" />
                ) : showBadge ? (
                  <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--orange)] px-1 text-[10px] font-bold text-black">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                ) : null}
              </span>
            </Link>
          );
        })}

        {isAdmin && (
          <Link
            href="/admin"
            className={`nav-item group relative ${pathname === "/admin" || pathname.startsWith("/admin/") ? "active" : ""}`}
            aria-label={t("navigation.admin", "Painel Admin")}
          >
            {pathname === "/admin" && !reduced && (
              <motion.span
                layoutId="nav-pill"
                className="absolute inset-0 rounded-lg bg-[var(--accent-bg)]"
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                aria-hidden
              />
            )}
            {pathname === "/admin" && (
              <motion.span
                layoutId={reduced ? undefined : "nav-bar"}
                className="absolute left-0 top-[6px] bottom-[6px] w-[3px] rounded-r-[3px] bg-[var(--accent)]"
                style={{ boxShadow: "0 0 10px var(--accent-glow)" }}
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                aria-hidden
              />
            )}
            <span className="relative z-10 flex items-center gap-[13px]">
              <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center text-[#9d7bff] transition-transform duration-200 group-hover:scale-110">
                <ShieldCheck size={26} aria-hidden />
              </span>
              <span>{t("navigation.admin", "Painel Admin")}</span>
            </span>
          </Link>
        )}
      </nav>

      {/* Entry point Premium */}
      <PremiumSidebarCard />

      {/* Part 2 — perfil no rodapé da sidebar */}
      <SidebarProfile />
    </aside>
  );
}

/* Compact sticky brand bar and horizontally scrollable mobile navigation. */
export function MobileNav({ pathname }: { pathname: string }) {
  const unreadCounts = useUnreadCounts();
  const storeSeen = useStoreSeen();
  const reduced = useReducedMotion();
  const { t } = useLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialScroll = useRef(true);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const suppressTimer = useRef<number | null>(null);
  const activeItem = navigationItems.find(({ route, mobileRoute }) => (
    isActivePath(pathname, route) || isActivePath(pathname, mobileRoute)
  ));
  const [edges, setEdges] = useState({ left: false, right: true });

  const updateEdges = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const nextEdges = {
      left: element.scrollLeft > 2,
      right: element.scrollLeft + element.clientWidth < element.scrollWidth - 2,
    };
    setEdges((current) => (
      current.left === nextEdges.left && current.right === nextEdges.right
        ? current
        : nextEdges
    ));
  }, []);

  useEffect(() => {
    if (!activeItem) return;
    const element = scrollRef.current?.querySelector<HTMLElement>(
      `[data-mobile-nav-item="${activeItem.id}"]`,
    );
    if (!element) return;
    element.scrollIntoView({
      behavior: initialScroll.current || reduced ? "instant" : "smooth",
      block: "nearest",
      inline: "center",
    });
    initialScroll.current = false;
    requestAnimationFrame(updateEdges);
  }, [activeItem, reduced, updateEdges]);

  useEffect(() => {
    const handleResize = () => updateEdges();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [updateEdges]);

  useEffect(() => () => {
    if (suppressTimer.current !== null) window.clearTimeout(suppressTimer.current);
  }, []);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    pointerStart.current = { x: event.clientX, y: event.clientY };
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (!start) return;
    const deltaX = Math.abs(event.clientX - start.x);
    const deltaY = Math.abs(event.clientY - start.y);
    if (deltaX > 10 && deltaX > deltaY) {
      suppressClick.current = true;
      if (suppressTimer.current !== null) window.clearTimeout(suppressTimer.current);
      suppressTimer.current = window.setTimeout(() => {
        suppressClick.current = false;
        suppressTimer.current = null;
      }, 0);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLAnchorElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const links = Array.from(
      scrollRef.current?.querySelectorAll<HTMLAnchorElement>("[data-mobile-nav-item]") ?? [],
    );
    const currentIndex = links.indexOf(event.currentTarget);
    const target = links[currentIndex + (event.key === "ArrowRight" ? 1 : -1)];
    if (!target) return;
    event.preventDefault();
    target.focus();
    target.scrollIntoView({ behavior: reduced ? "instant" : "smooth", inline: "center", block: "nearest" });
  }

  return (
    <>
      {/* Compact brand top bar */}
      <div className="mobile-topbar lg:hidden">
        <Link href="/" className="flex items-center gap-2.5" aria-label="energyOS — início">
          <span className="relative inline-flex">
            <Image
              src="/premium_icons/logo.png"
              alt=""
              width={24}
              height={24}
              className="h-6 w-6 shrink-0 object-contain"
            />
            <SeasonalLogoAccessory />
          </span>
          <span className="font-display text-lg font-semibold tracking-[-0.04em]">
            energy<span className="text-[#71d4ff]">OS</span>
          </span>
        </Link>
      </div>

      {/* Bottom tab bar */}
      <nav className="bottom-tabbar lg:hidden" aria-label="Navegação principal">
        <div className="bottom-tabbar-glass">
          <div
            className="bottom-tabbar-scroll"
            onPointerDownCapture={handlePointerDown}
            onPointerUpCapture={handlePointerUp}
            onPointerCancelCapture={() => { pointerStart.current = null; }}
            onClickCapture={(event) => {
              if (!suppressClick.current) return;
              event.preventDefault();
              event.stopPropagation();
              suppressClick.current = false;
              if (suppressTimer.current !== null) window.clearTimeout(suppressTimer.current);
              suppressTimer.current = null;
            }}
            onScroll={updateEdges}
            ref={scrollRef}
          >
            {navigationItems.map(({ id, route, shortLabel, icon, badge }) => {
              const active = activeItem?.id === id;
              const unreadCount = badgeCountFor(badge, unreadCounts);
              const showBadge = unreadCount > 0 && (badge !== "season" || storeSeen === false);
              const tabLabel = t(`navigationShort.${id}`, shortLabel);
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  aria-label={unreadCount > 0 ? `${tabLabel}, ${unreadCount} mensagens não lidas` : tabLabel}
                  className={`tab-item ${active ? "active" : ""}`}
                  data-mobile-nav-item={id}
                  href={route}
                  key={id}
                  onKeyDown={handleKeyDown}
                >
                  {active && (
                    <motion.span
                      aria-hidden="true"
                      className="tab-active-pill"
                      layoutId={reduced ? undefined : "mobile-nav-active-pill"}
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                  <span className="tab-icon">
                    <Image src={iconPath(icon)} alt="" width={25} height={25} className="shrink-0 object-contain" />
                    {showBadge && (
                      <span className="tab-dot" aria-label={`${unreadCount} mensagens não lidas`} />
                    )}
                  </span>
                  <span className="tab-label">{tabLabel}</span>
                </Link>
              );
            })}
          </div>
          {edges.left && <span aria-hidden="true" className="bottom-tabbar-fade bottom-tabbar-fade-left" />}
          {edges.right && <span aria-hidden="true" className="bottom-tabbar-fade bottom-tabbar-fade-right" />}
        </div>
      </nav>
    </>
  );
}

export function Header({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <header className="mb-10">
      <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-[#71d4ff]">{eyebrow}</p>
      <h1 className="font-display text-3xl tracking-[-0.04em] sm:text-4xl">
        {title}<span className="text-[#ffb86b]">.</span>
      </h1>
    </header>
  );
}
