"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type Variants,
} from "framer-motion";
import styles from "./premium-faq-terminal.module.css";

type Faq = { q: string; a: string };

type Entry = {
  key: number;
  num: string;
  q: string;
  a: string;
  chars: number;
  done: boolean;
};

type Status = "idle" | "processing" | "done";

const MAX_HISTORY = 3;
const TILT_MAX_DEG = 7;
const BOOT_LINE_1 = "Olá, eu sou o assistente do energyOS Premium.";
const BOOT_LINE_2 = "Escolha uma pergunta abaixo:";
const BOOT_TOTAL = BOOT_LINE_1.length + BOOT_LINE_2.length;
const BOOT_ACCENT = "energyOS Premium";
const BOOT_ACCENT_START = BOOT_LINE_1.indexOf(BOOT_ACCENT);
const BOOT_ACCENT_END = BOOT_ACCENT_START + BOOT_ACCENT.length;

const gridVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.15 } },
};

const itemVariants: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } },
};

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

export function PremiumFaqTerminal({ faqs }: { faqs: Faq[] }) {
  const reduced = useReducedMotion() ?? false;
  const stageRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const inView = useInView(stageRef, { once: true, margin: "-80px" });

  const [bootCount, setBootCount] = useState(0);
  const [bootDone, setBootDone] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [activeNum, setActiveNum] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [tiltEnabled, setTiltEnabled] = useState(false);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const bootStarted = useRef(false);
  const bootTyping = useRef(false);
  const typingRef = useRef<{ key: number; num: string; len: number } | null>(null);
  const entryKey = useRef(0);

  const clearTimers = useCallback(() => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  /* ── Boot sequence (first scroll into view) ─────────────── */
  useEffect(() => {
    if (!inView || bootStarted.current) return;
    bootStarted.current = true;
    if (reduced) return;
    bootTyping.current = true;
    let i = 0;
    const step = () => {
      i += 1;
      setBootCount(Math.min(i, BOOT_TOTAL));
      if (i < BOOT_TOTAL) {
        timers.current.push(setTimeout(step, 15 + (i % 5)));
      } else {
        bootTyping.current = false;
        setBootDone(true);
      }
    };
    timers.current.push(setTimeout(step, 300));
  }, [inView, reduced]);

  const finishBoot = useCallback(() => {
    if (!bootTyping.current) return;
    clearTimers();
    bootTyping.current = false;
    setBootCount(BOOT_TOTAL);
    setBootDone(true);
  }, [clearTimers]);

  const skipTyping = useCallback(() => {
    const t = typingRef.current;
    if (!t) return;
    clearTimers();
    typingRef.current = null;
    setEntries((prev) =>
      prev.map((e) => (e.key === t.key ? { ...e, chars: t.len, done: true } : e)),
    );
    setStatus("done");
  }, [clearTimers]);

  /* ── Select a question ──────────────────────────────────── */
  const select = useCallback(
    (index: number) => {
      if (index < 0 || index >= faqs.length) return;
      const faq = faqs[index];
      const num = pad2(index + 1);
      if (typingRef.current?.num === num) {
        skipTyping();
        return;
      }
      const previous = typingRef.current;
      typingRef.current = null;
      clearTimers();
      const key = ++entryKey.current;
      typingRef.current = { key, num, len: faq.a.length };
      setActiveNum(num);
      setEntries((prev) => {
        const base = previous
          ? prev.map((e) =>
              e.key === previous.key ? { ...e, chars: previous.len, done: true } : e,
            )
          : prev;
        return [...base, { key, num, q: faq.q, a: faq.a, chars: 0, done: false }].slice(
          -MAX_HISTORY,
        );
      });
      if (reduced) {
        typingRef.current = null;
        setEntries((prev) =>
          prev.map((e) =>
            e.key === key ? { ...e, chars: faq.a.length, done: true } : e,
          ),
        );
        setStatus("done");
        return;
      }
      setStatus("processing");
      let i = 0;
      const step = () => {
        i += 1;
        const n = Math.min(i, faq.a.length);
        setEntries((prev) =>
          prev.map((e) => (e.key === key ? { ...e, chars: n } : e)),
        );
        if (n < faq.a.length) {
          timers.current.push(setTimeout(step, 12 + ((n * 7) % 3) * 3));
        } else {
          typingRef.current = null;
          setEntries((prev) =>
            prev.map((e) => (e.key === key ? { ...e, done: true } : e)),
          );
          setStatus("done");
        }
      };
      timers.current.push(setTimeout(step, 420));
    },
    [faqs, reduced, clearTimers, skipTyping],
  );

  const clearOutput = useCallback(() => {
    clearTimers();
    typingRef.current = null;
    setEntries([]);
    setActiveNum(null);
    setStatus("idle");
  }, [clearTimers]);

  /* ── Keyboard: digits select, any key skips, Esc clears ─── */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        clearOutput();
        return;
      }
      const digit = Number(event.key);
      if (Number.isInteger(digit) && digit >= 1 && digit <= faqs.length) {
        event.preventDefault();
        select(digit - 1);
        return;
      }
      if (bootTyping.current) {
        finishBoot();
        return;
      }
      if (typingRef.current) skipTyping();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [faqs.length, select, clearOutput, finishBoot, skipTyping]);

  /* ── Arrow-key navigation between question buttons ──────── */
  const handleGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "ArrowUp" &&
      event.key !== "ArrowDown" &&
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight"
    ) {
      return;
    }
    event.preventDefault();
    const count = faqs.length;
    if (count === 0) return;
    const currentIndex = buttonRefs.current.findIndex(
      (b) => b === document.activeElement,
    );
    const dir = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const next = (((currentIndex < 0 ? 0 : currentIndex) + dir) % count + count) % count;
    buttonRefs.current[next]?.focus();
  };

  /* ── Auto-scroll inside the terminal body ───────────────── */
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

  /* ── 3D tilt toward the cursor ──────────────────────────── */
  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const springRotateX = useSpring(rotateX, { stiffness: 140, damping: 18, mass: 0.5 });
  const springRotateY = useSpring(rotateY, { stiffness: 140, damping: 18, mass: 0.5 });
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(30);
  const glareBg = useMotionTemplate`radial-gradient(560px circle at ${glareX}% ${glareY}%, rgba(255,255,255,.09), rgba(139,92,246,.05) 38%, transparent 62%)`;

  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => {
      const enabled = mq.matches && !reduced;
      setTiltEnabled(enabled);
      if (!enabled) {
        rotateX.set(0);
        rotateY.set(0);
      }
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [reduced, rotateX, rotateY]);

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!tiltEnabled) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    rotateY.set((px - 0.5) * 2 * TILT_MAX_DEG);
    rotateX.set(-(py - 0.5) * 2 * TILT_MAX_DEG);
    glareX.set(px * 100);
    glareY.set(py * 100);
  };

  const handlePointerLeave = () => {
    rotateX.set(0);
    rotateY.set(0);
  };

  const handleWindowClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) return;
    if (bootTyping.current) {
      finishBoot();
      return;
    }
    skipTyping();
  };

  /* ── Derived render state ───────────────────────────────── */
  const bootCountShown = reduced && inView ? BOOT_TOTAL : bootCount;
  const bootDoneShown = bootDone || (reduced && inView === true);
  const statusText =
    status === "idle"
      ? "aguardando comando..."
      : status === "processing"
        ? "processando..."
        : "concluído";
  const statusDotClass =
    status === "idle"
      ? styles.statusDotIdle
      : status === "processing"
        ? styles.statusDotBusy
        : styles.statusDotDone;

  const bootLine1 = BOOT_LINE_1.slice(
    0,
    Math.min(bootCountShown, BOOT_LINE_1.length),
  );
  const bootLine2 = BOOT_LINE_2.slice(
    0,
    Math.max(0, bootCountShown - BOOT_LINE_1.length),
  );
  const bootCursorOnLine1 = !bootDoneShown && bootCountShown <= BOOT_LINE_1.length;
  const bootCursorOnLine2 = !bootDoneShown && bootCountShown > BOOT_LINE_1.length;

  return (
    <div
      ref={stageRef}
      className={styles.stage}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {/* ambient orbs behind the glass */}
      <motion.div
        className={`${styles.orb} ${styles.orbPurple}`}
        aria-hidden="true"
        animate={reduced ? undefined : { x: [0, 40, -25, 0], y: [0, -30, 20, 0] }}
        transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className={`${styles.orb} ${styles.orbCyan}`}
        aria-hidden="true"
        animate={reduced ? undefined : { x: [0, -35, 25, 0], y: [0, 25, -20, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: "easeInOut", delay: 2 }}
      />
      <div className={styles.floorGlow} aria-hidden="true" />
      <div className={styles.reflection} aria-hidden="true" />

      <motion.div
        className={styles.window}
        style={{ rotateX: springRotateX, rotateY: springRotateY }}
        onClick={handleWindowClick}
      >
        <div className={styles.glassBg} aria-hidden="true" />
        <div className={styles.borderLayer} aria-hidden="true" />
        <motion.div
          className={styles.glare}
          style={{ background: glareBg }}
          aria-hidden="true"
        />
        <div className={styles.scanlines} aria-hidden="true" />
        <div className={styles.vignette} aria-hidden="true" />

        {/* title bar */}
        <div className={styles.chrome}>
          <div className={styles.dots} aria-hidden="true">
            <span className={`${styles.dot} ${styles.dotRed}`} data-glyph="×" />
            <span className={`${styles.dot} ${styles.dotYellow}`} data-glyph="–" />
            <span className={`${styles.dot} ${styles.dotGreen}`} data-glyph="+" />
          </div>
          <span className={styles.title}>energyos ~ faq</span>
        </div>

        {/* output */}
        <div
          className={styles.body}
          ref={scrollRef}
          role="log"
          aria-live="polite"
        >
          <p className={styles.line}>
            <span className={styles.prompt}>$</span>{" "}
            {bootLine1.slice(0, Math.min(bootLine1.length, BOOT_ACCENT_START))}
            {bootLine1.length > BOOT_ACCENT_START && (
              <span className={styles.accent}>
                {bootLine1.slice(
                  BOOT_ACCENT_START,
                  Math.min(bootLine1.length, BOOT_ACCENT_END),
                )}
              </span>
            )}
            {bootLine1.slice(Math.min(bootLine1.length, BOOT_ACCENT_END))}
            {bootCursorOnLine1 && <span className={styles.cursor} />}
          </p>
          <p className={styles.line}>
            <span className={styles.prompt}>$</span> {bootLine2}
            {bootCursorOnLine2 && <span className={styles.cursor} />}
          </p>
          {entries.map((entry, i) => (
            <div
              key={entry.key}
              className={
                i < entries.length - 1
                  ? `${styles.entry} ${styles.entryOld}`
                  : styles.entry
              }
            >
              <p className={styles.line}>
                <span className={styles.prompt}>$</span>{" "}
                <span className={styles.cmdName}>faq</span>{" "}
                <span className={styles.cmdFlag}>--pergunta</span>{" "}
                <span className={styles.cmdNum}>{entry.num}</span>
              </p>
              <p className={styles.answer} aria-hidden="true">
                {entry.a.slice(0, entry.chars)}
                {!entry.done && <span className={styles.cursor} />}
              </p>
              <span className={styles.srOnly}>
                {`Pergunta ${entry.num}: ${entry.q} Resposta: ${entry.a}`}
              </span>
            </div>
          ))}
        </div>

        {/* question grid */}
        <motion.div
          className={styles.gridWrap}
          variants={gridVariants}
          initial="hidden"
          animate={bootDoneShown ? "show" : "hidden"}
          onKeyDown={handleGridKeyDown}
          role="group"
          aria-label="Perguntas frequentes"
        >
          <div className={styles.grid}>
            {faqs.map((faq, i) => {
              const num = pad2(i + 1);
              const active = activeNum === num;
              return (
                <motion.div
                  key={faq.q}
                  variants={itemVariants}
                  transition={reduced ? { duration: 0 } : undefined}
                  className={styles.cell}
                >
                  <button
                    ref={(el) => {
                      buttonRefs.current[i] = el;
                    }}
                    type="button"
                    className={
                      active ? `${styles.qBtn} ${styles.qBtnActive}` : styles.qBtn
                    }
                    aria-pressed={active}
                    onClick={() => select(i)}
                  >
                    <span className={styles.qIndex} aria-hidden="true">
                      {num}
                    </span>
                    <span className={styles.qText}>{faq.q}</span>
                  </button>
                </motion.div>
              );
            })}
          </div>
        </motion.div>

        {/* status line */}
        <div className={styles.statusLine} role="status">
          <span className={`${styles.statusDot} ${statusDotClass}`} aria-hidden="true" />
          <span className={styles.statusText}>{statusText}</span>
        </div>
      </motion.div>

      <p className={styles.caption}>clique em uma pergunta para consultar</p>
    </div>
  );
}
