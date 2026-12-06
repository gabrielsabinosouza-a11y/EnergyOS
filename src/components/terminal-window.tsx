"use client";

import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  ChevronDown,
  Minus,
  Plus,
  Square,
  SquareTerminal,
  X,
} from "lucide-react";
import styles from "./terminal-window.module.css";

export interface TerminalTab {
  id: string;
  label: string;
}

interface TerminalWindowProps {
  tabs: TerminalTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  tablistLabel: string;
  children: ReactNode;
}

/**
 * Windows Terminal style window: tab bar on top (active tab connected to the
 * console), decorative + / chevron buttons, decorative minimize/maximize/close
 * controls, and a flat console body. Pure chrome — the content is `children`.
 */
export function TerminalWindow({
  tabs,
  activeTab,
  onTabChange,
  tablistLabel,
  children,
}: TerminalWindowProps) {
  const activeIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === activeTab),
  );

  const handleTablistKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    const dir =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    event.preventDefault();
    const next = (activeIndex + dir + tabs.length) % tabs.length;
    onTabChange(tabs[next].id);
    const tabButton = event.currentTarget.querySelector<HTMLButtonElement>(
      `[data-tab-id="${CSS.escape(tabs[next].id)}"]`,
    );
    tabButton?.focus();
  };

  return (
    <div className={styles.window}>
      <div className={styles.tabBar}>
        <div
          className={styles.tabs}
          role="tablist"
          aria-label={tablistLabel}
          onKeyDown={handleTablistKeyDown}
        >
          {tabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                data-tab-id={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={
                  active ? `${styles.tab} ${styles.tabActive}` : styles.tab
                }
                onClick={() => onTabChange(tab.id)}
              >
                {active && (
                  <SquareTerminal size={13} className={styles.tabIcon} aria-hidden="true" />
                )}
                <span className={styles.tabLabel}>{tab.label}</span>
                {active && (
                  <span className={styles.tabClose} aria-hidden="true">
                    <X size={11} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* decorative new-tab / dropdown, as in the reference */}
        <div className={styles.tabActions} aria-hidden="true">
          <span className={styles.actionBtn}>
            <Plus size={13} />
          </span>
          <span className={styles.actionBtn}>
            <ChevronDown size={13} />
          </span>
        </div>

        {/* decorative window controls, as in the reference */}
        <div className={styles.windowControls} aria-hidden="true">
          <span className={`${styles.controlBtn} ${styles.controlNeutral}`}>
            <Minus size={13} />
          </span>
          <span className={`${styles.controlBtn} ${styles.controlNeutral}`}>
            <Square size={11} />
          </span>
          <span className={`${styles.controlBtn} ${styles.controlClose}`}>
            <X size={14} />
          </span>
        </div>
      </div>

      <div className={styles.console}>{children}</div>
    </div>
  );
}
