"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { Trophy } from "lucide-react";

/**
 * Card "Destaques" compartilhado entre Meu perfil (slots editáveis) e o
 * perfil público (somente leitura). O conteúdo da fileira fica a cargo de
 * cada página; aqui ficam o chrome, o título e o glow ambiente.
 */
export function DestaquesCard({
  action,
  children,
  delay = 0.1,
}: {
  /** Conteúdo à direita do título (ex.: botão Salvar no perfil próprio). */
  action?: ReactNode;
  children: ReactNode;
  delay?: number;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="glass-card relative mb-6 overflow-hidden p-6 sm:p-8"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 90% 0%, rgba(255,215,107,0.06), transparent 55%)" }} />
      <div className="relative mb-5 flex items-center gap-2">
        <Trophy size={16} className="text-[var(--orange)]" />
        <span className="text-xs uppercase tracking-[0.15em] text-[var(--orange)]">Destaques</span>
        {action}
      </div>
      {children}
    </motion.section>
  );
}
