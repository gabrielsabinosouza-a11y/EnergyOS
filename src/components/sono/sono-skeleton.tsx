"use client";

import { motion, useReducedMotion } from "framer-motion";

function Shimmer({ className = "" }: { className?: string }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.div
      aria-hidden
      className={`rounded-lg bg-[var(--bg-surface-hover)] ${className}`}
      animate={reduced ? undefined : { opacity: [0.45, 0.85, 0.45] }}
      transition={reduced ? undefined : { duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
    />
  );
}

/** Skeleton que espelha cada card. */
export function SonoSkeletons() {
  return (
    <div className="space-y-4 sm:space-y-5" aria-busy="true" aria-label="Carregando">
      {/* Card 1 */}
      <div className="glass-card rounded-2xl border border-[var(--border-subtle)] p-4 sm:p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Shimmer className="h-9 w-9" />
            <div className="space-y-2"><Shimmer className="h-5 w-40" /><Shimmer className="h-3 w-56" /></div>
          </div>
          <Shimmer className="h-8 w-28" />
        </div>
        <Shimmer className="h-[268px] w-full" />
        <div className="mt-3 flex gap-3"><Shimmer className="h-3 w-24" /><Shimmer className="h-3 w-32" /><Shimmer className="h-3 w-16" /></div>
      </div>
      {/* Card 2 */}
      <div className="glass-card rounded-2xl border border-[var(--border-subtle)] p-4 sm:p-5">
        <div className="mb-4 flex items-start gap-3"><Shimmer className="h-9 w-9" /><div className="space-y-2"><Shimmer className="h-5 w-32" /><Shimmer className="h-3 w-64" /></div></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Shimmer key={i} className="h-[210px] w-full" />)}
        </div>
      </div>
      {/* Card 3 */}
      <div className="glass-card rounded-2xl border border-[var(--border-subtle)] p-4 sm:p-5">
        <div className="mb-4 flex items-start gap-3"><Shimmer className="h-9 w-9" /><div className="space-y-2"><Shimmer className="h-5 w-44" /><Shimmer className="h-3 w-56" /></div></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <Shimmer key={i} className="h-[120px] w-full" />)}
        </div>
      </div>
    </div>
  );
}
