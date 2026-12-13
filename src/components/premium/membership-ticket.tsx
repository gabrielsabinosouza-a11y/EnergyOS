"use client";

import Link from "next/link";
import {
  CalendarSync,
  ExternalLink,
  Eye,
  EyeOff,
  FlaskConical,
  Lock,
  Palmtree,
  Sparkles,
} from "lucide-react";
import { PremiumIcon } from "@/components/premium-icon";
import { PremiumBadge } from "@/components/premium-badge";
import { useLanguage } from "@/lib/language-context";
import { useMessages } from "@/lib/use-messages";
import { PREMIUM_PRICES, type PremiumPlan } from "@/config/premium";
import type { PremiumStatus } from "@/lib/premium";
import styles from "./membership-ticket.module.css";

interface TicketCopy {
  member: string;
  plan: string;
  status: string;
  validUntil: string;
  lifetime: string;
  planAnnual: string;
  planMonthly: string;
  planFree: string;
  statusActive: string;
  statusLate: string;
  statusCanceled: string;
  statusEnded: string;
  statusLocked: string;
  themes: string;
  vacation: string;
  calendar: string;
  potions: string;
  sealPreview: string;
  badgeVisible: string;
  badgeHidden: string;
  manageKiwify: string;
  manageNote: string;
  lockedDesc: string;
  subscribe: string;
  perYear: string;
  perMonth: string;
}

const SHORTCUTS = [
  { href: "/configuracoes", icon: Sparkles, key: "themes" },
  { href: "/configuracoes", icon: Palmtree, key: "vacation" },
  { href: "/configuracoes", icon: CalendarSync, key: "calendar" },
  { href: "/loja", icon: FlaskConical, key: "potions" },
] as const;

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Premium permanente é concedido com access_until em 31/12/9999 (provider comp). */
export function isPermanentPremium(status: PremiumStatus | null): boolean {
  const sub = status?.subscription;
  if (!sub) return false;
  try {
    return new Date(sub.accessUntil).getUTCFullYear() >= 9999;
  } catch {
    return false;
  }
}

/** Número de série decorativo, estável por conta (derivado do uid). */
function serialFrom(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `#${String(h % 1000000).padStart(6, "0")}`;
}

function subscriptionLabel(copy: TicketCopy, status: string): string {
  switch (status) {
    case "active": return copy.statusActive;
    case "late": return copy.statusLate;
    case "canceled": return copy.statusCanceled;
    case "ended": return copy.statusEnded;
    default: return status;
  }
}

function subscriptionValueClass(status: string): string {
  switch (status) {
    case "active": return `${styles.metaValue} ${styles.metaValueOk}`;
    case "late": return `${styles.metaValue} ${styles.metaValueWarn}`;
    case "canceled": return `${styles.metaValue} ${styles.metaValueInfo}`;
    default: return styles.metaValue;
  }
}

export function MembershipTicket({
  userName,
  serialSeed,
  status,
  customerAreaUrl,
  onCheckout,
}: {
  userName: string;
  /** uid da conta — semente do número de série decorativo. */
  serialSeed: string;
  status: PremiumStatus | null;
  customerAreaUrl: string | null;
  /** Checkout existente da página (rota /premium/checkout). */
  onCheckout: (plan: PremiumPlan) => void;
}) {
  const { language } = useLanguage();
  const t = useMessages<TicketCopy>("premiumTicket");

  const sub = status?.subscription ?? null;
  const isPremium = status?.entitlements.isPremium === true;
  const showPremiumBadge = status?.entitlements.showPremiumBadge !== false;
  const permanent = isPermanentPremium(status);

  const planLabel = permanent
    ? t.lifetime
    : sub
      ? sub.plan === "annual" ? t.planAnnual : t.planMonthly
      : t.planFree;

  return (
    <div className={styles.root}>
      <article
        className={`${styles.ticket} ${isPremium ? "" : styles.locked}`}
        aria-label={`EnergyOS Premium — ${userName}`}
      >
        <div className={styles.main}>
          <header className={styles.header}>
            <span className={styles.eyebrow}>ENERGYOS PREMIUM</span>
            <span className={styles.serial} aria-hidden="true">{serialFrom(serialSeed)}</span>
          </header>

          <div className={styles.identity}>
            <PremiumIcon size={36} alt="" className={styles.identityIcon} />
            <div className={styles.identityText}>
              <p className={styles.userName}>{userName}</p>
              <p className={styles.memberLabel}>{t.member}</p>
            </div>
          </div>

          {!isPremium && <p className={styles.lockedDesc}>{t.lockedDesc}</p>}

          <dl className={styles.meta}>
            <div className={styles.metaBlock}>
              <dt className={styles.metaLabel}>{t.plan}</dt>
              <dd className={styles.metaValue}>{planLabel}</dd>
            </div>
            <div className={styles.metaBlock}>
              <dt className={styles.metaLabel}>{t.status}</dt>
              <dd className={isPremium && sub ? subscriptionValueClass(sub.status) : styles.metaValue}>
                {isPremium && sub ? subscriptionLabel(t, sub.status) : t.statusLocked}
              </dd>
            </div>
            {isPremium && sub && (
              <div className={styles.metaBlock}>
                <dt className={styles.metaLabel}>{t.validUntil}</dt>
                <dd className={styles.metaValue}>
                  {permanent ? t.lifetime : formatDate(sub.accessUntil, language)}
                </dd>
              </div>
            )}
          </dl>

          {isPremium ? (
            <ul className={styles.shortcuts}>
              {SHORTCUTS.map(({ href, icon: Icon, key }) => (
                <li key={key}>
                  <Link href={href} className={styles.shortcut}>
                    <Icon size={15} className={styles.shortcutIcon} aria-hidden="true" />
                    <span className={styles.shortcutLabel}>{t[key]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.lockedArea}>
              <ul className={styles.shortcuts}>
                {SHORTCUTS.map(({ icon: Icon, key }) => (
                  <li key={key}>
                    <span
                      className={`${styles.shortcut} ${styles.shortcutLocked}`}
                      aria-disabled="true"
                      title={t.statusLocked}
                    >
                      <Icon size={15} className={styles.shortcutIcon} aria-hidden="true" />
                      <span className={styles.shortcutLabel}>{t[key]}</span>
                      <Lock size={11} className={styles.shortcutLock} aria-hidden="true" />
                    </span>
                  </li>
                ))}
              </ul>
              <button type="button" className={styles.cta} onClick={() => onCheckout("annual")}>
                <PremiumIcon size={17} alt="" />
                {t.subscribe}
                <ExternalLink size={14} aria-hidden="true" />
              </button>
              <p className={styles.priceLine}>
                {formatBRL(PREMIUM_PRICES.annualBRL)}{t.perYear}
                {" · "}
                {formatBRL(PREMIUM_PRICES.monthlyBRL)}{t.perMonth}
              </p>
            </div>
          )}
        </div>

        <div className={styles.perforation} aria-hidden="true" />

        <div className={styles.stubWrap}>
          <div className={styles.stub} aria-hidden="true">
            <span className={styles.seal}>
              <PremiumIcon size={30} alt="" />
            </span>
            <span className={styles.barcode} />
            <span className={styles.stubText}>Premium</span>
          </div>
        </div>
      </article>

      {isPremium && (
        <div className={styles.below}>
          <div className={styles.badgePreview}>
            <span>{t.sealPreview}</span>
            <span className={styles.badgePreviewName}>
              {userName} <PremiumBadge />
            </span>
            {showPremiumBadge ? (
              <span className={`${styles.badgeState} ${styles.badgeStateVisible}`}>
                <Eye size={12} aria-hidden="true" /> {t.badgeVisible}
              </span>
            ) : (
              <span className={styles.badgeState}>
                <EyeOff size={12} aria-hidden="true" /> {t.badgeHidden}
              </span>
            )}
          </div>
          {/* Gestão/cancelamento ficam ocultos para Premium permanente (Vitalício). */}
          {!permanent &&
            (customerAreaUrl ? (
              <a href={customerAreaUrl} target="_blank" rel="noreferrer" className={styles.manageLink}>
                {t.manageKiwify} <ExternalLink size={13} aria-hidden="true" />
              </a>
            ) : (
              <p className={styles.manageNote}>{t.manageNote}</p>
            ))}
        </div>
      )}
    </div>
  );
}
