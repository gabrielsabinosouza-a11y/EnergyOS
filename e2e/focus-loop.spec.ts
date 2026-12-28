import { test, expect, request as pwRequest } from "@playwright/test";
import { randomUUID } from "node:crypto";

/**
 * Focus loop reliability suite — API level. The server is the source of truth
 * for start time, duration and rewards; every scenario exercises that contract
 * through HTTP only (no browser needed: two APIRequestContexts = two devices).
 *
 * Requires: dev server with AUTH_ALLOW_UNVERIFIED=true, FOCUS_E2E=1 and a
 * LOCAL Postgres DATABASE_URL (see e2e/playwright.config.ts header).
 */

const MIN_MINUTES = 10;
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";

function headers(profileId: string) {
  return { "x-dev-profile-id": profileId, "Content-Type": "application/json" };
}

async function api(ctx: Awaited<ReturnType<typeof pwRequest.newContext>>, profileId: string, path: string, body?: unknown) {
  const res = await ctx.fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: headers(profileId),
    data: body,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status(), body: json as Record<string, any> };
}

async function startSession(ctx: Awaited<ReturnType<typeof pwRequest.newContext>>, profileId: string, backdateSeconds = 0) {
  const res = await api(ctx, profileId, "/api/focus", {
    action: "start",
    targetDurationMinutes: MIN_MINUTES,
    ...(backdateSeconds > 0 ? { backdateSeconds } : {}),
  });
  expect(res.status).toBe(201);
  return res.body.session as { id: number; startedAt: string; targetDurationMinutes: number };
}

async function endSession(ctx: Awaited<ReturnType<typeof pwRequest.newContext>>, profileId: string, sessionId: number, endReason: "completed" | "gave_up", focusedSeconds = 0) {
  return api(ctx, profileId, "/api/focus", {
    action: endReason === "completed" ? "completed" : "gave_up",
    sessionId,
    focusedSeconds,
    pausedCount: 0,
  });
}

async function coinBalance(ctx: Awaited<ReturnType<typeof pwRequest.newContext>>, profileId: string) {
  const res = await api(ctx, profileId, "/api/store");
  expect(res.status).toBe(200);
  return Number(res.body.balance ?? 0);
}

test.describe("focus loop", () => {
  test("1. start → finish → collect pays once", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE });
    const pid = randomUUID();
    try {
      const session = await startSession(ctx, pid, MIN_MINUTES * 60 + 30);
      const end = await endSession(ctx, pid, session.id, "completed");
      expect(end.status).toBe(200);
      expect(end.body.xpAwarded).toBeGreaterThan(0);
      expect(end.body.coinsAwarded).toBeGreaterThan(0);

      // Repeat end returns the stored values — no double pay.
      const again = await endSession(ctx, pid, session.id, "completed");
      expect(again.status).toBe(200);
      expect(again.body.xpAwarded).toBe(end.body.xpAwarded);
      expect(again.body.coinsAwarded).toBe(end.body.coinsAwarded);

      const data = await api(ctx, pid, "/api/focus");
      expect(data.body.activeSession).toBeNull();
    } finally {
      await ctx.dispose();
    }
  });

  test("2. reopen mid-session → server reports correct remaining time", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE });
    const pid = randomUUID();
    try {
      const session = await startSession(ctx, pid, 120); // started 2min ago
      const data = await api(ctx, pid, "/api/focus");
      expect(data.status).toBe(200);
      const active = data.body.activeSession;
      expect(active).toBeTruthy();
      expect(active.id).toBe(session.id);
      expect(active.paused).toBe(false);
      // ~8 minutes remain of a 10-minute session.
      expect(active.remainingSec).toBeGreaterThan(7 * 60);
      expect(active.remainingSec).toBeLessThanOrEqual(8 * 60 + 5);
    } finally {
      await ctx.dispose();
    }
  });

  test("3. session elapsed while offline → reconnect collects rewards", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE });
    const pid = randomUUID();
    try {
      // Simulate: started, device went offline for the whole duration.
      const session = await startSession(ctx, pid, MIN_MINUTES * 60 + 30);
      // "Reconnect": first request after being away sees remainingSec 0.
      const data = await api(ctx, pid, "/api/focus");
      expect(data.body.activeSession?.remainingSec).toBe(0);
      const end = await endSession(ctx, pid, session.id, "completed");
      expect(end.status).toBe(200);
      expect(end.body.xpAwarded).toBeGreaterThan(0);
    } finally {
      await ctx.dispose();
    }
  });

  test("4. start on device A, collect on device B", async () => {
    const deviceA = await pwRequest.newContext({ baseURL: BASE });
    const deviceB = await pwRequest.newContext({ baseURL: BASE });
    const pid = randomUUID();
    try {
      const session = await startSession(deviceA, pid, MIN_MINUTES * 60 + 30);
      // Device B sees the same active session.
      const dataB = await api(deviceB, pid, "/api/focus");
      expect(dataB.body.activeSession?.id).toBe(session.id);
      // Device B collects.
      const end = await endSession(deviceB, pid, session.id, "completed");
      expect(end.status).toBe(200);
      expect(end.body.xpAwarded).toBeGreaterThan(0);
      // Device A's next start is not blocked.
      const next = await startSession(deviceA, pid);
      expect(next.id).not.toBe(session.id);
      await endSession(deviceA, pid, next.id, "gave_up");
    } finally {
      await deviceA.dispose();
      await deviceB.dispose();
    }
  });

  test("5. concurrent collects pay exactly once", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE });
    const pid = randomUUID();
    try {
      const before = await coinBalance(ctx, pid);
      const session = await startSession(ctx, pid, MIN_MINUTES * 60 + 30);
      const [r1, r2] = await Promise.all([
        endSession(ctx, pid, session.id, "completed"),
        endSession(ctx, pid, session.id, "completed"),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const after = await coinBalance(ctx, pid);
      // Balance grew by exactly one session's coins, not two.
      expect(after - before).toBe(r1.body.coinsAwarded);
    } finally {
      await ctx.dispose();
    }
  });

  test("6. tampered requests are rejected or ignored", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE });
    const pid = randomUUID();
    try {
      const session = await startSession(ctx, pid, 30);

      // Completing a session that hasn't reached its target → 409.
      const early = await endSession(ctx, pid, session.id, "completed", MIN_MINUTES * 60);
      expect(early.status).toBe(409);

      // gave_up pays nothing.
      const giveUp = await endSession(ctx, pid, session.id, "gave_up", 60);
      expect(giveUp.status).toBe(200);
      expect(giveUp.body.xpAwarded).toBe(0);
      expect(giveUp.body.coinsAwarded).toBe(0);

      // Client-sent reward fields are ignored: start a new session and try to
      // inject xp/coins plus an absurd focusedSeconds on end.
      const s2 = await startSession(ctx, pid, MIN_MINUTES * 60 + 30);
      const tampered = await api(ctx, pid, "/api/focus", {
        action: "completed",
        sessionId: s2.id,
        focusedSeconds: 999_999,
        pausedCount: 0,
        xp: 999999,
        coins: 999999,
      });
      expect(tampered.status).toBe(200);
      // Rewards are clamped to the 10-minute target, never the claimed value.
      expect(tampered.body.xpAwarded).toBeLessThanOrEqual(10 * 100);
      expect(tampered.body.session.durationMinutes).toBeLessThanOrEqual(MIN_MINUTES);
    } finally {
      await ctx.dispose();
    }
  });

  test("7. stale session is completed-and-paid, never silently gave_up", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE });
    const pid = randomUUID();
    try {
      // Session started 30min ago (past target+15min grace) and never ended —
      // e.g. the tab died right at the finish line.
      const stale = await startSession(ctx, pid, 30 * 60);
      // A new start triggers the stale sweeper.
      const fresh = await startSession(ctx, pid);
      expect(fresh.id).not.toBe(stale.id);

      const data = await api(ctx, pid, "/api/focus");
      const ended = data.body.history.find((s: any) => s.id === stale.id);
      expect(ended).toBeTruthy();
      expect(ended.endedAt).toBeTruthy();
      // The server clock said it completed: rewards paid, not zeroed.
      expect(ended.endReason).toBe("completed");
      expect(ended.xpEarned).toBeGreaterThan(0);
      expect(ended.durationMinutes).toBe(MIN_MINUTES);
      await endSession(ctx, pid, fresh.id, "gave_up");
    } finally {
      await ctx.dispose();
    }
  });
});
