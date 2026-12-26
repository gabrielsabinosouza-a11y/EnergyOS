/**
 * Pure math for the "Ano" orbital dial — kept framework/three-free so the
 * rotation ↔ picking consistency can be unit-tested for every day of a year.
 *
 * Conventions (must match the Three.js scene exactly):
 * - Day `i` of `dayCount` is drawn on the 4096px dial texture at canvas angle
 *   `theta_i = i / dayCount * 2π` (ctx.rotate(theta), content along +x, y-down).
 * - With CanvasTexture flipY=true and CircleGeometry UVs, that day sits at
 *   disc-local angle `-theta_i` (y-up world convention).
 * - `discGroup.rotation.z = R` maps local angle α → world angle α + R, so the
 *   selected day reaches the front (+x, world angle 0) iff `R ≡ theta_i`.
 * - Picking: worldToLocal gives local coords; `atan2(-y, x)` recovers the
 *   canvas-space angle `theta` and `round(theta / 2π * dayCount)` the day index.
 */

export const ORBIT_TAU = Math.PI * 2;

/** Number of calendar days in `year` (365 or 366 for leap years). */
export function daysInYear(year: number): number {
  return Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000);
}

/** Quick-add category chips in the orbit panel (mapped to plan categories upstream). */
export type OrbitChip = "marco" | "evento" | "tarefa";

/** Canvas/dial angle of day `index` (0-based, Jan 1 = 0). */
export function orbitDayAngle(index: number, dayCount: number): number {
  return (index / dayCount) * ORBIT_TAU;
}

/**
 * Rotation target that brings a day to the front. `dayTheta` is the day's
 * dial angle `orbitDayAngle(index, dayCount)` — the group rotation that puts
 * it at world angle 0 is exactly `dayTheta` (see conventions above).
 * Returns the minimal-arc rotation from `current` so the dial never spins
 * the long way around.
 */
export function orbitTargetRotation(dayTheta: number, current: number): number {
  let diff = dayTheta - current;
  while (diff > Math.PI) diff -= ORBIT_TAU;
  while (diff < -Math.PI) diff += ORBIT_TAU;
  return current + diff;
}

/**
 * Day index under a world-space angle `worldAngle` (radians, 0 = +x front)
 * when the disc group is rotated by `rotation`. Mirrors
 * `discGroup.worldToLocal` + `atan2(-y, x)` + `round(angle/2π*N)`.
 */
export function orbitPickIndex(dayCount: number, worldAngle: number, rotation: number): number {
  // worldToLocal: local angle = worldAngle - rotation
  const localAngle = worldAngle - rotation;
  // atan2(-sin(local), cos(local)) = -localAngle
  const pickAngle = -localAngle;
  const idx = Math.round((pickAngle / ORBIT_TAU) * dayCount);
  return ((idx % dayCount) + dayCount) % dayCount;
}

/**
 * Smallest absolute angular distance between two dial rotations (radians).
 */
export function orbitAngleDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % ORBIT_TAU;
  return Math.min(d, ORBIT_TAU - d);
}

/** ISO-8601 week number (Monday-start), matching the dial's SEM## labels. */
export function isoWeekNumber(year: number, month: number, day: number): number {
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/** Day-of-year ordinal (1..365/366) for a YYYY-MM-DD key. */
export function dayOfYear(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const start = Date.UTC(y, 0, 1);
  const current = Date.UTC(y, m - 1, d);
  return Math.floor((current - start) / 86_400_000) + 1;
}
