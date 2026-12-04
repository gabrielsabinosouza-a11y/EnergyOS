"use client";

import { useState, useEffect, useCallback } from "react";
import { useRewardNotifications } from "@/lib/reward-notification-context";
import { motion, AnimatePresence } from "framer-motion";
import { Check, Sparkles, Loader2, AlertTriangle, Moon } from "lucide-react";
import type { QuestProgressWithQuest } from "@/types";
import { api } from "@/lib/api-client";
import { useDailyQuests } from "@/lib/quest-store";
import { DAILY_MISSION_LIMIT } from "@/lib/daily-limits";
import { RewardClaimModal } from "@/components/reward-claim-modal";
import { CoinIcon } from "@/components/coin-icon";

const QUEST_TITLES: Record<string, string> = {
  SESSIONS_COUNT: "Complete 2 sessões hoje",
  TOTAL_MINUTES: "Foque 1h30 hoje",
  ROOM_SESSION: "Foque em uma sala com amigos",
};

const QUEST_DESCRIPTIONS: Record<string, string> = {
  SESSIONS_COUNT: "Conclua 2 sessões de foco",
  TOTAL_MINUTES: "Acumule 1h30 de foco",
  ROOM_SESSION: "Participe de uma sessão em sala",
};

function nextResetFallback(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  const date = `${value("year")}-${value("month")}-${value("day")}`;
  const nextMidnight = new Date(new Date(`${date}T00:00:00-03:00`).getTime() + 86_400_000);
  return nextMidnight.toISOString();
}

export interface DailyQuestsWidgetProps {
  coins?: number;
  onCoinsChange?: (coins: number) => void;
}

type SleepCheckin = {
  status: "claimed" | "open" | "early" | "closed";
  checkinDate: string;
  windowOpensAt: string;
  windowClosesAt: string;
  title: string;
  description: string;
  opensLabel: string;
  sleepLabel: string;
};

export function DailyQuestsWidget({ coins = 0, onCoinsChange }: DailyQuestsWidgetProps) {
  // Quest state lives in the shared DailyQuestsProvider so ANY quest-relevant
  // action (daily task checked, focus session completed, kanban "Feito", ...)
  // updates this widget instantly — no refetch needed.
  const { quests, ready, resetAt, markClaimed, refresh } = useDailyQuests();
  const { notifyReward } = useRewardNotifications();
  const [countdown, setCountdown] = useState({ hours: 0, minutes: 0 });
  const [claimingId, setClaimingId] = useState<number | null>(null);
  const [showClaimAnimation, setShowClaimAnimation] = useState<{ coins: number; xp: number; baseXp: number; balance: number } | null>(null);
  const [claimError, setClaimError] = useState<{ message: string; questId: number | null } | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Fixed daily mission: "Durma antes das {horário de sono}" — server is the
  // source of truth for the window and labels; client only counts down.
  const [sleep, setSleep] = useState<SleepCheckin | null>(null);
  const [sleepClaiming, setSleepClaiming] = useState(false);
  const [sleepNow, setSleepNow] = useState(() => Date.now());

  useEffect(() => {
    if (claimError) {
      const t = setTimeout(() => setClaimError(null), 4000);
      return () => clearTimeout(t);
    }
  }, [claimError]);

  useEffect(() => {
    const effectiveResetAt = resetAt ?? nextResetFallback();
    const update = () => {
      const remaining = Math.max(0, new Date(effectiveResetAt).getTime() - Date.now());
      setCountdown({
        hours: Math.floor(remaining / (1000 * 60 * 60)),
        minutes: Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60)),
      });
    };
    update();
    const timer = setInterval(() => {
      update();
      if (new Date(effectiveResetAt).getTime() <= Date.now()) {
        clearInterval(timer);
        void refresh();
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [resetAt, refresh]);

  useEffect(() => {
    if (ready) {
      setLoadError(false);
      return;
    }
    const timer = setTimeout(() => setLoadError(true), 6000);
    return () => clearTimeout(timer);
  }, [ready]);

  const refreshSleep = useCallback(async () => {
    try {
      setSleep(await api.getSleepCheckin());
    } catch {
      // Keep last known state on transient failures.
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void refreshSleep(), 0);
    // Settings saves (e.g. "Horário de sono") re-derive the mission window.
    window.addEventListener("energyos:settings-changed", refreshSleep);
    return () => {
      clearTimeout(t);
      window.removeEventListener("energyos:settings-changed", refreshSleep);
    };
  }, [refreshSleep]);

  // Tick the sleep-mission countdown and auto-transition at the server-provided
  // window bounds without a page refresh.
  useEffect(() => {
    const t = setInterval(() => {
      setSleepNow(Date.now());
      setSleep((prev) => {
        if (!prev) return prev;
        const now = Date.now();
        if (prev.status === "open" && now >= new Date(prev.windowClosesAt).getTime()) {
          void refreshSleep();
          return { ...prev, status: "closed" };
        }
        if (prev.status === "early" && now >= new Date(prev.windowOpensAt).getTime()) {
          void refreshSleep();
          return { ...prev, status: "open" };
        }
        return prev;
      });
    }, 30_000);
    return () => clearInterval(t);
  }, [refreshSleep]);

  const handleSleepClaim = useCallback(async () => {
    if (sleepClaiming || sleep?.status !== "open") return;
    setSleepClaiming(true); // disable immediately — idempotent server-side too
    try {
      const result = await api.claimSleepCheckin();
      const newCoins = coins + result.coinsAwarded;
      if (onCoinsChange) onCoinsChange(newCoins);
      setShowClaimAnimation({ coins: result.coinsAwarded, xp: result.xpAwarded, baseXp: result.xpAwarded, balance: newCoins });
      
      // Notify reward
      notifyReward({
        type: "coins",
        amount: result.coinsAwarded,
        title: "Check-in de Sono",
        subtitle: `+${result.xpAwarded} XP`,
      });
      
      setSleep((prev) => (prev ? { ...prev, status: "claimed" } : prev));
      void refresh(); // XP may complete the "Ganhe N XP hoje" mission
      void refreshSleep();
    } catch (error) {
      console.error("Failed to claim sleep check-in:", error);
      setClaimError({ message: error instanceof Error ? error.message : "Não foi possível resgatar.", questId: null });
      void refreshSleep(); // reconcile with server truth (e.g. window closed mid-click)
    } finally {
      setSleepClaiming(false);
    }
  }, [sleepClaiming, sleep?.status, coins, onCoinsChange, refresh, refreshSleep]);

  const handleClaim = useCallback(async (progressId: number, index: number) => {
    const quest = quests[index];
    if (!quest || quest.isClaimed) return;

    setClaimingId(progressId);
    // Optimistic: flip to claimed immediately; reconciled by refresh() below.
    markClaimed(progressId);

    try {
      const result = await api.claimQuestReward(progressId);

      // Update coins
      const newCoins = coins + result.coinsAwarded;
      if (onCoinsChange) {
        onCoinsChange(newCoins);
      }

      // Trigger premium reward animation
      setShowClaimAnimation({ coins: result.coinsAwarded, xp: result.xpAwarded, baseXp: result.baseXp, balance: newCoins });

      // Notify reward
      notifyReward({
        type: "mission",
        amount: result.coinsAwarded,
        title: "Missão Concluída",
        subtitle: formatQuestTitle(quest),
      });

      // Reconcile with server truth
      void refresh();
    } catch (error) {
      console.error("Failed to claim quest reward:", error);
      setClaimError({ message: error instanceof Error ? error.message : "Não foi possível resgatar a recompensa.", questId: progressId });
      // Roll back the optimistic claim to server truth
      void refresh();
    } finally {
      setClaimingId(null);
    }
  }, [quests, coins, onCoinsChange, markClaimed, refresh]);

  const getProgressPercentage = (quest: QuestProgressWithQuest) => {
    const target = quest.quest.metric === "TOTAL_MINUTES" ? quest.quest.targetValue / 60 : quest.quest.targetValue;
    const current = quest.quest.metric === "TOTAL_MINUTES" ? quest.currentValue / 60 : quest.currentValue;
    return Math.min((current / target) * 100, 100);
  };

  const isQuestCompletable = (quest: QuestProgressWithQuest) => {
    return quest.currentValue >= quest.quest.targetValue && !quest.isClaimed;
  };

  const formatProgress = (quest: QuestProgressWithQuest) => {
    const current = Math.min(quest.currentValue, quest.quest.targetValue);
    if (quest.quest.metric !== "TOTAL_MINUTES") {
      return `${current}/${quest.quest.targetValue}`;
    }
    const fmtH = (m: number) => (m % 60 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h${m % 60}`);
    return `${fmtH(current)}/${fmtH(quest.quest.targetValue)}`;
  };

  const formatQuestTitle = (quest: QuestProgressWithQuest) => {
    const type = quest.quest.type;
    const fallback = type && QUEST_TITLES[type];
    return quest.quest.title || fallback || quest.quest.type || "";
  };

  const formatQuestDescription = (quest: QuestProgressWithQuest) => {
    const type = quest.quest.type;
    const fallback = type && QUEST_DESCRIPTIONS[type];
    return quest.quest.description || fallback || "";
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="panel p-6"
    >
      <div className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-[var(--accent)]" />
          <span className="eyebrow muted">MISSÕES DIÁRIAS</span>
          <span className="rounded-full bg-[var(--bg-surface-hover)] px-2 py-0.5 text-[9px] text-[var(--text-faint)]">
            {DAILY_MISSION_LIMIT + 1} por dia
          </span>
        </div>
        <span className="text-[10px] text-[var(--text-faint)]">
          {loadError ? "Não foi possível carregar — tentando novamente" : `Novas em ${countdown.hours}h ${countdown.minutes}min`}
        </span>
      </div>

      <div className="space-y-3">
        {!ready && loadError && (
          <button type="button" onClick={() => { setLoadError(false); void refresh(); }} className="w-full rounded-xl border border-[var(--border-subtle)] p-4 text-left text-xs text-[var(--text-muted)] hover:border-[var(--accent)]/40">
            Recarregar missões diárias
          </button>
        )}
        {quests.map((quest, index) => {
          const progress = getProgressPercentage(quest);
          const isCompletable = isQuestCompletable(quest);
          const isClaimed = quest.isClaimed;
          const isCompleted = quest.isCompleted;

          return (
            <motion.div
              key={quest.id}
              layout
              className={`rounded-xl border transition-all duration-200 ${
                isCompletable && !isClaimed
                  ? "border-amber-400/50 bg-amber-400/5" 
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-hover)]"
              }`}
              whileHover={{ scale: 1.01 }}
            >
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-medium text-[var(--text)] truncate">
                      {formatQuestTitle(quest)}
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {formatQuestDescription(quest)}
                    </p>
                    
                    <div className="mt-3 flex items-center gap-2">
                      <div className="relative flex-1">
                        <div className="h-1.5 w-full rounded-full bg-[var(--bg-tertiary)] overflow-hidden">
                          <motion.div
                            className="h-full rounded-full bg-[var(--accent)]"
                            initial={{ width: 0 }}
                            animate={{ width: `${progress}%` }}
                            transition={{ duration: 0.5, ease: "easeOut" }}
                          />
                          {isCompleted && (
                            <motion.div
                              className="absolute inset-0 bg-gradient-to-r from-[#71d4ff] to-[#ffb86b]"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                            />
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-[var(--text-faint)] whitespace-nowrap">
                        {formatProgress(quest)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-2">
                    <motion.div className="relative" whileTap={{ scale: 0.9 }}>
                      {isClaimed ? (
                        <div className="flex items-center gap-1.5 text-[var(--text-faint)]">
                          <Check size={16} className="text-green-400" />
                          <span className="text-[10px]">Resgatado ✓</span>
                        </div>
                      ) : isCompletable ? (
                        <motion.div
                          className="flex items-center gap-1 cursor-pointer"
                          animate={{ scale: [1, 1.05, 1] }}
                          transition={{ duration: 1.5, repeat: Infinity }}
                        >
                          <button
                            type="button"
                            disabled={claimingId === quest.id}
                            aria-label={`Resgatar ${quest.quest.coinReward} moedas`}
                            className="flex items-center gap-1 rounded-full border border-amber-300/60 bg-amber-400/15 px-2 py-1 text-[10px] font-bold text-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.35)] transition-colors hover:bg-amber-400/25 disabled:cursor-wait disabled:opacity-70"
                            onClick={() => handleClaim(quest.id, index)}
                          >
                            {claimingId === quest.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                            Resgatar
                          </button>
                        </motion.div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-[var(--text-faint)]">
                          <CoinIcon size={20} />
                          <span className="text-[10px]">+{quest.quest.coinReward}</span>
                        </div>
                      )}
                      
                      {claimingId === quest.id && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.5 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.5 }}
                          className="absolute -right-2 -top-2"
                        >
                          <Loader2 size={14} className="animate-spin text-amber-400" />
                        </motion.div>
                      )}
                    </motion.div>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}

        {sleep && (
          <motion.div
            layout
            className={`rounded-xl border transition-all duration-200 ${
              sleep.status === "open"
                ? "border-[var(--accent)]/40 bg-[var(--accent)]/5"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface-hover)]"
            }`}
          >
            <div className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <h3 className="flex items-center gap-1.5 text-sm font-medium text-[var(--text)] truncate">
                    <Moon size={14} className="shrink-0 text-indigo-300" />
                    {sleep.title}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {sleep.description}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <div className="relative flex-1">
                      <div className="h-1.5 w-full rounded-full bg-[var(--bg-tertiary)] overflow-hidden">
                        <motion.div
                          className="h-full rounded-full bg-[var(--accent)]"
                          initial={{ width: 0 }}
                          animate={{ width: sleep.status === "claimed" ? "100%" : "0%" }}
                          transition={{ duration: 0.5, ease: "easeOut" }}
                        />
                      </div>
                    </div>
                    <span className="flex items-center gap-1.5 text-[10px] whitespace-nowrap">
                      <CoinIcon size={14} />
                      <span className="font-mono text-amber-300">+15</span>
                      <span className="font-mono text-[var(--text-faint)]">+20 XP</span>
                    </span>
                  </div>
                  {sleep.status === "open" && (
                    <p className="mt-1.5 text-[10px] text-[var(--text-faint)]">
                      Fecha em {(() => {
                        const ms = Math.max(0, new Date(sleep.windowClosesAt).getTime() - sleepNow);
                        const h = Math.floor(ms / 3_600_000);
                        const m = Math.floor((ms % 3_600_000) / 60_000);
                        return h > 0 ? `${h}h ${m}min` : `${m}min`;
                      })()}
                    </p>
                  )}
                </div>

                <div className="flex flex-col items-center gap-2">
                  {sleep.status === "claimed" ? (
                    <div className="flex items-center gap-1.5 text-[var(--text-faint)]">
                      <Check size={16} className="text-green-400" />
                      <span className="text-[10px]">Concluída</span>
                    </div>
                  ) : sleep.status === "open" ? (
                    <motion.button
                      type="button"
                      disabled={sleepClaiming}
                      onClick={handleSleepClaim}
                      animate={{ scale: [1, 1.05, 1] }}
                      transition={{ duration: 1.5, repeat: Infinity }}
                      className="flex items-center gap-1 rounded-full border border-amber-300/60 bg-amber-400/15 px-2 py-1 text-[10px] font-bold text-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.35)] transition-colors hover:bg-amber-400/25 disabled:cursor-wait disabled:opacity-70"
                    >
                      {sleepClaiming ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      Check-in
                    </motion.button>
                  ) : sleep.status === "early" ? (
                    <span className="rounded-full border border-[var(--border-subtle)] px-2 py-1 text-[10px] text-[var(--text-faint)]">
                      Disponível a partir das {sleep.opensLabel}
                    </span>
                  ) : (
                    <span className="rounded-full border border-[var(--border-subtle)] px-2 py-1 text-[10px] text-[var(--text-faint)]">
                      Encerrada · disponível amanhã
                    </span>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {quests.length === 0 && (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <Sparkles size={24} className="text-[var(--text-faint)] mb-2" />
            <p className="text-sm text-[var(--text-muted)]">{ready ? "Nenhuma missão para hoje" : "Carregando missões diárias..."}</p>
          </div>
        )}
      </div>

      <RewardClaimModal reward={showClaimAnimation} onClose={() => setShowClaimAnimation(null)} />

      <AnimatePresence>
        {claimError && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="toast error"
          >
            <AlertTriangle size={16} />
            <span>{claimError.message}</span>
            <button className="toast-action" onClick={() => setClaimError(null)}>OK</button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
