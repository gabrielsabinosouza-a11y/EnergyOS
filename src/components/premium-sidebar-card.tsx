"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { api } from "@/lib/api-client";
import { PremiumIcon } from "@/components/premium-icon";

/**
 * Card de entrada para /premium no rodapé da sidebar (desktop).
 * Free: CTA em gradiente com glow. Premium: link discreto de gerenciamento.
 */
export function PremiumSidebarCard() {
  const [isPremium, setIsPremium] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    api.getPremiumStatus()
      .then((s) => active && setIsPremium(s.entitlements.isPremium))
      .catch(() => {});
    return () => { active = false; };
  }, []);

  if (isPremium === null) return null;

  if (isPremium) {
    return (
      <Link
        href="/premium"
        className="mt-3 flex items-center gap-2.5 rounded-xl border border-violet-400/25 bg-violet-500/[.07] px-3 py-2.5 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/[.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
      >
        <PremiumIcon size={18} alt="" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">EnergyOS Premium</span>
        <ChevronRight size={13} className="shrink-0 opacity-60" />
      </Link>
    );
  }

  return (
    <Link
      href="/premium"
      className="group mt-3 flex items-center gap-2.5 rounded-xl border border-violet-400/30 px-3 py-2.5 text-xs font-bold text-white transition hover:border-violet-300/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
      style={{
        background: "linear-gradient(120deg, rgba(124,58,237,.28), rgba(34,211,238,.16))",
        boxShadow: "0 0 18px rgba(139,92,246,.25)",
      }}
    >
      <PremiumIcon size={18} alt="" className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">EnergyOS Premium</span>
        <span className="block text-[10px] font-medium text-violet-200/80">Desbloqueie vantagens</span>
      </span>
      <ChevronRight size={13} className="shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
