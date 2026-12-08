"use client";

import { useRef, type CSSProperties, type MouseEvent } from "react";

/**
 * Flat card wrapper — kept under its historical name/API for callers, but
 * cards no longer tilt: no 3D rotation, mouse-follow movement or
 * layout-shifting transform is applied, on hover or otherwise.
 * Hover feedback lives in CSS (border/glow only, e.g. the Prime LED border).
 */
export function useTilt<T extends HTMLElement = HTMLDivElement>(_enabled = true) {
  void _enabled;
  const ref = useRef<T | null>(null);
  const style: CSSProperties = {};

  const onMouseMove = (_e: MouseEvent<T>) => { void _e; };
  const onMouseLeave = () => {};

  return { ref, style, onMouseMove, onMouseLeave };
}

/** Wrapper component version of useTilt for non-interactive cards. Flat. */
export function TiltCard({
  children,
  className,
  style,
  enabled = true,
}: {
  children: React.ReactNode;
  className?: string;
  style?: CSSProperties;
  enabled?: boolean;
}) {
  void enabled;
  const { ref } = useTilt<HTMLDivElement>(enabled);
  return (
    <div
      ref={ref}
      className={`prime-tilt-card ${className ?? ""}`}
      style={style}
    >
      {children}
    </div>
  );
}
