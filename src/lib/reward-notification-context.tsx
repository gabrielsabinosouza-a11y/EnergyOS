"use client";

import { createContext, useContext, useState, useCallback, useRef, ReactNode } from "react";

export type RewardType = "coins" | "xp" | "mission" | "habit" | "achievement";

export interface RewardNotification {
  id: string;
  type: RewardType;
  amount: number;
  title: string;
  subtitle?: string;
  timestamp: number;
  mergeCount: number; // How many times this reward was merged
}

interface RewardNotificationContextType {
  notifications: RewardNotification[];
  notifyReward: (payload: Omit<RewardNotification, "id" | "timestamp" | "mergeCount">) => void;
  dismissNotification: (id: string) => void;
  clearAll: () => void;
}

const RewardNotificationContext = createContext<RewardNotificationContextType | null>(null);

const MERGE_WINDOW_MS = 1500; // Merge rewards within 1.5s of the same type
const MERGE_THRESHOLD_MS = 500; // Only merge if within 500ms

export function RewardNotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<RewardNotification[]>([]);
  const mergeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notifyReward = useCallback(
    (payload: Omit<RewardNotification, "id" | "timestamp" | "mergeCount">) => {
      const now = Date.now();
      const id = `${payload.type}-${now}-${Math.random()}`;

      setNotifications((prev) => {
        // Try to merge with the most recent notification of the same type
        const lastSameType = prev.findLast((n) => n.type === payload.type);
        if (
          lastSameType &&
          now - lastSameType.timestamp < MERGE_THRESHOLD_MS &&
          lastSameType.title === payload.title
        ) {
          // Merge: update the last notification
          return prev.map((n) =>
            n.id === lastSameType.id
              ? {
                  ...n,
                  amount: n.amount + payload.amount,
                  mergeCount: n.mergeCount + 1,
                  timestamp: now,
                }
              : n,
          );
        }
        // No merge: add new notification
        return [
          ...prev,
          {
            ...payload,
            id,
            timestamp: now,
            mergeCount: 0,
          },
        ];
      });
    },
    [],
  );

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setNotifications([]);
  }, []);

  return (
    <RewardNotificationContext.Provider
      value={{
        notifications,
        notifyReward,
        dismissNotification,
        clearAll,
      }}
    >
      {children}
    </RewardNotificationContext.Provider>
  );
}

export function useRewardNotifications() {
  const context = useContext(RewardNotificationContext);
  if (!context) {
    throw new Error("useRewardNotifications must be used within RewardNotificationProvider");
  }
  return context;
}
