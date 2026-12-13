"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Play, Sparkles } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

const VIDEO_SRC = "/ads/premium.mp4";
const VIDEO_TIMEOUT_MS = 8_000;

export function FocusPostAdModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion() ?? false;
  const dialogId = useId().replace(/:/g, "");
  const dialogRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCloseRef = useRef(onClose);
  const closeStartedRef = useRef(false);
  const loadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tabVisible, setTabVisible] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "visible",
  );
  const [needsTap, setNeedsTap] = useState(false);
  const [progress, setProgress] = useState({ fraction: 0, secondsRemaining: null as number | null });

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const clearLoadTimeout = useCallback(() => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = null;
  }, []);

  const clearStallTimeout = useCallback(() => {
    if (stallTimeoutRef.current) clearTimeout(stallTimeoutRef.current);
    stallTimeoutRef.current = null;
  }, []);

  const close = useCallback(() => {
    if (closeStartedRef.current) return;
    closeStartedRef.current = true;
    videoRef.current?.pause();
    clearLoadTimeout();
    clearStallTimeout();
    onCloseRef.current();
  }, [clearLoadTimeout, clearStallTimeout]);

  const attemptPlayback = useCallback(async () => {
    const video = videoRef.current;
    if (!video || document.visibilityState !== "visible" || closeStartedRef.current) return;

    try {
      await video.play();
      setNeedsTap(false);
    } catch {
      setNeedsTap(true);
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    closeStartedRef.current = false;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const focusFrame = requestAnimationFrame(() => {
      dialogRef.current?.focus();
      setTabVisible(document.visibilityState === "visible");
    });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    function onVisibilityChange() {
      const visible = document.visibilityState === "visible";
      setTabVisible(visible);
      if (visible) return;
      videoRef.current?.pause();
      clearStallTimeout();
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("keydown", onKeyDown, true);

    return () => {
      cancelAnimationFrame(focusFrame);
      clearLoadTimeout();
      clearStallTimeout();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open, clearLoadTimeout, clearStallTimeout]);

  useEffect(() => {
    if (!open || !tabVisible || closeStartedRef.current) return;
    clearLoadTimeout();
    loadTimeoutRef.current = setTimeout(close, VIDEO_TIMEOUT_MS);
    void attemptPlayback();
    return clearLoadTimeout;
  }, [open, tabVisible, attemptPlayback, close, clearLoadTimeout]);

  function updateProgress() {
    const video = videoRef.current;
    if (!video) return;
    clearStallTimeout();
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    setProgress({
      fraction: Math.min(1, Math.max(0, video.currentTime / duration)),
      secondsRemaining: Math.max(0, Math.ceil(duration - video.currentTime)),
    });
  }

  function startStallTimeout() {
    if (document.visibilityState !== "visible" || videoRef.current?.paused || closeStartedRef.current) return;
    clearStallTimeout();
    stallTimeoutRef.current = setTimeout(close, VIDEO_TIMEOUT_MS);
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[999] flex items-center justify-center overflow-y-auto bg-[#090513]/90 px-4 py-4 pb-[calc(6rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:py-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.22, ease: "easeOut" }}
        >
          <motion.section
            ref={dialogRef}
            id={dialogId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${dialogId}-title`}
            aria-describedby={`${dialogId}-description`}
            tabIndex={-1}
            className="relative my-auto w-full max-w-3xl overflow-hidden rounded-[26px] border border-violet-300/20 bg-[linear-gradient(145deg,rgba(40,24,70,.97),rgba(17,12,37,.98))] p-4 shadow-[0_28px_90px_-22px_rgba(4,2,14,.9),0_0_70px_-24px_rgba(139,92,246,.75),inset_0_1px_0_rgba(255,255,255,.1)] outline-none sm:p-7"
            initial={{ opacity: 0, scale: reducedMotion ? 1 : 0.94, y: reducedMotion ? 0 : 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: reducedMotion ? 1 : 0.97, y: reducedMotion ? 0 : 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          >
            <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-violet-500/20 blur-3xl" />
            <div className="relative z-10">
              <div className="mb-4 text-center sm:mb-5">
                <span className="mb-2 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.2em] text-[#ff7778]">
                  <Sparkles size={13} aria-hidden="true" />
                  {t("dashboard.focusAdEyebrow", "A quick moment")}
                </span>
                <h2 id={`${dialogId}-title`} className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                  {t("dashboard.focusAdTitle", "Your focus session is complete")}
                </h2>
                <p id={`${dialogId}-description`} className="mt-1.5 text-sm text-violet-100/70">
                  {t("dashboard.focusAdDescription", "Enjoy this short message, then keep growing with EnergyOS.")}
                </p>
              </div>

              <div className="overflow-hidden rounded-2xl border border-white/10 bg-black shadow-[0_0_36px_rgba(255,93,97,.12)]">
                <video
                  ref={videoRef}
                  src={tabVisible ? VIDEO_SRC : undefined}
                  autoPlay
                  playsInline
                  preload={tabVisible ? "auto" : "none"}
                  aria-label={t("dashboard.focusAdVideoAria", "Premium advertisement")}
                  className="aspect-video w-full bg-black object-contain"
                  onLoadedMetadata={() => {
                    clearLoadTimeout();
                    updateProgress();
                  }}
                  onCanPlay={clearLoadTimeout}
                  onPlaying={() => {
                    clearLoadTimeout();
                    clearStallTimeout();
                    setNeedsTap(false);
                  }}
                  onTimeUpdate={updateProgress}
                  onWaiting={startStallTimeout}
                  onStalled={startStallTimeout}
                  onError={close}
                  onEnded={close}
                />
              </div>

              <div className="mt-3 flex items-center gap-3">
                <div
                  role="progressbar"
                  aria-label={t("dashboard.focusAdProgress", "Advertisement progress")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress.fraction * 100)}
                  className="h-1 flex-1 overflow-hidden rounded-full bg-white/10"
                >
                  <div
                    className="h-full rounded-full bg-[#ff6268] shadow-[0_0_10px_rgba(255,98,104,.7)]"
                    style={{
                      width: `${progress.fraction * 100}%`,
                      transition: reducedMotion ? "none" : "width 180ms linear",
                    }}
                  />
                </div>
                <span aria-live="polite" className="min-w-[5.5rem] text-right text-xs tabular-nums text-violet-100/70">
                  {t("dashboard.focusAdSecondsRemaining", "{seconds}s remaining").replace(
                    "{seconds}",
                    progress.secondsRemaining === null ? "…" : String(progress.secondsRemaining),
                  )}
                </span>
              </div>

              <div className="mt-5 flex flex-col gap-2 sm:mt-6 sm:flex-row">
                {needsTap && (
                  <button
                    type="button"
                    onClick={() => void attemptPlayback()}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/[.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff7778] active:scale-[.98]"
                  >
                    <Play size={16} fill="currentColor" aria-hidden="true" />
                    {t("dashboard.focusAdTapToPlay", "Tap to play")}
                  </button>
                )}
                <Link
                  href="/premium"
                  onClick={close}
                  className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl bg-gradient-to-r from-[#ff6268] to-[#f0476a] px-5 py-3 text-sm font-bold text-white shadow-[0_0_24px_rgba(255,83,104,.28)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-[.98]"
                >
                  {t("dashboard.focusAdGetPremium", "Get Premium")}
                </Link>
              </div>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
