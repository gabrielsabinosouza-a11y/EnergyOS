"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { AlertCircle, Check, Clock3, Loader2, Moon, X, Zap } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { normalizeSettingsTime, sleepDurationMinutes } from "@/lib/settings-time";

export type TimePickerKind = "sleep" | "focus";
type SaveState = "saving" | "saved" | "error";

const ITEM_HEIGHT = 44;
const VISIBLE_RADIUS = 4;

const pad = (n: number) => String(n).padStart(2, "0");
const mod = (n: number, count: number) => ((n % count) + count) % count;
/** Signed shortest distance from `from` to `to` on a wrap-around dial. */
const signedDelta = (to: number, from: number, count: number) => mod(to - from + count / 2, count) - count / 2;

function formatSleepSummary(template: string, totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return template
    .replace("{hours}", String(hours))
    .replace("{minutes}", minutes ? ` ${minutes}min` : "");
}

function SaveIndicator({ state }: { state?: SaveState }) {
  const { t } = useLanguage();
  const label =
    state === "saving"
      ? t("settings.language.saving", "Salvando…")
      : state === "error"
        ? t("settings.language.error", "Falha ao salvar")
        : state === "saved"
          ? t("settings.language.saved", "Salvo ✓")
          : "";
  return (
    <span className={`settings-save-status ${state ?? ""}`} aria-live="polite">
      {state === "saving" && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
      {state === "saved" && <Check size={12} aria-hidden="true" />}
      {label}
    </span>
  );
}

/**
 * 3D scroll wheel for one dial (hours 0–23 or minutes 0–59).
 * Driven by an unbounded float target rendered through a spring MotionValue,
 * so the fractional position feeds each item's rotateX/translateZ/opacity.
 * Supports mouse wheel, pointer drag (with momentum + snap), click-to-select,
 * touch (via pointer events) and keyboard (spinbutton semantics).
 */
function TimeWheel({
  label,
  value,
  count,
  reducedMotion,
  onChange,
}: {
  label: string;
  value: number;
  count: number;
  reducedMotion: boolean;
  onChange: (value: number) => void;
}) {
  const motionValue = useMotionValue(value);
  const spring = useSpring(motionValue, { stiffness: 320, damping: 34, mass: 0.6 });
  const [display, setDisplay] = useState(value);
  const targetRef = useRef(value);
  const lastRoundedRef = useRef(value);
  const snapTimerRef = useRef<number | undefined>(undefined);
  const dragRef = useRef<{ pointerId: number; startY: number; startTarget: number; lastY: number; lastTime: number; velocity: number } | null>(null);

  // Keep the unbounded target in sync when the value changes from outside.
  useEffect(() => {
    const delta = signedDelta(value, mod(Math.round(targetRef.current), count), count);
    if (delta !== 0 && !dragRef.current) {
      targetRef.current = Math.round(targetRef.current) + delta;
      motionValue.set(targetRef.current);
      if (reducedMotion) setDisplay(targetRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    const unsubscribe = spring.on("change", (latest) => {
      setDisplay(latest);
      const rounded = mod(Math.round(latest), count);
      if (rounded !== lastRoundedRef.current) {
        lastRoundedRef.current = rounded;
        onChange(rounded);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  useEffect(() => () => window.clearTimeout(snapTimerRef.current), []);

  const scheduleSnap = useCallback(() => {
    window.clearTimeout(snapTimerRef.current);
    snapTimerRef.current = window.setTimeout(() => {
      targetRef.current = Math.round(targetRef.current);
      motionValue.set(targetRef.current);
      if (reducedMotion) setDisplay(targetRef.current);
    }, 140);
  }, [motionValue, reducedMotion]);

  const moveBy = useCallback(
    (amount: number) => {
      targetRef.current += amount;
      motionValue.set(targetRef.current);
      if (reducedMotion) setDisplay(targetRef.current);
    },
    [motionValue, reducedMotion],
  );

  // Mouse wheel needs a non-passive listener so the page behind doesn't scroll.
  const wheelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = wheelRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const scale = event.deltaMode === 1 ? ITEM_HEIGHT : 1;
      moveBy((event.deltaY * scale) / ITEM_HEIGHT);
      scheduleSnap();
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [moveBy, scheduleSnap]);

  const selected = mod(Math.round(display), count);

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTarget: targetRef.current,
      lastY: event.clientY,
      lastTime: performance.now(),
      velocity: 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const now = performance.now();
    const dy = drag.startY - event.clientY;
    targetRef.current = drag.startTarget + dy / ITEM_HEIGHT;
    motionValue.set(targetRef.current);
    if (reducedMotion) setDisplay(targetRef.current);
    const dt = now - drag.lastTime;
    if (dt > 0) drag.velocity = ((drag.lastY - event.clientY) / dt) * 16;
    drag.lastY = event.clientY;
    drag.lastTime = now;
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    // Momentum carried by the flick, then settle on the nearest item.
    targetRef.current += (drag.velocity / ITEM_HEIGHT) * 6;
    targetRef.current = Math.round(targetRef.current);
    motionValue.set(targetRef.current);
    if (reducedMotion) setDisplay(targetRef.current);
  }

  function handleItemClick(item: number) {
    const base = Math.round(targetRef.current);
    targetRef.current = base + signedDelta(item, mod(base, count), count);
    motionValue.set(targetRef.current);
    if (reducedMotion) setDisplay(targetRef.current);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step =
      event.key === "ArrowUp" || event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowDown" || event.key === "ArrowLeft"
          ? -1
          : event.key === "PageUp"
            ? 6
            : event.key === "PageDown"
              ? -6
              : null;
    if (step !== null) {
      event.preventDefault();
      targetRef.current = Math.round(targetRef.current) + step;
    } else if (event.key === "Home") {
      event.preventDefault();
      targetRef.current = Math.round(targetRef.current) + signedDelta(0, selected, count);
    } else if (event.key === "End") {
      event.preventDefault();
      targetRef.current = Math.round(targetRef.current) + signedDelta(count - 1, selected, count);
    } else {
      return;
    }
    motionValue.set(targetRef.current);
    if (reducedMotion) setDisplay(targetRef.current);
  }

  const center = Math.round(display);
  const items = Array.from({ length: VISIBLE_RADIUS * 2 + 1 }, (_, i) => {
    const item = center - VISIBLE_RADIUS + i;
    const delta = item - display;
    return { value: mod(item, count), delta };
  });

  return (
    <div
      ref={wheelRef}
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={count - 1}
      aria-valuenow={selected}
      aria-valuetext={pad(selected)}
      aria-orientation="vertical"
      className="time-wheel"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <span className="time-wheel-band" aria-hidden="true" />
      {items.map(({ value: itemValue, delta }) => {
        const distance = Math.abs(delta);
        const style: React.CSSProperties = {
          transform: `translateY(${delta * ITEM_HEIGHT}px) rotateX(${-delta * 26}deg) translateZ(${-distance * 16}px) scale(${Math.max(0.72, 1 - distance * 0.09)})`,
          opacity: Math.max(0, 1 - distance * 0.28),
          zIndex: Math.round(100 - distance * 10),
        };
        return (
          <button
            key={`${itemValue}-${Math.round(delta * 10)}`}
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className={`time-wheel-item${itemValue === selected ? " is-selected" : ""}`}
            style={style}
            onClick={() => handleItemClick(itemValue)}
          >
            {pad(itemValue)}
          </button>
        );
      })}
      <span className="sr-only">{`${label}: ${pad(selected)}`}</span>
    </div>
  );
}

function AnimatedDigits({ text, reducedMotion }: { text: string; reducedMotion: boolean }) {
  if (reducedMotion) return <>{text}</>;
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={text}
        className="time-modal-digit"
        initial={{ y: 14, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: -14, opacity: 0 }}
        transition={{ type: "spring", stiffness: 520, damping: 34 }}
      >
        {text}
      </motion.span>
    </AnimatePresence>
  );
}

function TimePickerModal({
  kind,
  label,
  initialValue,
  otherTime,
  reducedMotion,
  onClose,
  onSave,
}: {
  kind: TimePickerKind;
  label: string;
  initialValue: string;
  otherTime: string;
  reducedMotion: boolean;
  onClose: () => void;
  onSave: (value: string) => Promise<boolean>;
}) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const hourWheelWrapRef = useRef<HTMLDivElement>(null);
  const closeRef = useCallback(() => saved || saving, [saved, saving]);
  const closeRefRef = useRef(closeRef);
  closeRefRef.current = closeRef;

  const [draftHours, draftMinutes] = draft.split(":");
  const hourValue = Number(draftHours) || 0;
  const minuteValue = Number(draftMinutes) || 0;

  const sleepTime = kind === "sleep" ? draft : otherTime;
  const focusTime = kind === "focus" ? draft : otherTime;
  const sleepMinutes = sleepDurationMinutes(sleepTime, focusTime);
  const isSameTime = normalizeSettingsTime(sleepTime) === normalizeSettingsTime(focusTime);

  // Lock page scroll while the modal is mounted (including its exit animation).
  useEffect(() => {
    const html = document.documentElement;
    const previousOverflow = html.style.overflow;
    const previousPadding = html.style.paddingRight;
    const scrollbarWidth = window.innerWidth - html.clientWidth;
    html.style.overflow = "hidden";
    if (scrollbarWidth > 0) html.style.paddingRight = `${scrollbarWidth}px`;
    return () => {
      html.style.overflow = previousOverflow;
      html.style.paddingRight = previousPadding;
    };
  }, []);

  // Initial focus goes to the hour wheel; Tab cycles inside the card only.
  useEffect(() => {
    hourWheelWrapRef.current?.querySelector<HTMLElement>('[role="spinbutton"]')?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !closeRefRef.current()) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function handleCardKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusables = Array.from(
      cardRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [role="spinbutton"], [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null || el === document.activeElement);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function handleSave() {
    if (saving || saved) return;
    setSaveFailed(false);
    if (draft === initialValue) {
      onClose();
      return;
    }
    setSaving(true);
    let ok = false;
    try {
      ok = await onSave(draft);
    } catch {
      ok = false;
    }
    setSaving(false);
    if (!ok) {
      setSaveFailed(true);
      return;
    }
    setSaved(true);
    window.setTimeout(onClose, reducedMotion ? 60 : 700);
  }

  const Icon = kind === "sleep" ? Moon : Zap;
  const dialogLabel = `${t("settings.schedule.choosePrefix", "Escolher")} ${label.toLowerCase()}`;

  return (
    <div className="time-modal-root">
      <motion.div
        className="time-modal-overlay"
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.22 }}
        onClick={() => {
          if (!closeRefRef.current()) onClose();
        }}
      />
      <motion.div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
        className={`time-modal-card time-modal-card--${kind}`}
        onKeyDown={handleCardKeyDown}
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 28, rotateX: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 16, rotateX: 4 }}
        transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 26, mass: 0.9 }}
        style={{ transformPerspective: 1000 }}
      >
        <div className="time-modal-glow" aria-hidden="true" />
        <button
          type="button"
          className="time-modal-close"
          aria-label={t("common.close", "Fechar")}
          disabled={saving || saved}
          onClick={onClose}
        >
          <X size={17} aria-hidden="true" />
        </button>

        <header className="time-modal-header">
          <span className="time-modal-icon" aria-hidden="true">
            <Icon size={21} />
          </span>
          <div>
            <span className="time-modal-kicker">{t("settings.schedule.kicker", "SEU RITMO")}</span>
            <h3 className="time-modal-title">{label}</h3>
          </div>
        </header>

        <div className="time-modal-display" aria-hidden="true">
          <AnimatedDigits text={pad(hourValue)} reducedMotion={reducedMotion} />
          <motion.span
            className="time-modal-colon"
            animate={reducedMotion ? undefined : { opacity: [1, 0.35, 1] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          >
            :
          </motion.span>
          <AnimatedDigits text={pad(minuteValue)} reducedMotion={reducedMotion} />
        </div>

        <div className="time-modal-wheels">
          <div className="time-modal-wheel-group" ref={hourWheelWrapRef}>
            <span className="time-modal-wheel-label">{t("settings.schedule.hour", "Hora")}</span>
            <TimeWheel
              label={t("settings.schedule.hour", "Hora")}
              value={hourValue}
              count={24}
              reducedMotion={reducedMotion}
              onChange={(h) => setDraft((prev) => `${pad(h)}:${prev.split(":")[1] ?? "00"}`)}
            />
          </div>
          <span className="time-modal-wheel-separator" aria-hidden="true">:</span>
          <div className="time-modal-wheel-group">
            <span className="time-modal-wheel-label">{t("settings.schedule.minute", "Minuto")}</span>
            <TimeWheel
              label={t("settings.schedule.minute", "Minuto")}
              value={minuteValue}
              count={60}
              reducedMotion={reducedMotion}
              onChange={(m) => setDraft((prev) => `${prev.split(":")[0] ?? "00"}:${pad(m)}`)}
            />
          </div>
        </div>

        {isSameTime ? (
          <div className="time-modal-preview is-warning" role="status">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{t("settings.schedule.sameTimeWarning", "Os horários de sono e foco estão iguais. Ajuste um deles para calcular sua duração de descanso.")}</span>
          </div>
        ) : (
          <div className="time-modal-preview" role="status" aria-live="polite">
            <span className="time-modal-preview-icon" aria-hidden="true"><Moon size={15} /></span>
            <span>
              {sleepMinutes === null
                ? t("settings.schedule.setSleepTime", "Defina seus horários")
                : formatSleepSummary(t("settings.schedule.sleepSummary", "Você dorme {hours}h{minutes} por noite"), sleepMinutes)}
            </span>
          </div>
        )}

        {saveFailed && (
          <div className="time-modal-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{t("settings.schedule.saveFailed", "Não foi possível salvar este horário. Tente novamente.")}</span>
          </div>
        )}

        <div className="time-modal-actions">
          <motion.button
            type="button"
            className="time-modal-cancel"
            disabled={saving || saved}
            onClick={onClose}
            whileHover={reducedMotion ? undefined : { scale: 1.03 }}
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
          >
            {t("settings.schedule.cancel", "Cancelar")}
          </motion.button>
          <motion.button
            type="button"
            className={`time-modal-save${saved ? " is-saved" : ""}`}
            disabled={saving || saved}
            onClick={() => void handleSave()}
            whileHover={reducedMotion || saving || saved ? undefined : { scale: 1.03 }}
            whileTap={reducedMotion || saving || saved ? undefined : { scale: 0.96 }}
            aria-busy={saving}
          >
            {saving ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                {t("settings.schedule.savingTime", "Salvando…")}
              </>
            ) : saved ? (
              <motion.span
                className="time-modal-save-success"
                initial={reducedMotion ? false : { scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 520, damping: 18 }}
              >
                <Check size={17} aria-hidden="true" />
                {t("settings.schedule.savedTime", "Salvo")}
              </motion.span>
            ) : (
              t("settings.schedule.saveTime", "Salvar horário")
            )}
          </motion.button>
        </div>
      </motion.div>
    </div>
  );
}

export function TimeField({
  kind,
  label,
  value,
  status,
  otherTime,
  onSave,
}: {
  kind: TimePickerKind;
  label: string;
  value: string;
  status?: SaveState;
  /** The other schedule time (focus when editing sleep and vice-versa). */
  otherTime: string;
  onSave: (value: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion() ?? false;
  const { t } = useLanguage();
  const Icon = kind === "sleep" ? Moon : Zap;

  const closePicker = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  return (
    <div className="time-field">
      <div className="time-field-label">
        <label>{label}</label>
        <SaveIndicator state={status} />
      </div>
      <button
        type="button"
        ref={triggerRef}
        className="time-field-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${value}. ${t("settings.schedule.changeTime", "Alterar horário")}`}
        onClick={() => setOpen(true)}
      >
        <span className={`time-field-icon time-field-icon--${kind}`}>{<Icon size={16} />}</span>
        <span className="time-field-value">{value}</span>
        <span className="time-field-clock"><Clock3 size={20} aria-hidden="true" /></span>
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <TimePickerModal
                kind={kind}
                label={label}
                initialValue={normalizeSettingsTime(value) ?? value}
                otherTime={otherTime}
                reducedMotion={reduceMotion}
                onClose={closePicker}
                onSave={onSave}
              />
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
