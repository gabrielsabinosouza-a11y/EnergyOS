"use client";

import {
  useMotionValue,
  useReducedMotion,
  type MotionValue,
  type Transition,
  type Variants,
} from "framer-motion";

// ── Spring presets (sempre 2 keyframes — nunca arrays de 3+ com spring) ──────
export const spring = {
  snappy:  { type: "spring", stiffness: 400, damping: 28 } satisfies Transition,
  gentle:  { type: "spring", stiffness: 220, damping: 24 } satisfies Transition,
  bouncy:  { type: "spring", stiffness: 500, damping: 22 } satisfies Transition,
  slow:    { type: "spring", stiffness: 120, damping: 20 } satisfies Transition,
  // Progress bar: massa baixa, resposta rápida e precisa.
  progress: { type: "spring", stiffness: 300, damping: 30 } satisfies Transition,
  // Press / tap feedback.
  press:   { type: "spring", stiffness: 500, damping: 24 } satisfies Transition,
  // Card lift / hover.
  lift:    { type: "spring", stiffness: 340, damping: 22 } satisfies Transition,
  // Celebration (curto, ~600 ms).
  celebrate: { type: "spring", stiffness: 420, damping: 26 } satisfies Transition,
} as const;

// ── Easing presets (keyframes de múltiplos passos usam ease + times) ─────────
export const ease = {
  out:  "easeOut" as const,
  inOut: "easeInOut" as const,
  circOut: [0.58, 1, 0.71, 0.97] as const,
  circInOut: [0.64, 0.09, 0.36, 0.97] as const,
} as const;

// ── Durações (ms) ────────────────────────────────────────────────────────────
export const duration = {
  micro: 0.12,   // micro-interações (120-200 ms)
  tap:   0.15,
  hover: 0.15,
  transition: 0.30, // 250-400 ms
  layout: 0.35,
  celebration: 0.60, // até ~700 ms
  exit: 0.20,
} as const;

// ── Page / route transition ──────────────────────────────────────────────────
export const pageVariants: Variants = {
  hidden:  { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.3, ease: "easeOut" } },
};

// ── Card hover / tap ─────────────────────────────────────────────────────────
export const cardHover = { y: -2, transition: { duration: 0.15 } };
export const cardTap   = { scale: 0.98 };

// ── Button ───────────────────────────────────────────────────────────────────
export const btnHover = { scale: 1.03 } as const;
export const btnTap   = { scale: 0.92 } as const;

// ── Enter / exit (fade + rise + de-blur) ─────────────────────────────────────
export const enterVariants: Variants = {
  hidden: { opacity: 0, y: 10, filter: "blur(6px)" },
  visible: {
    opacity: 1,
    y: 0,
    filter: "blur(0)",
    transition: { duration: 0.35, ease: "easeOut" },
  },
};
export const exitVariants: Variants = {
  hidden: { opacity: 0, scale: 0.92, transition: { duration: 0.2, ease: "easeOut" } },
};

// ── Staggered list container (apenas carga inicial) ──────────────────────────
export const listVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.06 } },
};
export const itemVariants: Variants = {
  hidden:  { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } },
};

// ── Reduced-motion safe helper ───────────────────────────────────────────────
export function useSafeMotion() {
  const reduced = useReducedMotion();
  return {
    pageVariants: reduced ? { hidden: { opacity: 0 }, visible: { opacity: 1 } } as Variants : pageVariants,
    listVariants: reduced ? {} as Variants : listVariants,
    itemVariants: reduced ? { hidden: { opacity: 0 }, visible: { opacity: 1 } } as Variants : itemVariants,
    enterVariants: reduced ? { hidden: { opacity: 0 }, visible: { opacity: 1 } } as Variants : enterVariants,
    exitVariants: reduced ? { hidden: { opacity: 0 } } as Variants : exitVariants,
    cardHover:    reduced ? {} : cardHover,
    cardTap:      reduced ? {} : cardTap,
    btnHover:     reduced ? {} : btnHover,
    btnTap:       reduced ? {} : btnTap,
    spring,
    ease,
    duration,
  };
}

/* ============================================================================
   Card hover — flat by design
   ---------------------------------------------------------------------------
   Cards no longer tilt, lift or track the pointer (no 3D rotation or
   parallax on hover), so text stays sharp and the layout never shifts.
   This hook keeps its return shape for callers, but
   every motion value stays at 0 and the handlers are no-ops.
   ============================================================================ */

interface UseCardTiltResult {
  style: React.CSSProperties;
  events: {
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerEnter: () => void;
    onPointerLeave: () => void;
  };
  rotateX: MotionValue<number>;
  rotateY: MotionValue<number>;
  lift: MotionValue<number>;
  highlightX: MotionValue<number>;
  highlightY: MotionValue<number>;
}

// Shared no-op handlers: flat cards never react to pointer movement.
const flatEvents = {
  onPointerMove: (_e: React.PointerEvent) => { void _e; },
  onPointerEnter: () => {},
  onPointerLeave: () => {},
} as UseCardTiltResult["events"];

export function useCardTilt({ enabled = true }: { enabled?: boolean } = {}): UseCardTiltResult {
  void enabled;
  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const lift = useMotionValue(0);
  const highlightX = useMotionValue(0);
  const highlightY = useMotionValue(0);

  return {
    style: {},
    events: flatEvents,
    rotateX,
    rotateY,
    lift,
    highlightX,
    highlightY,
  };
}

/* ============================================================================
   Otimização de cliques: fila por meta (sequence + abort controller)
   ============================================================================ */

export interface GoalActionQueueOptions {
  onAction: (goalId: number, action: string, seq: number) => Promise<void>;
  onSuccess?: (goalId: number, seq: number, value: unknown) => void;
  onError?: (goalId: number, seq: number, error: Error) => void;
}
