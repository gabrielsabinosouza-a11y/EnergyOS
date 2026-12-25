

"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { AchievementIcon } from "@/lib/achievement-ui";

interface PremiumCelebrationProps {
  tierLabel: string; // e.g. "1 ano"
  tier?: number; // 1 = 3 meses, 2 = 6 meses, 3 = 1 ano
  achievementId?: string;
  onDismiss: () => void;
}

const PARTICLE_COUNT = 18;

export function PremiumCelebration({ tierLabel, tier = 1, achievementId, onDismiss }: PremiumCelebrationProps) {
  const reduced = useReducedMotion() ?? false;
  const router = useRouter();

function handleContinue() {
  onDismiss();
  router.push(achievementId ? `/perfil#achievement-${achievementId}` : "/perfil");
}
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Membro Premium desbloqueado"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.85, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 240, damping: 22 }}
        className="relative w-full max-w-sm overflow-hidden rounded-2xl border border-purple-400/25 bg-[var(--bg-primary)] p-8 text-center shadow-2xl shadow-purple-500/30"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(ellipse at 30% -10%, rgba(182,156,255,0.25), transparent 55%), radial-gradient(ellipse at 100% 0%, rgba(113,212,255,0.18), transparent 50%), radial-gradient(ellipse at 0% 100%, rgba(236,72,153,0.12), transparent 55%)",
          }}
        />

        {!reduced && (
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
            {Array.from({ length: PARTICLE_COUNT }).map((_, i) => {
              const angle = (i / PARTICLE_COUNT) * Math.PI * 2;
              const distance = 90 + Math.random() * 60;
              const colors = ["#b69cff", "#71d4ff", "#c77dff"];
              return (
                <motion.span
                  key={i}
                  initial={{ opacity: 0, x: 0, y: 0, scale: 0 }}
                  animate={{
                    opacity: [0, 1, 0],
                    x: Math.cos(angle) * distance,
                    y: Math.sin(angle) * distance,
                    scale: [0, 1, 0.5],
                  }}
                  transition={{ duration: 1.2 + Math.random() * 0.6, delay: 0.1, ease: "easeOut" }}
                  className="absolute left-1/2 top-[38%] h-1.5 w-1.5 rounded-full"
                  style={{ background: colors[i % colors.length] }}
                />
              );
            })}
          </div>
        )}

        <div className="relative mb-5 flex justify-center">
          <motion.div
            initial={{ scale: 0.6, rotate: -8 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 200, damping: 14, delay: 0.1 }}
            className="relative flex h-20 w-20 items-center justify-center rounded-2xl"
            style={{ boxShadow: "0 0 40px -6px rgba(182,156,255,0.6)" }}
          >
            <AchievementIcon
              id={achievementId ?? "premium_since"}
              tier={tier}
              size={80}
              color="#b69cff"
              fill
              style={{ filter: "drop-shadow(0 0 18px rgba(182,156,255,0.5))" }}
            />
          </motion.div>
        </div>

        <h2 className="relative mb-1 font-display text-xl font-bold text-[var(--text)]">
          Membro Premium desde: {tierLabel}!
        </h2>
        <p className="relative mb-6 text-sm text-[var(--text-muted)]">
          Você desbloqueou o nível {tierLabel} de &quot;Membro Premium desde&quot;.
        </p>

        <button
          type="button"
          onClick={handleContinue}
          className="relative w-full rounded-xl py-2.5 font-bold text-black shadow-[0_0_24px_rgba(182,156,255,0.4)] transition hover:brightness-110"
          style={{ background: "linear-gradient(90deg, #b69cff, #71d4ff)" }}
        >
          Continuar
        </button>
      </motion.div>
    </div>
  );
}
