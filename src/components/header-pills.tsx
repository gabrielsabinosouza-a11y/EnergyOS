"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, Check, ChevronDown, FlaskConical, Loader2, Lock, Plus, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { CoinIcon } from "@/components/coin-icon";
import { PremiumIcon } from "@/components/premium-icon";
import { XpIcon, xpLevelImage } from "@/components/xp-icon";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { api } from "@/lib/api-client";
import { SPRING } from "@/lib/design-tokens";
import { useRouter } from "next/navigation";
import { levelFromXP } from "@/lib/xp-levels";
import { NotificationCenter } from "./notification-center";
import { PremiumMenu } from "./premium-menu";
import {
  XP_BOOST_DURATION_MS,
  XP_BOOST_ITEM,
} from "@/lib/xp-boost";
import {
  COIN_BOOST_COST,
  COIN_BOOST_DURATION_MS,
  COIN_BOOST_ITEM,
  COIN_BOOST_SLOTS_FREE,
} from "@/lib/coin-boost";
import { XP_BOOST_SLOTS_FREE, XP_BOOST_SLOTS_PREMIUM } from "@/config/premium";
import { formatRemaining } from "@/components/xp-boost/xp-boost-indicator";
import { publishXpBoostInventory } from "@/lib/xp-boost-events";
import { useLanguage } from "@/lib/language-context";
import { addVacationDays, type VacationStatus } from "@/lib/vacation";
import { runVacationActivationAfterConfirmation } from "@/lib/vacation-confirmation";
import { VacationStartConfirmation } from "@/components/vacation/vacation-start-confirmation";

import { XP_BALANCE_EVENT } from "@/lib/profile-events";
import { useProfile } from "@/lib/profile-context";

export { XP_BALANCE_EVENT };
export const COIN_BALANCE_EVENT = "energyos:coin-balance";
const HEADER_POPOVER_OPEN_EVENT = "energyos:header-popover-open";
type XpBoostConfirmation = "buy" | "activate";

async function getVacationStatusWithTimeout(): Promise<VacationStatus> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      api.getVacationStatus(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Vacation status request timed out.")), 12_000);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function publishCoinBalance(balance: number): void {
  window.dispatchEvent(new CustomEvent(COIN_BALANCE_EVENT, { detail: { balance } }));
}

export function publishXpBalance(xp: number): void {
  window.dispatchEvent(new CustomEvent(XP_BALANCE_EVENT, { detail: { xp } }));
}

interface HeaderPillsProps {
  coins: number | null;
  xp: number | null;
  onCoinsChange?: (coins: number) => void;
  onXpChange?: (xp: number) => void;
  onBoostChange?: (expiresAt: string | null) => void;
  boostExpiresAt?: string | null;
}

export function HeaderPills({
  coins,
  xp: xpProp = null,
  onCoinsChange,
  onXpChange,
  onBoostChange,
  boostExpiresAt: boostExpiresAtProp,
}: HeaderPillsProps) {
  const navigate = useRouter();
  const { t, language } = useLanguage();
  const reduced = useReducedMotion();
  const { totalXP, updateTotalXP } = useProfile();
  const xp = totalXP ?? xpProp;
  const [xpOpen, setXpOpen] = useState(false);
  const [vacation, setVacation] = useState<VacationStatus | null>(null);
  const [vacationLoading, setVacationLoading] = useState(true);
  const [vacationLoadError, setVacationLoadError] = useState(false);
  const [vacationDate, setVacationDate] = useState("");
  const [vacationConfirm, setVacationConfirm] = useState<"start" | "end" | null>(null);
  const [vacationAction, setVacationAction] = useState<"start" | "end" | null>(null);
  const [vacationError, setVacationError] = useState<string | null>(null);
  const vacationWelcomeBackAckRef = useRef(new Set<string>());
  const [isPremium, setIsPremium] = useState<boolean | null>(null);
  const [potionQuantity, setPotionQuantity] = useState(0);
  const [maxPotionSlots, setMaxPotionSlots] = useState(XP_BOOST_SLOTS_FREE);
  const [boostExpiresAt, setBoostExpiresAt] = useState<string | null>(boostExpiresAtProp ?? null);
  const [boostRemaining, setBoostRemaining] = useState(0);
  const [boostLoading, setBoostLoading] = useState(false);
  const [boostAction, setBoostAction] = useState<"buy" | "activate" | null>(null);
  const [boostConfirmation, setBoostConfirmation] = useState<XpBoostConfirmation | null>(null);
  const [boostError, setBoostError] = useState<string | null>(null);
  const [boostMessage, setBoostMessage] = useState<string | null>(null);
  const [coinPulse, setCoinPulse] = useState(0);
  const [xpPulse, setXpPulse] = useState(0);
  const coinPulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const xpPulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boostActionLockRef = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Coin potion panel (double coins event item)
  const [coinOpen, setCoinOpen] = useState(false);
  const [coinPotionQuantity, setCoinPotionQuantity] = useState(0);
  const [coinMaxSlots, setCoinMaxSlots] = useState(COIN_BOOST_SLOTS_FREE);
  const [coinBoostExpiresAt, setCoinBoostExpiresAt] = useState<string | null>(null);
  const [coinBoostRemaining, setCoinBoostRemaining] = useState(0);
  const [coinBoostMultiplier, setCoinBoostMultiplier] = useState(1);
  const [coinBoostLoading, setCoinBoostLoading] = useState(false);
  const [coinBoostActivating, setCoinBoostActivating] = useState(false);
  const [coinBoostError, setCoinBoostError] = useState<string | null>(null);
  const coinMenuRef = useRef<HTMLDivElement>(null);
  const coinBoostLockRef = useRef(false);

  const levelInfo = xp !== null ? levelFromXP(xp) : null;

  useEffect(() => {
    let active = true;
    getVacationStatusWithTimeout().then((status) => {
      if (!active) return;
      setVacation(status);
      setVacationDate((date) => date || addVacationDays(status.today, Math.max(0, Math.min(6, status.budget.remainingDays - 1))));
      setIsPremium(status.premium);
      setVacationLoadError(false);
    }).catch(() => {
      if (active) setVacationLoadError(true);
    }).finally(() => {
      if (active) setVacationLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function refreshVacation() {
    setVacationLoadError(false);
    setVacationError(null);
    if (!vacation) setVacationLoading(true);
    try {
      const status = await getVacationStatusWithTimeout();
      setVacation(status);
      setVacationDate((date) => date || addVacationDays(status.today, Math.max(0, Math.min(6, status.budget.remainingDays - 1))));
      setIsPremium(status.premium);
      return status;
    } catch {
      setVacationLoadError(true);
      throw new Error(t("vacationHeader.loadError", "Could not load vacation status. Try again."));
    } finally {
      setVacationLoading(false);
    }
  }

  async function submitVacationAction() {
    if (!vacation || !vacationConfirm || vacationAction) return;
    const action = vacationConfirm;
    setVacationAction(action);
    setVacationError(null);
    try {
      const status = action === "start"
        ? await api.activateVacation(vacationDate, crypto.randomUUID())
        : vacation.active
          ? await api.endVacation(vacation.active.id)
          : vacation;
      setVacation(status);
      setVacationLoadError(false);
      setVacationConfirm(null);
    } catch (error) {
      setVacationError(error instanceof Error ? error.message : t("vacationHeader.actionFailed", "Could not update vacation mode."));
    } finally {
      setVacationAction(null);
    }
  }

  function cancelVacationStartConfirmation() {
    if (vacationAction) return;
    void runVacationActivationAfterConfirmation(false, submitVacationAction).then(() => setVacationConfirm(null));
  }

  useEffect(() => {
    const welcomeBack = vacation?.welcomeBack ?? null;
    if (!welcomeBack || vacationWelcomeBackAckRef.current.has(welcomeBack.id)) return;
    vacationWelcomeBackAckRef.current.add(welcomeBack.id);
    api.acknowledgeVacationWelcomeBack(welcomeBack.id).catch(() => {
      vacationWelcomeBackAckRef.current.delete(welcomeBack.id);
      setVacationError(t("vacationHeader.actionFailed", "Could not update vacation mode."));
    });
  }, [t, vacation?.welcomeBack]);

  const vacationToday = vacation?.today ?? "";
  const vacationMaxDate = vacation?.budget.remainingDays
    ? addVacationDays(vacationToday, vacation.budget.remainingDays - 1)
    : vacationToday;

  // Chip de upgrade: só aparece para usuários free (premium não precisa).
  useEffect(() => {
    let active = true;
    api.getPremiumStatus()
      .then((s) => active && setIsPremium(s.entitlements.isPremium))
      .catch(() => active && setIsPremium(null));
    return () => { active = false; };
  }, []);

  // Listen for coin balance updates
  useEffect(() => {
    const onBalance = (e: Event) => {
      const next = (e as CustomEvent<{ balance?: number }>).detail?.balance;
      if (typeof next === "number" && onCoinsChange) {
        onCoinsChange(next);
        setCoinPulse((p) => p + 1);
        if (coinPulseTimer.current) clearTimeout(coinPulseTimer.current);
        coinPulseTimer.current = setTimeout(() => setCoinPulse(0), 700);
      }
    };
    window.addEventListener(COIN_BALANCE_EVENT, onBalance);
    return () => {
      window.removeEventListener(COIN_BALANCE_EVENT, onBalance);
      if (coinPulseTimer.current) clearTimeout(coinPulseTimer.current);
    };
  }, [onCoinsChange]);

  useEffect(() => {
    const closeMenus = () => {
      if (!boostConfirmation && !boostAction) {
        setXpOpen(false);
        setCoinOpen(false);
      }
    };
    window.addEventListener(HEADER_POPOVER_OPEN_EVENT, closeMenus);
    return () => window.removeEventListener(HEADER_POPOVER_OPEN_EVENT, closeMenus);
  }, [boostAction, boostConfirmation]);

  useEffect(() => {
    setBoostExpiresAt(boostExpiresAtProp ?? null);
  }, [boostExpiresAtProp]);

  // Listen for XP balance updates
  useEffect(() => {
    const onXpBalance = (e: Event) => {
      const next = (e as CustomEvent<{ xp?: number }>).detail?.xp;
      if (typeof next === "number") {
        updateTotalXP(next);
        onXpChange?.(next);
        setXpPulse((p) => p + 1);
        if (xpPulseTimer.current) clearTimeout(xpPulseTimer.current);
        xpPulseTimer.current = setTimeout(() => setXpPulse(0), 700);
      }
    };
    window.addEventListener(XP_BALANCE_EVENT, onXpBalance);
    return () => {
      window.removeEventListener(XP_BALANCE_EVENT, onXpBalance);
      if (xpPulseTimer.current) clearTimeout(xpPulseTimer.current);
    };
  }, [onXpChange, updateTotalXP]);

  // Close XP menu when clicking outside
  useEffect(() => {
    if (!xpOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (boostConfirmation || boostAction) return;
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setXpOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [boostAction, boostConfirmation, xpOpen]);

  useEffect(() => {
    if (!xpOpen || !boostExpiresAt) {
      setBoostRemaining(0);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(0, Math.floor((new Date(boostExpiresAt).getTime() - Date.now()) / 1000));
      setBoostRemaining(remaining);
      if (remaining === 0) {
        setBoostExpiresAt(null);
        onBoostChange?.(null);
        publishXpBoostInventory({ quantity: potionQuantity, boost: null });
      }
    };
    updateRemaining();
    const interval = setInterval(updateRemaining, 1000);
    return () => clearInterval(interval);
  }, [boostExpiresAt, onBoostChange, potionQuantity, xpOpen]);

  // Close coin menu when clicking outside
  useEffect(() => {
    if (!coinOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (coinMenuRef.current && !coinMenuRef.current.contains(event.target as Node)) {
        setCoinOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [coinOpen]);

  // Coin boost status: fetched once on mount (so the pill badge survives
  // reloads via server state) and refreshed every time the panel opens.
  const loadCoinBoost = useCallback(async () => {
    setCoinBoostLoading(true);
    try {
      const data = await api.getCoinBoost();
      setCoinPotionQuantity(data.quantity ?? 0);
      setCoinMaxSlots(data.maxHeld ?? COIN_BOOST_SLOTS_FREE);
      setCoinBoostMultiplier(data.multiplier ?? 1);
      const expiresAt = data.boost?.expiresAt ?? null;
      setCoinBoostExpiresAt(expiresAt);
      setCoinBoostRemaining(
        expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)) : 0,
      );
    } catch {
      // Panel degrades gracefully — the store page still works.
    } finally {
      setCoinBoostLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoinBoost();
  }, [loadCoinBoost]);

  // Live countdown while a coin boost is active.
  useEffect(() => {
    if (!coinBoostExpiresAt) {
      setCoinBoostRemaining(0);
      return;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.floor((new Date(coinBoostExpiresAt).getTime() - Date.now()) / 1000));
      setCoinBoostRemaining(remaining);
      if (remaining === 0) {
        setCoinBoostExpiresAt(null);
        // Refresh from the server so Premium falls back to its permanent
        // 2x instead of a hardcoded 1x.
        void loadCoinBoost();
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [coinBoostExpiresAt, loadCoinBoost]);

  async function toggleCoinMenu() {
    window.dispatchEvent(new Event(HEADER_POPOVER_OPEN_EVENT));
    const nextOpen = !coinOpen;
    setCoinOpen(nextOpen);
    setCoinBoostError(null);
    if (nextOpen) void loadCoinBoost();
  }

  async function handleActivateCoinBoost() {
    if (coinBoostLockRef.current) return;
    if (!coinPotionQuantity || coinBoostExpiresAt) {
      setCoinBoostError(
        coinBoostExpiresAt
          ? t("header.coinBoost.alreadyActive", "Poção já ativa")
          : t("header.coinBoost.noPotions", "Você não possui poções para ativar."),
      );
      return;
    }
    coinBoostLockRef.current = true;
    setCoinBoostActivating(true);
    setCoinBoostError(null);
    try {
      const result = await api.activateCoinBoost();
      setCoinPotionQuantity(result.quantity);
      setCoinBoostExpiresAt(result.boost.expiresAt);
      setCoinBoostRemaining(Math.max(0, Math.floor((new Date(result.boost.expiresAt).getTime() - Date.now()) / 1000)));
      // Effective multiplier: Premium base (2x) × potion (2x) = 4x. The
      // previous multiplier was the no-boost base loaded from the server,
      // so multiply — then refresh from the server to stay authoritative.
      setCoinBoostMultiplier((prev) => {
        const base = isPremium !== null ? (isPremium ? 2 : 1) : prev;
        return Math.min(4, base * result.boost.multiplier);
      });
      void loadCoinBoost();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setCoinBoostError(
        /n.o possui|no potion/i.test(message)
          ? t("header.coinBoost.noPotions", "Você não possui poções para ativar.")
          : /ativa|already active/i.test(message)
            ? t("header.coinBoost.alreadyActive", "Poção já ativa")
            : t("header.coinBoost.activateFailed", "Não foi possível ativar a poção."),
      );
    } finally {
      coinBoostLockRef.current = false;
      setCoinBoostActivating(false);
    }
  }

  const coinBoostActive = coinBoostRemaining > 0;
  const coinBoostDurationMinutes = Math.round(COIN_BOOST_DURATION_MS / 60_000);

  const handleCoinClick = () => {
    navigate.push("/loja#coin-boost-card");
  };

  async function toggleXpMenu() {
    if (boostConfirmation || boostAction) return;
    window.dispatchEvent(new Event(HEADER_POPOVER_OPEN_EVENT));
    const nextOpen = !xpOpen;
    setXpOpen(nextOpen);
    if (!nextOpen) return;

    setBoostError(null);
    setBoostMessage(null);
    setBoostLoading(true);
    try {
      const data = await api.getXpBoost();
      setPotionQuantity(data.quantity);
      setMaxPotionSlots(data.maxSlots ?? (isPremium ? XP_BOOST_SLOTS_PREMIUM : XP_BOOST_SLOTS_FREE));
      const expiresAt = data.boost?.expiresAt ?? null;
      setBoostExpiresAt(expiresAt);
      onBoostChange?.(expiresAt);
    } catch (error) {
      setBoostError(error instanceof Error ? error.message : "Não foi possível carregar as poções.");
    } finally {
      setBoostLoading(false);
    }
  }

  function chooseBoostAction(action: XpBoostConfirmation) {
    setBoostError(null);
    setBoostMessage(null);
    setBoostConfirmation(action);
  }

  async function confirmBoostAction() {
    if (!boostConfirmation || boostActionLockRef.current) return;
    if (boostConfirmation === "buy" && (coins === null || coins < XP_BOOST_ITEM.price)) {
      setBoostError("Moedas insuficientes para comprar uma poção.");
      return;
    }
    if (boostConfirmation === "buy" && potionQuantity >= maxPotionSlots) {
      setBoostError("Seus slots de poções estão cheios.");
      setBoostConfirmation(null);
      return;
    }
    if (boostConfirmation === "activate" && (boostExpiresAt || potionQuantity <= 0)) {
      setBoostError(boostExpiresAt ? "Já existe uma poção ativa." : "Você não possui poções para ativar.");
      setBoostConfirmation(null);
      return;
    }

    const action = boostConfirmation;
    boostActionLockRef.current = true;
    setBoostAction(action);
    setBoostError(null);
    setBoostMessage(null);
    try {
      if (action === "buy") {
        const result = await api.purchaseXpBoost();
        setPotionQuantity(result.quantity);
        publishCoinBalance(result.balance);
        publishXpBoostInventory({ quantity: result.quantity });
        setBoostMessage("Poção comprada com sucesso!");
      } else {
        const result = await api.activateXpBoost();
        setPotionQuantity(result.quantity);
        setBoostExpiresAt(result.boost.expiresAt);
        setBoostRemaining(Math.max(0, Math.floor((new Date(result.boost.expiresAt).getTime() - Date.now()) / 1000)));
        onBoostChange?.(result.boost.expiresAt);
        publishXpBoostInventory({ quantity: result.quantity, boost: result.boost });
        setBoostMessage(`Poção ativada por ${boostDurationMinutes} minutos!`);
      }
      setBoostConfirmation(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível concluir a ação.";
      if (message.toLowerCase().includes("insuficient")) {
        setBoostError("Moedas insuficientes para comprar uma poção.");
      } else if (message.toLowerCase().includes("máximo") || message.toLowerCase().includes("maximo")) {
        setBoostError("Seus slots de poções estão cheios.");
      } else {
        setBoostError(message);
      }
      setBoostConfirmation(null);
    } finally {
      boostActionLockRef.current = false;
      setBoostAction(null);
    }
  }

  const visiblePotionSlots = Math.max(maxPotionSlots, XP_BOOST_SLOTS_PREMIUM);
  const inventoryFull = potionQuantity >= maxPotionSlots;
  const boostDurationMinutes = Math.round(XP_BOOST_DURATION_MS / 60_000);

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {/* Coin Pill — opens the coin potion panel */}
      {coins !== null && (
        <div ref={coinMenuRef} className="relative">
        <motion.button
          initial={{ opacity: 0, y: -8, scale: 0.9 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: coinPulse > 0 ? [1, 1.14, 1] : 1,
          }}
          transition={
            coinPulse > 0
              ? { type: "tween", duration: 0.5, ease: "easeInOut" }
              : SPRING.smooth
          }
          whileHover={{
            scale: 1.04,
            boxShadow: "0 0 24px -4px rgba(255,184,107,.55)",
            borderColor: "rgba(255,184,107,.4)",
          }}
          whileTap={{ scale: 0.97 }}
          onClick={toggleCoinMenu}
          className="flex items-center gap-1.5 rounded-full border border-[#ffb86b]/30 bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)] px-3 py-1.5 shadow-lg backdrop-blur-md transition hover:border-[#ffb86b]/50"
          style={{
            boxShadow:
              coinPulse > 0
                ? "0 0 24px -4px rgba(255,184,107,.55)"
                : undefined,
          }}
          aria-label={t("header.coinBoost.openPanel", "Abrir painel de moedas")}
          title={t("header.coinBoost.openPanel", "Abrir painel de moedas")}
          role="button"
          tabIndex={0}
          aria-expanded={coinOpen}
        >
          <CoinIcon size={16} className="transition-transform duration-200" />
          <AnimatedNumber
            value={coins}
            className="font-mono text-sm font-bold tabular-nums text-[#ffb86b]"
          />
          {coinBoostActive && (
            <span className="rounded-full bg-[#ffd76b]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#ffd76b]">
              {coinBoostMultiplier}x
            </span>
          )}
          <ChevronDown
            size={12}
            className={`text-[var(--text-faint)] transition-transform ${coinOpen ? "rotate-180" : ""}`}
          />
        </motion.button>

        {/* Coin Boost Panel */}
        <AnimatePresence>
          {coinOpen && (
            <motion.div
              role="menu"
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.15 }}
              className="absolute right-0 z-[100] mt-2 w-[min(22rem,calc(100vw-1rem))] rounded-2xl border border-[var(--border)] bg-[var(--bg-primary)] p-4 shadow-2xl shadow-black/50"
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="font-display flex items-center gap-1.5 text-base font-semibold text-[#ffb86b]">
                  <CoinIcon size={16} /> {coins.toLocaleString()} {t("store.coins", "moedas")}
                </p>
                {coinBoostActive && (
                  <span className="flex items-center gap-1 rounded-full border border-[#ffd76b]/40 bg-[#ffd76b]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#ffd76b]">
                    {coinBoostMultiplier}x · {formatRemaining(coinBoostRemaining)}
                  </span>
                )}
              </div>

              {/* Active boost / inventory status */}
              {coinBoostActive ? (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-[#ffd76b]/40 bg-[#ffd76b]/10 px-3 py-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#ffd76b]">
                    <Image src={COIN_BOOST_ITEM.iconPath} alt="" width={14} height={14} unoptimized className="h-3.5 w-3.5 object-contain" />
                    {coinBoostMultiplier}x {t("header.coinBoost.coinsActive", "moedas ativas")}
                  </span>
                  <span className="font-mono text-[10px] text-[#ffd76b]/80">
                    {formatRemaining(coinBoostRemaining)}
                  </span>
                </div>
              ) : (
                <div className="mb-3 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-3 py-2 text-xs leading-5 text-[var(--text-faint)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={COIN_BOOST_ITEM.iconPath} alt="" className="mt-0.5 h-3.5 w-3.5 shrink-0 object-contain" />
                  <span>{t("header.coinBoost.noActive", "Sem boost de moedas ativo · ative ou compre uma poção durante um evento")}</span>
                </div>
              )}

              {/* Inventory */}
              <div className="mb-3 flex items-start gap-2 text-xs leading-5 text-[var(--text-secondary)]">
                <FlaskConical size={13} className="mt-1 shrink-0 text-[#ffd76b]" />
                <div className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                  <span>{t("store.coinBoost.youHave", "Você possui:")}</span>
                  <strong className="text-[#ffd76b]">{coinPotionQuantity} / {coinMaxSlots}</strong>
                  <span className="text-[var(--text-faint)]">· {COIN_BOOST_COST} {t("store.coinsEach", "coins each")}</span>
                </div>
              </div>

              {coinBoostLoading && (
                <p className="mb-2 flex items-center justify-center gap-1.5 text-[10px] text-[var(--text-faint)]">
                  <Loader2 size={12} className="animate-spin" /> {t("header.coinBoost.loading", "Atualizando poções…")}
                </p>
              )}

              {coinBoostError && (
                <p role="alert" className="mb-2 flex items-start gap-1.5 text-[10px] leading-4 text-rose-300">
                  <AlertCircle size={12} className="mt-0.5 shrink-0" /> {coinBoostError}
                </p>
              )}

              {/* Actions: Activate + Go to Store */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleActivateCoinBoost}
                  disabled={coinBoostActivating || coinBoostActive || coinPotionQuantity <= 0 || coinBoostLoading}
                  title={coinBoostActive ? t("header.coinBoost.alreadyActive", "Poção já ativa") : coinPotionQuantity <= 0 ? t("header.coinBoost.noPotions", "Você não possui poções para ativar.") : undefined}
                  className="flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#ffd76b]/20 px-2 py-2 text-xs font-semibold text-[#ffd76b] transition hover:bg-[#ffd76b]/30 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {coinBoostActivating ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : coinBoostActive ? (
                    t("header.coinBoost.alreadyActive", "Poção já ativa")
                  ) : (
                    <>{t("header.coinBoost.activate", "Ativar")} · {coinBoostDurationMinutes}min</>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCoinClick}
                  className="flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#ffb86b]/30 bg-[#ffb86b]/10 px-2 py-2 text-xs font-semibold text-[#ffb86b] transition hover:bg-[#ffb86b]/20"
                >
                  {t("header.coinBoost.goToStore", "Ir para a Loja")}
                </button>
              </div>
              {coinPotionQuantity <= 0 && !coinBoostActive && !coinBoostLoading && (
                <p className="mt-2 text-[11px] leading-4 text-[var(--text-faint)]">
                  {t("header.coinBoost.buyHint", "Compre a poção na Loja durante um evento limitado.")}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      )}

      {isPremium === true && (
        <PremiumMenu
          vacation={vacation}
          vacationLoading={vacationLoading}
          vacationLoadError={vacationLoadError}
          vacationDate={vacationDate}
          vacationMaxDate={vacationMaxDate}
          vacationConfirm={vacationConfirm}
          vacationAction={vacationAction}
          vacationError={vacationError}
          setVacationDate={setVacationDate}
          setVacationConfirm={setVacationConfirm}
          onVacationRefresh={() => refreshVacation().then(() => undefined)}
          onVacationSubmit={submitVacationAction}
        />
      )}

      {vacationConfirm === "start" && (
        <VacationStartConfirmation
          endDate={vacationDate}
          pending={vacationAction === "start"}
          error={vacationError}
          onConfirm={() => void runVacationActivationAfterConfirmation(true, submitVacationAction)}
          onCancel={cancelVacationStartConfirmation}
        />
      )}

      {/* XP Pill */}
      {xp !== null && levelInfo && (
        <div ref={menuRef} className="relative">
          <motion.button
            initial={{ opacity: 0, y: -8, scale: 0.9 }}
            animate={{
              opacity: 1,
              y: 0,
              scale: xpPulse > 0 ? [1, 1.14, 1] : 1,
            }}
            transition={
              xpPulse > 0
                ? { type: "tween", duration: 0.5, ease: "easeInOut" }
                : SPRING.smooth
            }
            whileHover={{
              scale: 1.04,
              boxShadow: "0 0 24px -4px rgba(182,156,255,.55)",
              borderColor: "rgba(182,156,255,.4)",
            }}
            whileTap={{ scale: 0.97 }}
            onClick={toggleXpMenu}
            className="flex items-center gap-1.5 rounded-full border border-[#b69cff]/30 bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)] px-3 py-1.5 shadow-lg backdrop-blur-md transition hover:border-[#b69cff]/50"
            style={{
              boxShadow:
                xpPulse > 0
                  ? "0 0 24px -4px rgba(182,156,255,.55)"
                  : undefined,
            }}
            aria-label="Abrir menu de XP e níveis"
            title="Abrir menu de XP"
            role="button"
            tabIndex={0}
          >
            <XpIcon size={14} />
            <AnimatedNumber
              value={xp}
              className="font-mono text-sm font-bold tabular-nums text-[#b69cff]"
            />
            <span className="text-[var(--text-faint)] text-xs">·</span>
            <span className="text-xs text-[var(--text-muted)]">Nv. {levelInfo.label}</span>
            <ChevronDown
              size={12}
              className={`text-[var(--text-faint)] transition-transform ${
                xpOpen ? "rotate-180" : ""
              }`}
            />
          </motion.button>

          {/* XP Dropdown Menu */}
          <AnimatePresence>
            {xpOpen && (
              <motion.div
                role="menu"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 z-[100] mt-2 max-h-[calc(100dvh-5rem)] w-[min(24rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border)] bg-[var(--bg-primary)] p-4 shadow-2xl shadow-black/50"
              >
                {/* Header: XP + Level + Progress */}
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display flex items-center gap-1.5 text-base font-semibold text-[#b69cff]">
                      <XpIcon size={16} /> {xp.toLocaleString("pt-BR")} XP
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Nível {levelInfo.label}{" "}
                      {levelInfo.nextThreshold !== null
                        ? `· faltam ${(levelInfo.nextThreshold - xp).toLocaleString(
                            "pt-BR",
                          )} XP`
                        : "· nível máximo"}
                    </p>
                  </div>
                  <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[#b69cff]/30 bg-[#b69cff]/10">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={xpLevelImage(levelInfo.level)}
                      alt={`Nível ${levelInfo.label}`}
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>

                {/* Progress bar */}
                <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-hover)]">
                  <motion.div
                    className="h-full rounded-full bg-[#b69cff]"
                    initial={{ width: 0 }}
                    animate={{
                      width: `${
                        levelInfo.nextThreshold === null
                          ? 100
                          : Math.min(
                              100,
                              Math.round(
                                ((xp - levelInfo.thresholdStart) /
                                  (levelInfo.nextThreshold -
                                    levelInfo.thresholdStart)) *
                                  100,
                              ),
                            )
                      }%`,
                    }}
                    transition={{ duration: 0.5, ease: "easeOut" }}
                  />
                </div>

                <p className="mb-3 text-xs text-[var(--text-muted)]">
                  Ganhe XP completando hábitos, missões e sessões de foco.
                </p>

                <div className="rounded-xl bg-gradient-to-r from-[#b69cff]/65 via-[#b69cff]/35 to-[#71d4ff]/65 p-px shadow-[0_0_18px_rgba(182,156,255,0.12)]">
                  <section className="rounded-[11px] bg-[var(--bg-primary)]/95 p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-[var(--text)]">Poção XP em dobro</p>
                          <span className="shrink-0 font-mono text-[11px] font-semibold text-[#b69cff]">
                            {potionQuantity}/{maxPotionSlots}
                          </span>
                        </div>

                        {boostExpiresAt && boostRemaining > 0 && (
                          <p className="mb-2 flex items-center gap-1.5 rounded-md border border-[#b69cff]/25 bg-[#b69cff]/10 px-2 py-1 text-[10px] font-medium text-[#cbbaff]">
                            <XpIcon size={12} variant="double" />
                            2x XP ativo · {formatRemaining(boostRemaining)}
                          </p>
                        )}

                        <div className="grid grid-cols-3 gap-1.5">
                          {Array.from({ length: visiblePotionSlots }, (_, slot) => {
                            if (slot >= maxPotionSlots) {
                              return (
                                <button
                                  key={`locked-${slot}`}
                                  type="button"
                                  onClick={() => navigate.push("/premium")}
                                  disabled={!!boostConfirmation || !!boostAction}
                                  className="flex min-h-[76px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-[#b69cff]/20 bg-white/[0.025] px-1 py-2 text-[10px] font-medium text-[var(--text-faint)] transition hover:border-[#b69cff]/45 hover:bg-[#b69cff]/[0.06]"
                                  aria-label="Desbloquear slot extra no Premium"
                                >
                                  <span className="flex items-center gap-1">
                                    <Lock size={12} />
                                    <PremiumIcon size={14} alt="" />
                                  </span>
                                  Premium
                                </button>
                              );
                            }

                            if (slot < potionQuantity) {
                              return (
                                <button
                                  key={`owned-${slot}`}
                                  type="button"
                                  onClick={() => chooseBoostAction("activate")}
                                  disabled={!!boostExpiresAt || !!boostAction || !!boostConfirmation || boostLoading}
                                  className="flex min-h-[76px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-[#b69cff]/30 bg-[#b69cff]/[0.07] px-1 py-2 text-[10px] font-semibold text-[#cbbaff] transition hover:border-[#b69cff]/60 hover:bg-[#b69cff]/[0.12] disabled:cursor-not-allowed disabled:opacity-50"
                                  aria-label={boostExpiresAt ? "Poção já ativa; aguarde o boost terminar" : "Ativar poção"}
                                >
                                  <Image
                                    src={XP_BOOST_ITEM.iconPath}
                                    alt=""
                                    width={27}
                                    height={27}
                                    unoptimized
                                    className="h-[27px] w-[27px] object-contain"
                                  />
                                  Ativar
                                </button>
                              );
                            }

                            return (
                              <button
                                key={`empty-${slot}`}
                                type="button"
                                onClick={() => chooseBoostAction("buy")}
                                disabled={!!boostAction || !!boostConfirmation || boostLoading}
                                className="flex min-h-[76px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#71d4ff]/30 bg-[#71d4ff]/[0.025] px-1 py-2 text-[10px] font-semibold text-[#9bdfff] transition hover:border-[#71d4ff]/60 hover:bg-[#71d4ff]/[0.07] disabled:cursor-not-allowed disabled:opacity-50"
                                aria-label={`Comprar poção por ${XP_BOOST_ITEM.price} moedas`}
                              >
                                <span className="flex h-[27px] items-center gap-0.5">
                                  <Plus size={14} />
                                  <CoinIcon size={13} />
                                </span>
                                {XP_BOOST_ITEM.price.toLocaleString("pt-BR")}
                              </button>
                            );
                          })}
                        </div>

                        {boostLoading && (
                          <p className="mt-2 flex items-center justify-center gap-1.5 text-[10px] text-[var(--text-faint)]">
                            <Loader2 size={12} className="animate-spin" /> Atualizando poções…
                          </p>
                        )}
                        {inventoryFull && !boostLoading && (
                          <p className="mt-2 text-center text-[10px] text-[var(--text-faint)]">Slots disponíveis cheios.</p>
                        )}

                        {boostConfirmation && (
                          <div className="mt-2 rounded-lg border border-[#b69cff]/25 bg-[#b69cff]/[0.06] p-2.5">
                            <p className="text-[11px] leading-4 text-[var(--text-secondary)]">
                              {boostConfirmation === "buy"
                                ? `Comprar uma poção por ${XP_BOOST_ITEM.price.toLocaleString("pt-BR")} moedas?`
                                  : `Ativar a poção agora por ${boostDurationMinutes} minutos?`}
                            </p>
                            {boostConfirmation === "buy" && (coins === null || coins < XP_BOOST_ITEM.price) && (
                              <p className="mt-1 text-[10px] text-rose-300">
                                {coins === null ? "Saldo de moedas indisponível." : "Moedas insuficientes."}
                              </p>
                            )}
                            <div className="mt-2 flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setBoostConfirmation(null)}
                                disabled={!!boostAction}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium text-[var(--text-muted)] transition hover:bg-white/[0.06] disabled:opacity-50"
                              >
                                <X size={12} /> Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={confirmBoostAction}
                                disabled={
                                  !!boostAction ||
                                  (boostConfirmation === "buy" && (coins === null || coins < XP_BOOST_ITEM.price))
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-gradient-to-r from-[#b69cff]/25 to-[#71d4ff]/20 px-2 py-1 text-[10px] font-semibold text-[var(--text)] transition hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                {boostAction ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <Check size={12} />
                                )}
                                {boostAction ? "Aguarde" : "Confirmar"}
                              </button>
                            </div>
                          </div>
                        )}

                        {(boostError || boostMessage) && (
                          <p
                            role={boostError ? "alert" : "status"}
                            className={`mt-2 flex items-start gap-1.5 text-[10px] leading-4 ${
                              boostError ? "text-rose-300" : "text-emerald-300"
                            }`}
                          >
                            {boostError ? <AlertCircle size={12} className="mt-0.5 shrink-0" /> : <Check size={12} className="mt-0.5 shrink-0" />}
                            {boostError ?? boostMessage}
                          </p>
                        )}
                  </section>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
      {isPremium === false && (
        <Link
          href="/premium"
          className="flex items-center gap-1.5 rounded-full border border-violet-400/40 bg-gradient-to-r from-violet-500/20 to-cyan-400/15 px-3 py-1.5 text-xs font-bold text-violet-200 shadow-[0_0_16px_rgba(139,92,246,.35)] backdrop-blur-md transition hover:scale-[1.04] hover:border-violet-300/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          aria-label="Conhecer o EnergyOS Premium"
          title="Conhecer o Premium"
        >
          <PremiumIcon size={16} alt="" />
          Premium
        </Link>
      )}
      <NotificationCenter />
    </div>
  );
}
