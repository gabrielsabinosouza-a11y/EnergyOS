"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";

/**
 * Premium EnergyOS loading screen.
 * - 3-layer parallax starfield on a single canvas (cheap: one rAF loop).
 * - Rotating conic-gradient arc + glow around the centered logo.
 * - Glitch/scramble init text + cycling status messages (indeterminate —
 *   never fakes progress).
 * - Respects prefers-reduced-motion (static stars, no scramble), cleans up
 *   all listeners/frames, pauses when the tab is hidden.
 */

const STAR_COLORS = ["#ffffff", "#93c5fd", "#38bdf8"];
const MESSAGES = [
  "INITIALIZING SYSTEM",
  "LOADING ENVIRONMENT",
  "SYNCHRONIZING DATA",
  "PREPARING WORKSPACE",
  "ENERGYOS READY",
];
const GLITCH_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+-/=<>";

interface Star { x: number; y: number; r: number; layer: number; tw: number }

function seedStars(w: number, h: number, dpr: number, mobile: boolean): Star[] {
  const stars: Star[] = [];
  const count = Math.round(((w * h) / (mobile ? 9000 : 6500)) * dpr);
  for (let i = 0; i < count; i++) {
    const layer = i % 3; // 0 small, 1 medium, 2 large
    stars.push({
      x: Math.random() * w,
      y: Math.random() * h,
      r: (layer + 1) * (0.6 + Math.random() * 0.9) * dpr,
      layer,
      tw: Math.random() * Math.PI * 2,
    });
  }
  return stars;
}

function LoadingScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [message, setMessage] = useState(MESSAGES[0]);
  const [glitchText, setGlitchText] = useState(MESSAGES[0]);

  /* ── Starfield canvas: drift + mouse parallax + twinkle ─────────── */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
    let stars: Star[] = [];
    let raf = 0;
    let running = true;
    const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = seedStars(w, h, dpr, mobile);
      if (reduced) draw(0);
    };

    const draw = (t: number) => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;
      const px = (mouse.x - 0.5) * 18, py = (mouse.y - 0.5) * 18;
      for (const s of stars) {
        const depth = (s.layer + 1) / 3; // larger layer = slower parallax
        const driftY = reduced ? 0 : ((t / 1000) * (2 + s.layer) + s.y) % (h + 20) - 10;
        const x = s.x + px * depth * 0.4;
        const y = (driftY + py * depth * 0.4 + h) % h;
        const alpha = reduced ? 0.75 : 0.35 + 0.45 * Math.abs(Math.sin(t / 900 + s.tw));
        ctx.globalAlpha = alpha * (0.4 + s.layer * 0.3);
        ctx.fillStyle = STAR_COLORS[s.layer % STAR_COLORS.length];
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const loop = (t: number) => {
      if (!running) return;
      if (document.visibilityState === "visible") draw(t);
      raf = requestAnimationFrame(loop);
    };

    resize();
    window.addEventListener("resize", resize);
    if (!mobile && !reduced) {
      const onMove = (e: MouseEvent) => {
        mouse.tx = e.clientX / window.innerWidth;
        mouse.ty = e.clientY / window.innerHeight;
      };
      window.addEventListener("mousemove", onMove, { passive: true });
      var cleanupMove = () => window.removeEventListener("mousemove", onMove);
    }
    raf = requestAnimationFrame(loop);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      if (typeof cleanupMove === "function") cleanupMove();
    };
  }, []);

  /* ── Cycling status messages ────────────────────────────────────── */
  useEffect(() => {
    let i = 0;
    const id = setInterval(() => {
      i = (i + 1) % MESSAGES.length;
      setMessage(MESSAGES[i]);
    }, 2600);
    return () => clearInterval(id);
  }, []);

  /* ── Glitch scramble for the init text ──────────────────────────── */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setGlitchText(message);
      return;
    }
    const target = message;
    let frame = 0;
    const total = 18;
    const id = setInterval(() => {
      frame++;
      const resolved = Math.floor((frame / total) * target.length);
      setGlitchText(
        target.split("").map((ch, i) =>
          i < resolved || ch === " " ? ch : GLITCH_CHARS[Math.floor(Math.random() * GLITCH_CHARS.length)],
        ).join(""),
      );
      if (frame >= total) {
        clearInterval(id);
        setGlitchText(target);
      }
    }, 40);
    return () => clearInterval(id);
  }, [message]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden"
      style={{ background: "radial-gradient(ellipse at 50% 40%, #0e1b35 0%, #080d18 55%, #05070d 100%)" }}
      role="status"
      aria-live="polite"
      aria-label="Carregando o EnergyOS"
    >
      {/* atmospheric glow behind the loader */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[70vmin] w-[70vmin] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(37,99,235,.22) 0%, rgba(56,189,248,.10) 40%, transparent 70%)" }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />

      <div className="relative flex flex-col items-center gap-7 px-6">
        {/* rotating arc loader + centered logo */}
        <div className="relative h-40 w-40 sm:h-48 sm:w-48" aria-hidden>
          {/* outer ring */}
          <div className="absolute inset-0 rounded-full border border-white/[.08]" />
          {/* rotating conic arc */}
          <div
            className="absolute inset-0 animate-[loading-spin_1.4s_linear_infinite] rounded-full"
            style={{
              background:
                "conic-gradient(from 0deg, transparent 0%, rgba(56,189,248,.05) 10%, rgba(56,189,248,.9) 32%, rgba(37,99,235,.9) 45%, transparent 60%)",
              WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px))",
              mask: "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px))",
              filter: "drop-shadow(0 0 6px rgba(56,189,248,.8))",
            }}
          />
          {/* counter-rotating inner arc for depth */}
          <div
            className="absolute inset-[14%] animate-[loading-spin_2.6s_linear_infinite_reverse] rounded-full"
            style={{
              background: "conic-gradient(from 180deg, transparent 0%, rgba(37,99,235,.55) 30%, transparent 55%)",
              WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))",
              mask: "radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))",
            }}
          />
          {/* logo — stationary focal point */}
          <div className="absolute inset-0 grid place-items-center">
            <Image
              src="/loading/loading.png"
              alt="EnergyOS"
              width={72}
              height={72}
              className="h-[72px] w-[72px] object-contain sm:h-20 sm:w-20"
              style={{ filter: "drop-shadow(0 0 18px rgba(56,189,248,.55))" }}
              priority
            />
          </div>
        </div>

        {/* glitch init text */}
        <p
          className="font-mono text-[11px] font-medium tracking-[.3em] text-[#38bdf8] sm:text-xs"
          style={{ textShadow: "0 0 12px rgba(56,189,248,.6), 0 0 4px rgba(37,99,235,.8)" }}
          aria-hidden
        >
          {glitchText}
        </p>
        {/* status message (real state, indeterminate) */}
        <p className="text-[10px] uppercase tracking-[.25em] text-slate-400">{message}</p>
      </div>
    </div>
  );
}

export default LoadingScreen;
