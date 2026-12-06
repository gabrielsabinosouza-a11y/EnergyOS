"use client";

import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
export { TiltCard } from "@/components/ui/tilt-card";

export function GlassCard({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return <div {...props} className={`prime-glass-card ${className}`}>{children}</div>;
}

export function LedButton({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={`prime-led-button ${className}`} />;
}

export function GlowBar({ value, label }: { value: number; label: string }) {
  const progress = Math.max(0, Math.min(100, value));
  return (
    <div className="prime-glow-bar">
      <div className="prime-glow-bar-label"><span>{label}</span><strong>{progress}%</strong></div>
      <div
        className="prime-glow-bar-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <span style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}

export function ParallaxLayer({
  speed,
  className = "",
}: {
  speed: "slow" | "medium" | "fast";
  className?: string;
}) {
  return <div aria-hidden="true" data-parallax-speed={speed} className={`prime-parallax-layer ${className}`} />;
}
