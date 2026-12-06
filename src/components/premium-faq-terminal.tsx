"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { TerminalWindow, type TerminalTab } from "./terminal-window";
import styles from "./premium-faq-terminal.module.css";

type Faq = { q: string; a: string };

const BANNER_LINE_1 = "EnergyOS Premium Assistant [Versão 1.0]";
const BANNER_LINE_2 = "(c) 2026 EnergyOS. Todos os direitos reservados.";
const PROMPT = "PS C:\\EnergyOS\\Premium>";
const HINT = "Escolha uma pergunta abaixo para consultar:";
const BOOT_TOTAL = BANNER_LINE_1.length + BANNER_LINE_2.length;
const BOOT_STEP_MS = 12; // ~600ms total for both lines
const ANSWER_MAX_MS = 800;
const ANSWER_CHAR_MS = 20;

/** Which questions belong to each category tab (matched on the question text). */
const MATCHERS: Record<string, RegExp> = {
  assinatura: /assin|términ|termin/,
  pagamento: /pagamento|reembolso/,
  cancelamento: /cancelar|ajuda/,
};

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

export function PremiumFaqTerminal({ faqs }: { faqs: Faq[] }) {
  const reduced = useReducedMotion() ?? false;
  const stageRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const inView = useInView(stageRef, { once: true, margin: "-60px" });

  const [bootCount, setBootCount] = useState(0);
  const [bootDone, setBootDone] = useState(false);
  const [activeTab, setActiveTab] = useState("geral");
  const [openNum, setOpenNum] = useState<string | null>(null);
  const [typedChars, setTypedChars] = useState(0);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const bootStarted = useRef(false);
  const typing = useRef<{ num: string; len: number } | null>(null);
  const bootTyping = useRef(false);

  const clearTimers = useCallback(() => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  /* ── FAQ category tabs ──────────────────────────────────── */
  const tabs: TerminalTab[] = [
    { id: "geral", label: "EnergyOS Premium Assistant" },
    { id: "assinatura", label: "Assinatura" },
    { id: "pagamento", label: "Pagamento" },
    { id: "cancelamento", label: "Cancelamento" },
  ];
  const visibleIndexes =
    activeTab === "geral"
      ? faqs.map((_, i) => i)
      : faqs
          .map((f, i) => ({ f, i }))
          .filter(({ f }) => MATCHERS[activeTab]?.test(f.q.toLowerCase()))
          .map(({ i }) => i);

  /* ── Boot: type the banner quickly, then show the prompt ── */
  useEffect(() => {
    if (!inView || bootStarted.current) return;
    bootStarted.current = true;
    if (reduced) return; // derived render state shows everything instantly
    bootTyping.current = true;
    let i = 0;
    const step = () => {
      i += 1;
      setBootCount(Math.min(i, BOOT_TOTAL));
      if (i < BOOT_TOTAL) {
        timers.current.push(setTimeout(step, BOOT_STEP_MS));
      } else {
        bootTyping.current = false;
        setBootDone(true);
      }
    };
    timers.current.push(setTimeout(step, 250));
  }, [inView, reduced]);

  const finishBoot = useCallback(() => {
    if (!bootTyping.current) return;
    clearTimers();
    bootTyping.current = false;
    setBootCount(BOOT_TOTAL);
    setBootDone(true);
  }, [clearTimers]);

  /* ── Open/close a question ──────────────────────────────── */
  const finishTyping = useCallback(() => {
    const t = typing.current;
    if (!t) return;
    clearTimers();
    typing.current = null;
    setTypedChars(t.len);
  }, [clearTimers]);

  const toggle = useCallback(
    (index: number) => {
      if (index < 0 || index >= faqs.length) return;
      const num = pad2(index + 1);
      if (typing.current?.num === num) {
        finishTyping(); // second click skips the animation
        return;
      }
      clearTimers();
      typing.current = null;
      if (openNum === num) {
        setOpenNum(null);
        return;
      }
      setOpenNum(num);
      const len = faqs[index].a.length;
      if (reduced) {
        setTypedChars(len);
        return;
      }
      setTypedChars(0);
      typing.current = { num, len };
      const delay = Math.min(ANSWER_CHAR_MS, ANSWER_MAX_MS / Math.max(len, 1));
      let i = 0;
      const step = () => {
        i += 1;
        const n = Math.min(i, len);
        setTypedChars(n);
        if (n < len && typing.current?.num === num) {
          timers.current.push(setTimeout(step, delay));
        } else {
          typing.current = null;
        }
      };
      timers.current.push(setTimeout(step, 160));
    },
    [faqs, openNum, reduced, clearTimers, finishTyping],
  );

  /* ── Click on empty console area: skip animations ───────── */
  const handleConsoleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) return;
    if (bootTyping.current) {
      finishBoot();
      return;
    }
    finishTyping();
  };

  /* ── Auto-scroll to keep the open answer visible ────────── */
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !openNum) return;
    const btn = el.querySelector<HTMLButtonElement>(
      `[data-faq-num="${openNum}"]`,
    );
    btn?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [openNum, typedChars, reduced]);

  /* ── Derived render state ───────────────────────────────── */
  const bootDoneShown = bootDone || (reduced && inView);
  const bootCountShown = bootDoneShown ? BOOT_TOTAL : bootCount;
  const banner1 = BANNER_LINE_1.slice(0, Math.min(bootCountShown, BANNER_LINE_1.length));
  const banner2 = BANNER_LINE_2.slice(
    0,
    Math.max(0, bootCountShown - BANNER_LINE_1.length),
  );
  const bootCursorOn1 = !bootDoneShown && bootCountShown <= BANNER_LINE_1.length;
  const bootCursorOn2 = !bootDoneShown && bootCountShown > BANNER_LINE_1.length;

  /* ── Esc closes the open answer ─────────────────────────── */
  useEffect(() => {
    if (!openNum) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      clearTimers();
      typing.current = null;
      setOpenNum(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openNum, clearTimers]);

  return (
    <motion.div
      ref={stageRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={reduced ? { duration: 0 } : { duration: 0.5, ease: "easeOut" }}
    >
      <TerminalWindow
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(id) => {
          setActiveTab(id);
          clearTimers();
          typing.current = null;
          setOpenNum(null);
        }}
        tablistLabel="Categorias de perguntas frequentes"
      >
        <div
          ref={bodyRef}
          className={styles.body}
          onClick={handleConsoleClick}
          role="log"
          aria-live="polite"
          aria-label="Console do assistente EnergyOS Premium"
        >
          <p className={styles.banner} aria-hidden="true">
            {banner1}
            {bootCursorOn1 && <span className={styles.cursor} />}
          </p>
          <p className={styles.banner} aria-hidden="true">
            {banner2}
            {bootCursorOn2 && <span className={styles.cursor} />}
          </p>
          <span className={styles.srOnly}>
            {BANNER_LINE_1}. {BANNER_LINE_2}.
          </span>

          <p className={styles.promptLine} aria-hidden="true">
            <span className={styles.prompt}>{PROMPT}</span>
            {bootDoneShown && <span className={styles.cursor} />}
          </p>

          {bootDoneShown && (
            <>
              <p className={styles.hint}>{HINT}</p>
              <div className={styles.faqList}>
                {visibleIndexes.map((index) => {
                  const faq = faqs[index];
                  const num = pad2(index + 1);
                  const open = openNum === num;
                  const answerId = `faq-answer-${num}`;
                  return (
                    <div key={num} className={styles.faqItem}>
                      <button
                        data-faq-num={num}
                        type="button"
                        className={
                          open ? `${styles.faqBtn} ${styles.faqBtnOpen}` : styles.faqBtn
                        }
                        aria-expanded={open}
                        aria-controls={answerId}
                        onClick={() => toggle(index)}
                      >
                        <span className={styles.faqMarker} aria-hidden="true">
                          {open ? ">" : " "}
                        </span>
                        <span className={styles.faqNum} aria-hidden="true">
                          {num}
                        </span>
                        <span className={styles.faqQ}>{faq.q}</span>
                      </button>
                      {open && (
                        <div id={answerId} className={styles.answerWrap}>
                          <p className={styles.answer} aria-hidden="true">
                            {faq.a.slice(0, typedChars)}
                            {typedChars < faq.a.length && (
                              <span className={styles.cursor} />
                            )}
                          </p>
                          <span className={styles.srOnly}>{faq.a}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className={styles.footerLine}>
                Reembolso: consulte a política apresentada pela Kiwify no checkout.
              </p>
            </>
          )}
        </div>
      </TerminalWindow>

      <p className={styles.caption}>
        clique em uma pergunta para consultar · Esc fecha a resposta aberta
      </p>
    </motion.div>
  );
}
