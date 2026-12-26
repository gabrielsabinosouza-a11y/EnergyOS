"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { Volume2, VolumeX, X } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

const STALL_TIMEOUT_MS = 8_000;
const LOAD_TIMEOUT_MS = 8_000;

/**
 * Premium self-promo video modal. Rendered in a portal above everything.
 * The page behind is fully blocked (inert + scroll lock + focus trap) and the
 * ad can only be closed after the video ends — never mid-playback. Any
 * failure (error, stall, missing file) closes it so the pending action always
 * continues.
 */
export function PremiumAdModal({
  open,
  videoSrc,
  onClose,
}: {
  open: boolean;
  videoSrc: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion() ?? false;
  const dialogId = useId().replace(/:/g, "");
  const dialogRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  const onCloseRef = useRef(onClose);
  const closedRef = useRef(false);
  const loadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const [ended, setEnded] = useState(false);
  const [muted, setMuted] = useState(false);
  const [needsSoundTap, setNeedsSoundTap] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const clearTimers = useCallback(() => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    if (stallTimeoutRef.current) clearTimeout(stallTimeoutRef.current);
    loadTimeoutRef.current = null;
    stallTimeoutRef.current = null;
  }, []);

  const finish = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    clearTimers();
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    videoRef.current?.pause();
    onCloseRef.current();
  }, [clearTimers]);

  // ── Open/close lifecycle: scroll lock, inert page, focus trap, restore ──
  useEffect(() => {
    if (!open) return;
    closedRef.current = false;
    setEnded(false);
    setMuted(false);
    setNeedsSoundTap(false);

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const portalHost = document.getElementById("premium-ad-root");

    // Block the whole page: inert every body child except our portal host,
    // lock scroll, and trap Tab inside the dialog.
    const inerted: HTMLElement[] = [];
    for (const child of Array.from(document.body.children)) {
      if (child === portalHost || (child as HTMLElement).dataset?.premiumAd === "true") continue;
      const el = child as HTMLElement;
      if (el.tagName !== "SCRIPT" && el.tagName !== "STYLE") {
        el.setAttribute("inert", "");
        inerted.push(el);
      }
    }
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Escape is a no-op while the video plays — only allowed after "ended".
        if (!endedRef.current) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        finish();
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
      const video = videoRef.current;
      if (!video || endedRef.current || closedRef.current) return;
      if (document.visibilityState === "hidden") {
        video.pause();
        clearTimers();
      } else {
        void video.play().catch(() => setNeedsSoundTap(true));
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const focusFrame = requestAnimationFrame(() => dialogRef.current?.focus());

    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      for (const el of inerted) el.removeAttribute("inert");
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const endedRef = useRef(false);
  useEffect(() => { endedRef.current = ended; }, [ended]);

  // ── Playback: sound first, muted fallback, stall/load safety ──
  useEffect(() => {
    if (!open || ended) return;
    const video = videoRef.current;
    if (!video) return;

    clearTimers();
    loadTimeoutRef.current = setTimeout(finish, LOAD_TIMEOUT_MS);

    async function start() {
      const el = videoRef.current;
      if (!el || document.visibilityState !== "visible" || closedRef.current) return;
      try {
        el.muted = false;
        await el.play();
        setNeedsSoundTap(false);
      } catch {
        // Autoplay with sound blocked → muted playback + unmute button.
        try {
          el.muted = true;
          setMuted(true);
          await el.play();
          setNeedsSoundTap(false);
        } catch {
          setNeedsSoundTap(true);
        }
      }
    }
    void start();

    function armStall() {
      if (closedRef.current || endedRef.current) return;
      if (document.visibilityState !== "visible") return;
      if (videoRef.current?.paused) return;
      if (stallTimeoutRef.current) clearTimeout(stallTimeoutRef.current);
      stallTimeoutRef.current = setTimeout(finish, STALL_TIMEOUT_MS);
    }

    // Smooth ring: rAF reads real currentTime/duration — not a fixed timer.
    const CIRC = 2 * Math.PI * 15.5;
    function tick() {
      const el = videoRef.current;
      const ring = ringRef.current;
      if (el && ring && Number.isFinite(el.duration) && el.duration > 0) {
        const frac = Math.min(1, Math.max(0, el.currentTime / el.duration));
        ring.style.strokeDashoffset = String(CIRC * (1 - frac));
      }
      if (!endedRef.current && !closedRef.current) {
        rafRef.current = requestAnimationFrame(tick);
      }
    }
    rafRef.current = requestAnimationFrame(tick);

    const onWaiting = () => armStall();
    const onStalled = () => armStall();
    const onPlaying = () => {
      if (loadTimeoutRef.current) { clearTimeout(loadTimeoutRef.current); loadTimeoutRef.current = null; }
      if (stallTimeoutRef.current) { clearTimeout(stallTimeoutRef.current); stallTimeoutRef.current = null; }
    };
    const onTimeUpdate = onPlaying;
    const onLoadedData = onPlaying;
    const onEnded = () => {
      clearTimers();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setEnded(true);
    };
    const onError = finish;

    video.addEventListener("waiting", onWaiting);
    video.addEventListener("stalled", onStalled);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("loadeddata", onLoadedData);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);

    return () => {
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("stalled", onStalled);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("loadeddata", onLoadedData);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [open, ended, finish, clearTimers]);

  function toggleMute() {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }

  if (typeof document === "undefined") return null;

  const CIRC = 2 * Math.PI * 15.5;

  return createPortal(
    <div
      data-premium-ad="true"
      className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-[#070312]/85 px-4 py-4 backdrop-blur-md sm:py-6"
    >
      <section
        ref={dialogRef}
        id={dialogId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${dialogId}-title`}
        tabIndex={-1}
        className="relative my-auto w-full max-w-2xl overflow-hidden rounded-[24px] border border-violet-300/25 bg-[linear-gradient(150deg,rgba(46,26,84,.97),rgba(15,23,42,.98))] p-3 shadow-[0_30px_90px_-20px_rgba(2,0,12,.95),0_0_80px_-20px_rgba(56,189,248,.5),inset_0_1px_0_rgba(255,255,255,.1)] outline-none sm:p-5"
      >
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-violet-500/20 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />

        {/* Close affordance — top-right of the card */}
        <div className="absolute right-3 top-3 z-20">
          {!ended ? (
            // Progress ring synced to real playback — decorative, not clickable.
            <div
              className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/50 backdrop-blur-sm"
              role="progressbar"
              aria-label={t("premiumAd.progress", "Progresso do anúncio")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={0}
            >
              <svg viewBox="0 0 40 40" className="h-7 w-7 -rotate-90">
                <circle cx="20" cy="20" r="15.5" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="3" />
                <circle
                  ref={ringRef}
                  cx="20" cy="20" r="15.5" fill="none"
                  stroke="url(#premium-ad-ring)" strokeWidth="3" strokeLinecap="round"
                  strokeDasharray={CIRC}
                  strokeDashoffset={CIRC}
                />
                <defs>
                  <linearGradient id="premium-ad-ring" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#a78bfa" />
                    <stop offset="55%" stopColor="#60a5fa" />
                    <stop offset="100%" stopColor="#22d3ee" />
                  </linearGradient>
                </defs>
              </svg>
            </div>
          ) : (
            // "ended" fired: ring completed → morph into a real close button.
            <motion.button
              type="button"
              onClick={finish}
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 22 }}
              aria-label={t("premiumAd.close", "Fechar anúncio")}
              className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-sm transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <X size={18} />
            </motion.button>
          )}
        </div>

        <div className="relative z-10">
          <div className="mb-3 text-center">
            <span className="text-[10px] font-bold uppercase tracking-[.22em] text-[#ff7778]">
              {t("premiumAd.eyebrow", "EnergyOS Premium")}
            </span>
            <h2 id={`${dialogId}-title`} className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
              {t("premiumAd.title", "Leve seu foco ao próximo nível")}
            </h2>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-black">
            <video
              ref={videoRef}
              src={videoSrc}
              autoPlay
              playsInline
              preload="auto"
              aria-label={t("premiumAd.videoAria", "Anúncio do EnergyOS Premium")}
              className="aspect-video w-full bg-black object-contain"
            />
            {(muted || needsSoundTap) && !ended && (
              <button
                type="button"
                onClick={toggleMute}
                className="absolute bottom-3 right-3 grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-sm transition hover:bg-white/15"
                aria-label={muted ? t("premiumAd.unmute", "Ativar som") : t("premiumAd.mute", "Silenciar")}
              >
                {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
              </button>
            )}
            {needsSoundTap && !muted && (
              <button
                type="button"
                onClick={() => {
                  const el = videoRef.current;
                  if (!el) return;
                  void el.play().then(() => setNeedsSoundTap(false)).catch(() => {});
                }}
                className="absolute inset-x-3 bottom-3 mx-auto inline-flex w-fit items-center gap-2 rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold text-white backdrop-blur-sm"
              >
                <Volume2 size={14} /> {t("premiumAd.tapToPlay", "Toque para reproduzir com som")}
              </button>
            )}
          </div>

          <div className="mt-4 flex flex-col items-center gap-2 sm:flex-row sm:justify-center">
            {ended ? (
              <>
                <Link
                  href="/premium"
                  onClick={finish}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 px-5 py-2.5 text-sm font-bold text-white shadow-[0_0_28px_rgba(139,92,246,.4)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-[.98] sm:flex-none sm:px-8"
                >
                  {t("premiumAd.getPremium", "Conhecer o Premium")}
                </Link>
                <button
                  type="button"
                  onClick={finish}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/15 bg-white/[.06] px-5 py-2.5 text-sm font-semibold text-white/85 transition hover:bg-white/[.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 sm:flex-none"
                >
                  {t("premiumAd.continue", "Continuar")}
                </button>
              </>
            ) : (
              <p className="text-center text-[11px] text-violet-100/50">
                {t("premiumAd.waiting", "O anúncio termina em instantes…")}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
