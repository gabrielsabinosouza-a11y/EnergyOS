"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import styles from "./recap-glass-card.module.css";

export type RecapGlassTheme = "focus" | "streak" | "league" | "garden" | "xp";
export type RecapGlassShape = "orb" | "cut" | "wide";

interface RecapGlassCardProps {
  theme: RecapGlassTheme;
  shape?: RecapGlassShape;
  icon: ReactNode;
  children: ReactNode;
  className?: string;
  delay: number;
  reduced: boolean;
}

export function RecapGlassCard({
  theme,
  shape = "orb",
  icon,
  children,
  className = "",
  delay,
  reduced,
}: RecapGlassCardProps) {
  return (
    <motion.div
      className={`${styles.rfPerspective} ${className}`}
      data-theme={theme}
      data-shape={shape}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        reduced
          ? { delay, duration: 0.2, ease: "easeOut" }
          : { delay, duration: 0.72, ease: [0.22, 1, 0.36, 1] }
      }
    >
      <div className={styles.rfCard}>
        <span aria-hidden="true" className={styles.rfGradient} />
        <span aria-hidden="true" className={styles.rfGlass} />
        <span aria-hidden="true" className={styles.rfOrbit}>
          <span className={styles.rfCircle} />
          <span className={styles.rfCircle} />
          <span className={styles.rfCircle} />
          <span className={styles.rfCircle} />
          <span className={styles.rfCircle} />
          <span className={styles.rfIcon}>{icon}</span>
        </span>
        <div className={styles.rfContent}>{children}</div>
      </div>
    </motion.div>
  );
}
