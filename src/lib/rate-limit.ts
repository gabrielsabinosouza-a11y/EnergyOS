import { AppError } from "./errors";

/**
 * Fixed-window rate limiter.
 *
 * By default counters live in a process-local Map, which protects a single
 * server instance. On serverless/multi-instance deployments set
 * `RATE_LIMIT_SHARED_STORE=postgres` to move counters into the
 * `rate_limit_buckets` table (see migrations/2026-12-16-rate-limit-buckets.sql)
 * so limits hold globally via an atomic upsert.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

const MAX_BUCKETS = 10_000;

function pruneIfNeeded(now: number): void {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

function enforceMemoryRateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  pruneIfNeeded(now);

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    throw new AppError(
      `Muitas requisições. Tente novamente em ${retryAfterSec}s.`,
      429,
    );
  }
}

/**
 * Atomic fixed-window counter in Postgres. The upsert either starts a new
 * window (count = 1) or increments the current one; concurrent instances
 * serialize on the row lock, so the limit is global.
 */
async function enforceSharedRateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const { default: pool } = await import("./db");
  const now = Date.now();
  const windowStart = Math.floor(now / windowMs) * windowMs;

  const result = await pool.query<{ count: number }>(
    `insert into rate_limit_buckets (bucket_key, window_start, count)
     values ($1, $2, 1)
     on conflict (bucket_key) do update
       set count = case when rate_limit_buckets.window_start = $2
                        then rate_limit_buckets.count + 1
                        else 1 end,
           window_start = $2
     returning count`,
    [key, windowStart],
  );

  const count = Number(result.rows[0]?.count ?? 1);
  if (count > limit) {
    const retryAfterSec = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
    throw new AppError(
      `Muitas requisições. Tente novamente em ${retryAfterSec}s.`,
      429,
    );
  }

  // Opportunistic cleanup of expired windows (~1% of calls).
  if (Math.random() < 0.01) {
    await pool
      .query(`delete from rate_limit_buckets where window_start < $1`, [
        now - 24 * 60 * 60 * 1000,
      ])
      .catch(() => undefined);
  }
}

function sharedStoreEnabled(): boolean {
  return process.env.RATE_LIMIT_SHARED_STORE === "postgres";
}

/**
 * Consumes one unit from the bucket for `key`. Throws a 429 AppError when the
 * limit is exceeded, so it can be dropped into any route guarded by
 * `handleRoute` or an AppError-mapped try/catch.
 */
export async function enforceRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<void> {
  if (sharedStoreEnabled()) {
    await enforceSharedRateLimit(key, limit, windowMs);
    return;
  }
  enforceMemoryRateLimit(key, limit, windowMs);
}

/** Scope a limit per profile to avoid one user exhausting another's budget. */
export async function rateLimitForProfile(
  profileId: string,
  scope: string,
  limit: number,
  windowMs: number,
): Promise<void> {
  await enforceRateLimit(`${scope}:${profileId}`, limit, windowMs);
}
