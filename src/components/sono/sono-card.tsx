"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { spring } from "@/lib/motion";

/**
 * Card base da página Sono: vidro escuro, cantos arredondados, borda fina,
 * linha de título com ícone pequeno. Entra com fade + slide + stagger.
 */
export function SonoCard({
  title,
  subtitle,
  icon,
  iconAlt = "",
  iconNode,
  right,
  children,
  index = 0,
  className = "",
  footer,
}: {
  title: string;
  subtitle?: string;
  /** Ícone 3D (PNG) no canto do título. */
  icon?: string;
  iconAlt?: string;
  iconNode?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  index?: number;
  className?: string;
  footer?: ReactNode;
}) {
  const reduced = useReducedMotion() ?? false;

  return (
    <motion.section
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], delay: reduced ? 0 : index * 0.08 }}
      whileHover={reduced ? undefined : { y: -2 }}
      className={`glass-card group relative rounded-2xl border border-[var(--border-subtle)] bg-[var(--glass-bg)] p-4 shadow-[var(--glass-shadow)] backdrop-blur-xl sm:p-5 ${className}`}
    >
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)]"
          >
            {iconNode ?? (icon ? <Image src={icon} alt={iconAlt} width={24} height={24} className="object-contain" /> : null)}
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text)] sm:text-xl">
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-xs leading-5 text-[var(--text-muted)] sm:text-sm">{subtitle}</p> : null}
          </div>
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </header>
      {children}
      {footer ? <div className="mt-4">{footer}</div> : null}
    </motion.section>
  );
}

/** Chip/label mono pequeno usado no canto superior direito. */
export function MonoLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span className={`rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)] ${className}`}>
      {children}
    </span>
  );
}

export { spring };
