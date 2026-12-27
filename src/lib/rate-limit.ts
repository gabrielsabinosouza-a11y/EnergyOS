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

/**
 * DB-backed limiter for message sending. Unlike `enforceRateLimit` (which
 * falls back to a process-local Map unless the shared store is opted into),
 * message limits must hold across server instances, so this always uses
 * Postgres. If the buckets table is missing (migration not applied yet) it
 * logs loudly and falls back to memory rather than breaking chat entirely.
 */
export async function enforceDbRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<void> {
  try {
    await enforceSharedRateLimit(key, limit, windowMs);
  } catch (error) {
    if ((error as { code?: string })?.code === "42P01") {
      console.error(
        "[rate-limit] rate_limit_buckets table missing — falling back to in-memory limits. Apply migrations/2026-12-27-message-notifications.sql (or 2026-12-23-rate-limit-buckets.sql) for cross-instance limits.",
      );
      enforceMemoryRateLimit(key, limit, windowMs);
      return;
    }
    throw error;
  }
}

export const MESSAGE_RATE_LIMITS = {
  /** Per sender across all conversations. */
  perSender: { limit: 20, windowMs: 60_000 },
  /** Per sender within a single conversation. */
  perConversation: { limit: 5, windowMs: 10_000 },
} as const;

/** Pure key builder (exported for tests). */
export function messageRateLimitKeys(senderId: string, conversationKey: string) {
  return {
    perSender: `msg:${senderId}`,
    perConversation: `msg:${senderId}:${conversationKey}`,
  };
}

/**
 * Message anti-spam: 5 msgs / 10s in one conversation and 20 msgs / 60s per
 * sender overall, enforced in Postgres (shared across instances), throwing
 * a 429 AppError. The per-conversation bucket is checked first so spam in
 * one chat doesn't burn the sender's global budget on rejected attempts.
 */
export async function enforceMessageRateLimits(
  senderId: string,
  conversationKey: string,
): Promise<void> {
  const keys = messageRateLimitKeys(senderId, conversationKey);
  await enforceDbRateLimit(
    keys.perConversation,
    MESSAGE_RATE_LIMITS.perConversation.limit,
    MESSAGE_RATE_LIMITS.perConversation.windowMs,
  );
  await enforceDbRateLimit(
    keys.perSender,
    MESSAGE_RATE_LIMITS.perSender.limit,
    MESSAGE_RATE_LIMITS.perSender.windowMs,
  );
}
