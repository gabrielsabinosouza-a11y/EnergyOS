"use client";

export function ParallaxLayer({
  speed,
  className = "",
}: {
  speed: "slow" | "medium" | "fast";
  className?: string;
}) {
  return <div aria-hidden="true" data-parallax-speed={speed} className={`prime-parallax-layer ${className}`} />;
}
