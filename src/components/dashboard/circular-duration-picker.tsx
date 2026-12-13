"use client";

import { useRef, useCallback, useEffect, useState, useId } from "react";
import { useLanguage } from "@/lib/language-context";
import {
  FOCUS_DURATION_IDLE_LABEL,
  FOCUS_DURATION_MAX_MINUTES,
  FOCUS_DURATION_MIN_MINUTES,
  FOCUS_DURATION_SNAP_MINUTES,
  focusDurationProgress,
  formatCountdownMmSs,
} from "@/lib/focus-duration";

interface CircularDurationPickerProps {
  value: number;
  onChange: (minutes: number) => void;
  maxDurationMinutes?: number;
  snapIncrement?: number;
  minMinutes?: number;
  size?: number;
  disabled?: boolean;
  accentColor?: string;
  trackColor?: string;
  label?: string;
  centerContent?: React.ReactNode;
  progressOverride?: number;
  showTicks?: boolean;
  onCommit?: (minutes: number) => void;
}

function clampAndSnap(raw: number, min: number, max: number, snap: number): number {
  const snapped = min + Math.round((raw - min) / snap) * snap;
  return Math.max(min, Math.min(max, snapped));
}

export function CircularDurationPicker({
  value,
  onChange,
  maxDurationMinutes = FOCUS_DURATION_MAX_MINUTES,
  snapIncrement = FOCUS_DURATION_SNAP_MINUTES,
  minMinutes = FOCUS_DURATION_MIN_MINUTES,
  size = 220,
  disabled = false,
  accentColor = "var(--accent)",
  trackColor = "var(--border-subtle)",
  label,
  centerContent,
  progressOverride,
  showTicks = true,
  onCommit,
}: CircularDurationPickerProps) {
  const { t } = useLanguage();
  const effectiveMaxMinutes = Math.min(maxDurationMinutes, FOCUS_DURATION_MAX_MINUTES);
  const filterId = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const disabledRef = useRef(disabled);
  const valueRef = useRef(value);

  // Drag tracking state — deltas are accumulated against the last pointer
  // angle so small movements near the 0°/360° boundary never cause the
  // value to snap between min and max.
  const lastDragAngleRef = useRef(0);
  const runningValueRef = useRef(0);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const cx = size / 2;
  const cy = size / 2;
  const radius = (size - 16) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeWidth = 6;
  const handleRadius = 10;
  const safeValue = clampAndSnap(value, minMinutes, effectiveMaxMinutes, snapIncrement);

  const fraction = progressOverride === undefined
    ? focusDurationProgress(safeValue, minMinutes, effectiveMaxMinutes)
    : Math.max(0, Math.min(1, progressOverride));
  const arcLength = fraction * circumference;

  const handleAngleDeg = fraction * 360;
  const handleRad = ((handleAngleDeg - 90) * Math.PI) / 180;
  const handleX = cx + radius * Math.cos(handleRad);
  const handleY = cy + radius * Math.sin(handleRad);

  const computeAngleDegrees = useCallback(
    (clientX: number, clientY: number): number => {
      if (!svgRef.current) return lastDragAngleRef.current;
      const rect = svgRef.current.getBoundingClientRect();
      const svgCx = rect.left + rect.width / 2;
      const svgCy = rect.top + rect.height / 2;
      const dx = clientX - svgCx;
      const dy = clientY - svgCy;
      const angle = Math.atan2(dx, -dy);
      let degrees = (angle * 180) / Math.PI;
      if (degrees < 0) degrees += 360;
      return degrees;
    },
    [],
  );

  /**
   * Angular width that corresponds to a change of one minute, used to
   * convert an angular delta into a change in duration.
   */
  const minutesPerDegree = (effectiveMaxMinutes - minMinutes) / 360;

  function clearWindowListeners(move: (e: PointerEvent) => void, up: (e: PointerEvent) => void) {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
  }

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (disabledRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      draggingRef.current = true;
      setDragging(true);
      svgRef.current?.setPointerCapture(e.pointerId);

      const startAngle = computeAngleDegrees(e.clientX, e.clientY);
      lastDragAngleRef.current = startAngle;
      runningValueRef.current = valueRef.current;

      const move = (ev: PointerEvent) => {
        ev.preventDefault();
        if (!draggingRef.current || disabledRef.current) return;

        const currentAngle = computeAngleDegrees(ev.clientX, ev.clientY);
        let delta = currentAngle - lastDragAngleRef.current;
        lastDragAngleRef.current = currentAngle;

        // Normalize the per-frame delta to the shortest path around the
        // circle so tiny movements near 0°/360° never wrap the wrong way.
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;

        runningValueRef.current += delta * minutesPerDegree;
        onChange(clampAndSnap(runningValueRef.current, minMinutes, effectiveMaxMinutes, snapIncrement));
      };
      const up = () => {
        draggingRef.current = false;
        setDragging(false);
        const committedValue = clampAndSnap(runningValueRef.current, minMinutes, effectiveMaxMinutes, snapIncrement);
        valueRef.current = committedValue;
        onCommit?.(committedValue);
        clearWindowListeners(move, up);
      };

      move(e.nativeEvent);
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    },
    [computeAngleDegrees, minutesPerDegree, minMinutes, effectiveMaxMinutes, snapIncrement, onChange, onCommit],
  );

  const onKeyDown = useCallback((event: React.KeyboardEvent<SVGSVGElement>) => {
    let next: number | null = null;
    if (event.key === "ArrowUp" || event.key === "ArrowRight") next = valueRef.current + snapIncrement;
    else if (event.key === "ArrowDown" || event.key === "ArrowLeft") next = valueRef.current - snapIncrement;
    else if (event.key === "Home") next = minMinutes;
    else if (event.key === "End") next = effectiveMaxMinutes;
    if (next === null) return;
    event.preventDefault();
    const committedValue = clampAndSnap(next, minMinutes, effectiveMaxMinutes, snapIncrement);
    valueRef.current = committedValue;
    onChange(committedValue);
    onCommit?.(committedValue);
  }, [effectiveMaxMinutes, minMinutes, onChange, onCommit, snapIncrement]);

  const minutes = Math.round(safeValue);
  const displayText = `${minutes}`;

  return (
    <div className="circular-duration-picker" style={{ position: "relative", width: size, maxWidth: "100%", aspectRatio: "1 / 1" }}>
      <svg
        ref={svgRef}
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="circular-duration-svg"
        preserveAspectRatio="xMidYMid meet"
        style={{ touchAction: "none", cursor: disabled ? "default" : "grab", width: "100%", height: "100%", maxWidth: "100%", aspectRatio: "1 / 1", display: "block" }}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={t("dashboard.focusDurationAria", "Duração do foco em minutos")}
        aria-valuemin={minMinutes}
        aria-valuemax={effectiveMaxMinutes}
        aria-valuenow={minutes}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onClick={(e) => e.stopPropagation()}
      >
        <defs>
          <filter id={`${filterId}-duration-glow`}>
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={`${filterId}-handle-shadow`}>
            <feDropShadow dx="0" dy="1" stdDeviation="2" floodColor={accentColor} floodOpacity="0.5" />
          </filter>
        </defs>

        {/* Background track */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
          opacity={0.5}
        />

        {/* Soft secondary track gives the glass instrument depth without
            changing the pointer geometry or the duration-to-angle mapping. */}
        <circle
          cx={cx}
          cy={cy}
          r={radius - 7}
          fill="none"
          stroke="rgba(255,255,255,.035)"
          strokeWidth={1}
          pointerEvents="none"
        />

        {/* Tick marks at snap intervals (min-aware positions) */}
        {showTicks && Array.from({ length: Math.floor((effectiveMaxMinutes - minMinutes) / snapIncrement) + 1 }, (_, i) => {
          const tickMinutes = minMinutes + i * snapIncrement;
          const tickFrac = focusDurationProgress(tickMinutes, minMinutes, effectiveMaxMinutes);
          const tickAngle = tickFrac * 360 - 90;
          const tickRad = (tickAngle * Math.PI) / 180;
          const isMajor = tickMinutes % 60 === 0;
          const innerR = radius - (isMajor ? 14 : 10);
          const outerR = radius - 7;
          const active = tickMinutes <= safeValue;
          return (
            <line
              key={tickMinutes}
              x1={cx + innerR * Math.cos(tickRad)}
              y1={cy + innerR * Math.sin(tickRad)}
              x2={cx + outerR * Math.cos(tickRad)}
              y2={cy + outerR * Math.sin(tickRad)}
              stroke={active ? accentColor : trackColor}
              strokeWidth={isMajor ? 2 : 1}
              opacity={active ? 0.6 : 0.25}
              style={{ transition: "stroke 0.15s, opacity 0.15s" }}
            />
          );
        })}

        {/* Active arc */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={accentColor}
          strokeWidth={strokeWidth + 2}
          strokeLinecap="round"
          strokeDasharray={`${arcLength} ${circumference - arcLength}`}
          transform={`rotate(-90 ${cx} ${cy})`}
          style={{
            filter: `url(#${filterId}-duration-glow)`,
            transition: dragging ? "none" : "stroke-dasharray 0.15s ease-out, stroke 0.4s ease",
          }}
        />

        {/* Draggable handle */}
        {!disabled && (
          <circle
            cx={handleX}
            cy={handleY}
            r={dragging ? handleRadius + 9 : handleRadius + 6}
            fill={accentColor}
            opacity={dragging ? 0.2 : 0.12}
            pointerEvents="none"
          />
        )}
        {!disabled && (
          <circle
            cx={handleX}
            cy={handleY}
            r={dragging ? handleRadius + 3 : handleRadius}
            fill={accentColor}
            stroke="var(--bg-primary)"
            strokeWidth={3}
            filter={`url(#${filterId}-handle-shadow)`}
            style={{
              cursor: "grab",
              transition: dragging ? "none" : "r 0.15s ease-out, fill 0.4s ease, stroke 0.4s ease",
              opacity: disabled ? 0.3 : 1,
            }}
          />
        )}
      </svg>

      {/* Center content — hidden when caller passes centerContent={<></>} */}
      {centerContent !== undefined ? (
        <div
          className="circular-duration-center"
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          {centerContent}
        </div>
      ) : (
        <div
          className="circular-duration-center"
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <span
            className="font-mono font-bold text-[var(--text)] drop-shadow-lg"
            style={{ fontSize: size * 0.14 }}
          >
            {displayText}
          </span>
          {label && (
            <span className="text-[10px] text-[var(--text-faint)] mt-0.5">
              {label}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Shared duration readout used by the dashboard timer and focus rooms.
 * Idle/setup shows the minutes value (Option A). While a session is live,
 * it switches to an MM:SS countdown.
 */
export function FocusDurationReadout({
  minutes,
  remainingSeconds,
  active = false,
  paused = false,
  pausedLabel = "pausado",
  runningLabel = "em andamento",
  idleLabel = FOCUS_DURATION_IDLE_LABEL,
  fontSize = 42,
}: {
  minutes: number;
  remainingSeconds?: number;
  active?: boolean;
  paused?: boolean;
  pausedLabel?: string;
  runningLabel?: string;
  idleLabel?: string;
  fontSize?: number;
}) {
  return (
    <div className="mt-4 flex flex-col items-center gap-1">
      <span
        className="font-mono font-bold tabular-nums leading-none"
        style={{
          fontSize,
          letterSpacing: "-0.04em",
          color: paused ? "#ffb86b" : "var(--text)",
          transition: "color 0.3s",
        }}
      >
        {active ? formatCountdownMmSs(remainingSeconds ?? 0) : Math.round(minutes)}
      </span>
      <span className="mt-1.5 inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        {active ? (paused ? pausedLabel : runningLabel) : idleLabel}
      </span>
    </div>
  );
}
