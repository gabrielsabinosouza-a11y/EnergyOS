"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useRewardNotifications, type RewardNotification } from "@/lib/reward-notification-context";
import { CoinIcon } from "@/components/coin-icon";
import { XpIcon } from "@/components/xp-icon";

const STACK_OFFSET_Y = 12;
const STACK_SCALE_STEP = 0.04;
const AUTO_DISMISS_MS = 4000;

function getRewardIcon(type: RewardNotification["type"]) {
  switch (type) {
    case "coins":
      return <CoinIcon size={16} />;
    case "xp":
    case "achievement":
      return <XpIcon size={16} />;
    case "mission":
    case "habit":
      return <span className="text-lg">⭐</span>;
    default:
      return null;
  }
}

function getRewardColor(type: RewardNotification["type"]): string {
  switch (type) {
    case "coins":
      return "#ffb86b";
    case "xp":
    case "achievement":
      return "#b69cff";
    case "mission":
    case "habit":
      return "#71d4ff";
    default:
      return "#fff";
  }
}

interface NotificationCardProps {
  notification: RewardNotification;
  index: number;
  totalCount: number;
  isExpanded: boolean;
  onDismiss: (id: string) => void;
}

function NotificationCard({
  notification,
  index,
  totalCount,
  isExpanded,
  onDismiss,
}: NotificationCardProps) {
  const reduced = useReducedMotion();
  const [shouldDismiss, setShouldDismiss] = useState(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverRef = useRef(false);

  // Auto-dismiss when collapsed (not expanded)
  useEffect(() => {
    if (isExpanded || shouldDismiss) return;

    const startTimer = () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = setTimeout(() => {
        setShouldDismiss(true);
      }, AUTO_DISMISS_MS);
    };

    const clearTimer = () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };

    startTimer();

    const el = document.querySelector(`[data-notification-id="${notification.id}"]`);
    if (el) {
      el.addEventListener("mouseenter", clearTimer);
      el.addEventListener("mouseleave", startTimer);
      return () => {
        el.removeEventListener("mouseenter", clearTimer);
        el.removeEventListener("mouseleave", startTimer);
      };
    }

    return clearTimer;
  }, [notification.id, isExpanded, shouldDismiss]);

  useEffect(() => {
    if (shouldDismiss) {
      const timer = setTimeout(() => onDismiss(notification.id), 300);
      return () => clearTimeout(timer);
    }
  }, [shouldDismiss, notification.id, onDismiss]);

  const isVisible = index < 3 || isExpanded;
  const stackPosition = isExpanded ? index : Math.min(index, 2);
  const offsetY = stackPosition * STACK_OFFSET_Y;
  const scale = 1 - stackPosition * STACK_SCALE_STEP;
  const zIndex = totalCount - index;

  const color = getRewardColor(notification.type);
  // amount === 0 → non-numeric cards (e.g. "Item comprado" purchases): no +N.
  const displayAmount =
    notification.amount === 0 && notification.mergeCount === 0
      ? null
      : notification.mergeCount > 0
        ? `+${notification.amount} (×${notification.mergeCount + 1})`
        : `+${notification.amount}`;

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key={notification.id}
          data-notification-id={notification.id}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -20, scale: 0.9 }}
          animate={{
            opacity: shouldDismiss ? 0 : 1,
            y: isExpanded ? 0 : offsetY,
            scale: isExpanded ? 1 : scale,
            transition: reduced
              ? { duration: 0.2 }
              : {
                  type: "spring",
                  stiffness: 300,
                  damping: 30,
                  mass: 1,
                },
          }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.95 }}
          className="absolute right-0 top-0 w-full max-w-xs rounded-2xl border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_92%,transparent)] p-4 shadow-lg backdrop-blur-md"
          style={{
            zIndex,
            boxShadow: `0 0 24px -8px ${color}40`,
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg flex-shrink-0"
              style={{ background: `${color}20`, color }}
            >
              {getRewardIcon(notification.type)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-sm text-[var(--text)]">{notification.title}</p>
              {notification.subtitle && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{notification.subtitle}</p>
              )}
              {displayAmount !== null && (
                <p className="text-xs font-mono font-bold mt-1" style={{ color }}>
                  {displayAmount}
                </p>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function RewardNotificationStack() {
  const { notifications, dismissNotification } = useRewardNotifications();
  const [isExpanded, setIsExpanded] = useState(false);
  const reduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);

  // Close expanded view when clicking outside
  useEffect(() => {
    if (!isExpanded) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsExpanded(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsExpanded(false);
      }
    };

    document.addEventListener("click", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("click", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isExpanded]);

  if (notifications.length === 0) return null;

  const showButton = notifications.length > 1;
  const hiddenCount = Math.max(0, notifications.length - 3);

  return (
    <div
      ref={containerRef}
      className="fixed right-3 top-20 z-40 w-full max-w-xs pointer-events-auto lg:right-5 lg:top-24"
    >
      <div className="relative h-auto">
        {/* Stacked cards */}
        <div className="relative" style={{ height: isExpanded ? "auto" : "120px" }}>
          {notifications.map((notification, index) => (
            <NotificationCard
              key={notification.id}
              notification={notification}
              index={index}
              totalCount={notifications.length}
              isExpanded={isExpanded}
              onDismiss={dismissNotification}
            />
          ))}
        </div>

        {/* Show All / Hide button */}
        {showButton && (
          <motion.button
            onClick={() => setIsExpanded(!isExpanded)}
            className="mt-3 w-full flex items-center justify-center gap-2 rounded-xl bg-[var(--bg-surface-hover)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            whileTap={reduced ? undefined : { scale: 0.97 }}
            whileHover={reduced ? undefined : { scale: 1.02 }}
          >
            {isExpanded ? "Ocultar" : `Ver todas (${notifications.length})`}
            <motion.div
              animate={{ rotate: isExpanded ? 180 : 0 }}
              transition={reduced ? { duration: 0.2 } : { type: "spring", stiffness: 300, damping: 30 }}
            >
              <ChevronDown size={14} />
            </motion.div>
          </motion.button>
        )}

        {/* Badge for hidden count */}
        {!isExpanded && hiddenCount > 0 && (
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--orange)] text-xs font-bold text-white"
          >
            +{hiddenCount}
          </motion.div>
        )}
      </div>
    </div>
  );
}
