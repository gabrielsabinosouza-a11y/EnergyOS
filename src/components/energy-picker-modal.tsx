"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Lock, X } from "lucide-react";
import {
  AURA_DEFS,
  AURA_RARITY_COLORS,
  AURA_RARITY_LABELS,
  ENERGY_CONFIGS,
  ENERGY_TYPES,
  PREMIUM_AURA_TYPES,
  type AuraRarity,
  type EnergyType,
} from "@/lib/energy-assets";
import { AuraStageImage } from "@/components/aura-stage-image";
import { isOwned } from "@/lib/item-ownership";
import { useSeason } from "@/components/seasonal/season-provider";
import {
  KEEP_OWNED_SEASONAL_VISIBLE,
  SEASONS,
  getSeasonEndDate,
  getSeasonalAura,
} from "@/config/seasons";

interface EnergyPickerModalProps {
  current: string;
  ownedAuras: readonly string[];
  onSelect: (type: EnergyType) => void;
  onClose: () => void;
}

// Ordem de exibição: das auras comuns às Premium, com cabeçalho por categoria.
const RARITY_ORDER: AuraRarity[] = ["common", "uncommon", "rare", "epic", "legendary", "premium"];

const FOCUSABLE =
  'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function EnergyPickerModal({
  current,
  ownedAuras,
  onSelect,
  onClose,
}: EnergyPickerModalProps) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const { calendarSeason } = useSeason();
  const activeSeason = calendarSeason;
  const seasonEndsAt = calendarSeason ? getSeasonEndDate(calendarSeason) : null;
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = "energy-picker-title";
  const auraIsOwned = (itemId: string) => isOwned(itemId, ownedAuras);

  // Focus management: move into the dialog on open, restore to the trigger on
  // close, keep Tab cycling inside the dialog.
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusables.length === 0) return;
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [onClose]);

  function handleAuraClick(type: EnergyType) {
    if (auraIsOwned(type)) {
      onSelect(type);
      onClose();
      return;
    }
    // Aura bloqueada → leva direto à seção de Auras da Loja.
    onClose();
    router.push((PREMIUM_AURA_TYPES as readonly string[]).includes(type)
      ? "/premium"
      : "/loja?section=auras");
  }

  function handleStoreLink() {
    onClose();
    router.push("/loja?section=auras");
  }

  // Seasonal auras are only visible while their season is active or when the
  // user owns them (KEEP_OWNED_SEASONAL_VISIBLE). Out-of-season unowned auras
  // are hidden completely — never shown as locked.
  const isAuraVisible = (type: EnergyType) => {
    const sid = getSeasonalAura(type)?.seasonId;
    if (!sid) return true;
    if (activeSeason?.id === sid) return true;
    return KEEP_OWNED_SEASONAL_VISIBLE && auraIsOwned(type);
  };

  const groups = RARITY_ORDER.map((rarity) => ({
    rarity,
    types: ENERGY_TYPES.filter(
      (t) => AURA_DEFS[t].rarity === rarity && isAuraVisible(t),
    ),
  })).filter((group) => group.types.length > 0);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center sm:items-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />

      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        initial={reduced ? false : { opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 360, damping: 30 }}
        className="relative flex max-h-[85vh] w-full flex-col overflow-hidden rounded-t-[14px] border border-white/10 bg-[#0d1b2d] sm:w-[min(560px,92vw)] sm:rounded-[14px]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 id={titleId} className="text-xs uppercase tracking-widest text-[var(--text-faint)]">
            Escolher energia
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:text-[var(--text)]"
          >
            <X size={15} />
          </button>
        </div>

        {/* Body (scrollável) */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4">
          {groups.map(({ rarity, types }) => {
            const rarityColor = AURA_RARITY_COLORS[rarity];
            return (
              <section key={rarity}>
                {/* Header da seção: chip + linha flexível */}
                <div className="mb-3 flex items-center gap-2">
                  <span
                    className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest"
                    style={{ background: rarityColor.bg, color: rarityColor.border, border: `1px solid ${rarityColor.border}33` }}
                  >
                    {AURA_RARITY_LABELS[rarity]}
                  </span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>

                <div
                  className="grid gap-3"
                  style={{ gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))" }}
                >
                  {types.map((type, cardIndex) => {
                    const cfg = ENERGY_CONFIGS[type];
                    const isAuraOwned = auraIsOwned(type);
                    const isSelected = type === current;
                    const seasonal = getSeasonalAura(type);
                    const seasonName = seasonal
                      ? SEASONS.find((s) => s.id === seasonal.seasonId)?.name
                      : null;
                    const seasonActive = !!seasonal && activeSeason?.id === seasonal.seasonId;
                    const daysLeft = !isAuraOwned && seasonActive && seasonEndsAt
                      ? Math.max(1, Math.ceil((seasonEndsAt.getTime() - Date.now()) / 86_400_000))
                      : null;
                    return (
                      <motion.button
                        key={type}
                        type="button"
                        onClick={() => handleAuraClick(type)}
                        initial={reduced ? false : { opacity: 0, y: 10, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ type: "spring", stiffness: 380, damping: 26, delay: reduced ? 0 : cardIndex * 0.045 }}
                        title={
                          isAuraOwned
                            ? cfg.label
                            : `${cfg.label} · ${AURA_RARITY_LABELS[AURA_DEFS[type].rarity]} — ir à loja`
                        }
                        aria-label={isAuraOwned ? `Selecionar ${cfg.label}` : `${cfg.label} bloqueada, ir à loja`}
                        className="relative flex h-[118px] flex-col items-center justify-start gap-1.5 rounded-xl border p-2"
                        style={{
                          background: isSelected ? "rgba(113,212,255,0.10)" : "rgba(255,255,255,0.02)",
                          border: isSelected
                            ? "1px solid #71d4ff"
                            : `1px solid ${rarityColor.border}22`,
                          boxShadow: isSelected ? "0 0 12px rgba(113,212,255,0.35)" : undefined,
                          cursor: "pointer",
                        }}
                      >
                        {/* Badge da aura selecionada */}
                        {isSelected && (
                          <span
                            className="absolute right-1 top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full"
                            style={{ background: "#71d4ff" }}
                          >
                            <Check size={10} strokeWidth={3.5} className="text-white" />
                          </span>
                        )}

                        <AuraStageImage
                          auraId={type}
                          stage="full"
                          cfg={cfg}
                          label={cfg.label}
                          size={48}
                          style={{
                            opacity: isAuraOwned ? 1 : 0.5,
                            filter: isAuraOwned ? undefined : "grayscale(0.9) brightness(0.7)",
                          }}
                        />

                        <span
                          className="text-[9px] leading-none"
                          style={{ color: isAuraOwned ? "var(--text-secondary)" : "var(--text-faint)" }}
                        >
                          {cfg.label}
                        </span>

                        <span
                          className="rounded-full px-1.5 py-0.5 text-[8px] font-semibold"
                          style={{ background: rarityColor.bg, color: rarityColor.border, border: `1px solid ${rarityColor.border}33` }}
                        >
                          {AURA_RARITY_LABELS[AURA_DEFS[type].rarity]}
                        </span>

                        {/* Tag da temporada + contagem regressiva */}
                        {seasonName && !isAuraOwned && (
                          <span className="text-[8px] leading-none text-[var(--text-faint)]">
                            {seasonName}
                            {daysLeft !== null ? ` · ${daysLeft}d` : ""}
                          </span>
                        )}

                        {/* Badge de cadeado para auras bloqueadas */}
                        {!isAuraOwned && (
                          <span
                            className="absolute left-1 top-1 flex h-4 w-4 items-center justify-center rounded-full"
                            style={{ background: "rgba(7,17,31,0.75)" }}
                          >
                            <Lock size={9} className="text-[var(--text-muted)]" />
                          </span>
                        )}
                      </motion.button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 px-5 py-3">
          <p className="text-[10px] text-[var(--text-faint)]">
            Auras bloqueadas podem ser desbloqueadas na Loja ou no Premium
          </p>
          <button
            type="button"
            onClick={handleStoreLink}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/10 px-3 py-2 text-[10px] font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/20"
          >
            <Image src="/pop-ups/store_pop-up.png" alt="" width={20} height={20} unoptimized />
            Ir para a Loja
          </button>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
