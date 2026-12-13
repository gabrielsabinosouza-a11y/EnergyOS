import { timingSafeEqual } from "node:crypto";

/**
 * Constant-time string comparison for shared secrets (cron tokens, etc.).
 * Returns false for missing/empty inputs and mismatched lengths.
 */
export function secretEquals(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
