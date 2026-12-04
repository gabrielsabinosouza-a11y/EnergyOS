"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useSeason } from "@/components/seasonal/season-provider";
import styles from "./not-found-scene.module.css";

interface NotFoundSceneProps {
  message?: string;
}

export function NotFoundScene({ message }: NotFoundSceneProps) {
  const reduced = useReducedMotion();
  const { season, isActive: seasonActive, themesEnabled } = useSeason();
  const containerRef = useRef<HTMLDivElement>(null);
  const [parallaxX, setParallaxX] = useState(0);
  const [parallaxY, setParallaxY] = useState(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Pointer parallax (desktop only, disabled on touch)
  useEffect(() => {
    if (reduced || typeof window === "undefined") return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      const x = (e.clientX - rect.left - centerX) / centerX;
      const y = (e.clientY - rect.top - centerY) / centerY;
      setParallaxX(x * 8);
      setParallaxY(y * 8);
    };

    const handleTouchStart = () => {
      setParallaxX(0);
      setParallaxY(0);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("touchstart", handleTouchStart);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("touchstart", handleTouchStart);
    };
  }, [reduced]);

  const subtitle = message || "Não encontramos a página que você procura :(";

  return (
    <div className={styles.root}>
      <div
        ref={containerRef}
        className={styles.container}
        style={{
          perspective: "1000px",
        }}
      >
        {/* Seasonal decorations */}
        {seasonActive && themesEnabled && season?.id === "christmas" && (
          <div className={styles.snowLayer}>
            {Array.from({ length: 12 }).map((_, i) => (
              <motion.div
                key={`snow-${i}`}
                className={styles.snowflake}
                initial={{ y: -100, opacity: 0 }}
                animate={{
                  y: "100vh",
                  opacity: [0, 0.6, 0],
                  x: Math.sin(i) * 100,
                }}
                transition={{
                  duration: 8 + i * 0.5,
                  repeat: Infinity,
                  ease: "linear",
                  delay: i * 0.3,
                }}
                style={{
                  left: `${(i / 12) * 100}%`,
                  fontSize: `${8 + i * 1.5}px`,
                }}
              >
                ❄️
              </motion.div>
            ))}
          </div>
        )}

        {/* 3D Room Cuboid */}
        <motion.div
          className={styles.cuboid}
          initial={reduced ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          style={{
            rotateX: parallaxY,
            rotateY: parallaxX,
          }}
        >
          <div className={styles.side} />
          <div className={styles.side} />
          <div className={styles.side} />
        </motion.div>

        {/* OPS! Text */}
        <motion.div
          className={styles.oopsContainer}
          initial={reduced ? { opacity: 1 } : { opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
        >
          <h1 className={styles.oopsText}>OPS!</h1>
          <p className={styles.subtitle}>{subtitle}</p>
        </motion.div>

        {/* Center Line with Hole and Ladder */}
        <motion.div
          className={styles.centerLine}
          initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
        >
          {/* Hole with Ladder */}
          <motion.div
            className={styles.hole}
            whileHover={!reduced ? { filter: "brightness(1.2)" } : undefined}
          >
            <div className={styles.ladderShadow} />
            <div className={styles.ladder} />
          </motion.div>

          {/* 404 Digits */}
          <motion.div
            className={styles.digit}
            initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: -40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.4, ease: [0.16, 1, 0.3, 1] }}
            whileHover={!reduced ? { y: -8, rotateZ: 2 } : undefined}
          >
            4
          </motion.div>

          <motion.div
            className={styles.digit}
            initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: -40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.5, ease: [0.16, 1, 0.3, 1] }}
            whileHover={!reduced ? { y: -8, rotateZ: -2 } : undefined}
          >
            0
          </motion.div>

          <motion.div
            className={styles.digit}
            initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: -40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.6, ease: [0.16, 1, 0.3, 1] }}
            whileHover={!reduced ? { y: -8, rotateZ: 2 } : undefined}
          >
            4
          </motion.div>

          {/* Button */}
          <motion.div
            initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.7, ease: [0.16, 1, 0.3, 1] }}
          >
            <Link href="/dashboard" className={styles.button}>
              <motion.span
                whileHover={!reduced ? { scale: 1.05 } : undefined}
                whileTap={!reduced ? { scale: 0.95 } : undefined}
              >
                VOLTAR AO PAINEL
              </motion.span>
            </Link>
          </motion.div>
        </motion.div>

        {/* Idle animations */}
        {!reduced && (
          <>
            {/* Floating particles from hole */}
            {Array.from({ length: 3 }).map((_, i) => (
              <motion.div
                key={`particle-${i}`}
                className={styles.particle}
                initial={{ y: 0, opacity: 0 }}
                animate={{
                  y: -80,
                  opacity: [0, 0.6, 0],
                  x: Math.sin(i) * 30,
                }}
                transition={{
                  duration: 3 + i,
                  repeat: Infinity,
                  delay: i * 0.8,
                  ease: "easeInOut",
                }}
                style={{
                  left: "50%",
                  bottom: "20%",
                }}
              >
                ⚡
              </motion.div>
            ))}

            {/* Gentle hole glow pulse */}
            <motion.div
              className={styles.holePulse}
              animate={{
                boxShadow: [
                  "0 0 20px rgba(113, 212, 255, 0.2)",
                  "0 0 40px rgba(113, 212, 255, 0.4)",
                  "0 0 20px rgba(113, 212, 255, 0.2)",
                ],
              }}
              transition={{
                duration: 3,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
