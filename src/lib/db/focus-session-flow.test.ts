import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import pool from "../db";
import {
  cancelFocusSession,
  FocusSessionConflictError,
  startFocusSession,
  START_DEDUPE_WINDOW_SECONDS,
} from "./focus";

/**
 * Unit tests for the focus session start/cancel flow, exercising the
 * transactional logic in `startFocusSession` against a scripted fake pool:
 *   - stale sessions are auto-closed (never a permanent 409);
 *   - a genuinely active session raises the structured ACTIVE_SESSION 409;
 *   - a double click within the dedupe window returns the existing session;
 *   - a lost insert race (unique partial index) returns the winner;
 *   - cancel frees the slot and a subsequent start succeeds.
 */

const PROFILE_ID = "0e719da0-f486-469c-b27f-9b3b5612fb50";

interface FakeSessionRow {
  id: number;
  profile_id: string;
  room_id: number | null;
  duration_minutes: number;
  target_duration_minutes: number;
  started_at: Date;
  ended_at: Date | null;
  task_id: number | null;
  xp_earned: number;
  end_reason: string | null;
  focused_seconds: number;
  energy_type: string | null;
}

function sessionRow(overrides: Partial<FakeSessionRow> = {}): FakeSessionRow {
  return {
    id: 1,
    profile_id: PROFILE_ID,
    room_id: null,
    duration_minutes: 0,
    target_duration_minutes: 25,
    started_at: new Date(),
    ended_at: null,
    task_id: null,
    xp_earned: 0,
    end_reason: null,
    focused_seconds: 0,
    energy_type: null,
    ...overrides,
  };
}

interface ScriptStep {
  /** Substring matched (whitespace-normalized, lowercased) against the SQL. */
  match: string;
  rows?: unknown[];
  rowCount?: number;
  error?: { code: string };
}

interface ScriptState {
  steps: ScriptStep[];
  log: Array<{ sql: string; params: unknown[] }>;
  committed: boolean;
  rolledBack: boolean;
}

function useScript(steps: ScriptStep[]) {
  const state: ScriptState = { steps: [...steps], log: [], committed: false, rolledBack: false };
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
      state.log.push({ sql: normalized, params });
      if (normalized === "begin") return { rows: [], rowCount: 0 };
      if (normalized === "commit") {
        state.committed = true;
        return { rows: [], rowCount: 0 };
      }
      if (normalized === "rollback") {
        state.rolledBack = true;
        return { rows: [], rowCount: 0 };
      }
      const index = state.steps.findIndex((step) => normalized.includes(step.match));
      if (index === -1) {
        throw new Error(`unexpected query in fake pool: ${normalized.slice(0, 120)}`);
      }
      const [step] = state.steps.splice(index, 1);
      if (step.error) {
        const error = new Error(`fake pg error ${step.error.code}`) as Error & { code: string };
        error.code = step.error.code;
        throw error;
      }
      return { rows: step.rows ?? [], rowCount: step.rowCount ?? step.rows?.length ?? 0 };
    },
    release() {},
  };
  // Pool.query is only used outside transactions by these code paths; any
  // unexpected use fails loudly instead of silently passing.
  const originalConnect = Object.getOwnPropertyDescriptor(pool, "connect");
  Object.defineProperty(pool, "connect", {
    value: async () => client,
    configurable: true,
  });
  const originalQuery = Object.getOwnPropertyDescriptor(pool, "query");
  Object.defineProperty(pool, "query", {
    value: async () => {
      throw new Error("unexpected pool.query in fake pool");
    },
    configurable: true,
  });
  return {
    state,
    restore() {
      if (originalConnect) Object.defineProperty(pool, "connect", originalConnect);
      if (originalQuery) Object.defineProperty(pool, "query", originalQuery);
    },
  };
}

let restoreFns: Array<() => void> = [];
afterEach(() => {
  for (const restore of restoreFns) restore();
  restoreFns = [];
});

const SELECT_PROFILES = "select id from profiles";
const UPDATE_STALE = "update focus_sessions";
const SELECT_ACTIVE = "from focus_sessions where profile_id = $1 and ended_at is null limit 1";
const INSERT_SESSION = "insert into focus_sessions";
const SELECT_WINNER = "from focus_sessions where profile_id = $1 and ended_at is null limit 1";

describe("startFocusSession", () => {
  it("auto-closes a stale session and starts a new one instead of returning 409", async () => {
    const startedAt = new Date(Date.now() - 60 * 60 * 1000); // 1h ago, far past target
    const fresh: FakeSessionRow = sessionRow({ id: 42, started_at: new Date() });
    const handle = useScript([
      { match: SELECT_PROFILES, rows: [{ id: PROFILE_ID }] },
      // The stale close flips the abandoned session to ended; the following
      // active select no longer sees it.
      { match: UPDATE_STALE, rows: [{ id: 7 }] },
      { match: SELECT_ACTIVE, rows: [] },
      { match: INSERT_SESSION, rows: [fresh] },
    ]);
    restoreFns.push(handle.restore);

    const session = await startFocusSession(PROFILE_ID, 25);

    assert.equal(session.id, 42);
    assert.ok(handle.state.committed);
    // The stale close ran as part of the start transaction.
    assert.ok(handle.state.log.some((entry) => entry.sql.includes("end_reason = 'gave_up'")));
  });

  it("returns the existing session for a double click inside the dedupe window", async () => {
    const justStarted = sessionRow({
      id: 9,
      started_at: new Date(Date.now() - 2 * 1000),
    });
    const handle = useScript([
      { match: SELECT_PROFILES, rows: [{ id: PROFILE_ID }] },
      { match: UPDATE_STALE, rows: [] },
      { match: SELECT_ACTIVE, rows: [justStarted] },
    ]);
    restoreFns.push(handle.restore);

    const session = await startFocusSession(PROFILE_ID, 25);

    assert.equal(session.id, 9);
    assert.ok(handle.state.committed);
    // No second row was inserted.
    assert.ok(!handle.state.log.some((entry) => entry.sql.includes(INSERT_SESSION)));
  });

  it("throws the structured ACTIVE_SESSION 409 when a session is genuinely running", async () => {
    const active = sessionRow({
      id: 11,
      started_at: new Date(Date.now() - (START_DEDUPE_WINDOW_SECONDS + 300) * 1000),
      target_duration_minutes: 25,
    });
    const handle = useScript([
      { match: SELECT_PROFILES, rows: [{ id: PROFILE_ID }] },
      { match: UPDATE_STALE, rows: [] },
      { match: SELECT_ACTIVE, rows: [active] },
    ]);
    restoreFns.push(handle.restore);

    await assert.rejects(
      () => startFocusSession(PROFILE_ID, 25),
      (error: unknown) => {
        assert.ok(error instanceof FocusSessionConflictError);
        assert.equal((error as FocusSessionConflictError).status, 409);
        const extras = (error as FocusSessionConflictError).responseExtras;
        assert.equal(extras.code, "ACTIVE_SESSION");
        assert.equal((extras.session as FakeSessionRow).id, 11);
        return true;
      },
    );
    assert.ok(handle.state.rolledBack);
  });

  it("returns the race winner when the unique partial index rejects a concurrent insert", async () => {
    const winner: FakeSessionRow = sessionRow({ id: 33, started_at: new Date() });
    const handle = useScript([
      { match: SELECT_PROFILES, rows: [{ id: PROFILE_ID }] },
      { match: UPDATE_STALE, rows: [] },
      { match: SELECT_ACTIVE, rows: [] },
      { match: INSERT_SESSION, error: { code: "23505" } },
      { match: SELECT_WINNER, rows: [winner] },
    ]);
    restoreFns.push(handle.restore);

    const session = await startFocusSession(PROFILE_ID, 25);

    assert.equal(session.id, 33);
    assert.ok(handle.state.rolledBack);
    assert.ok(handle.state.log.filter((entry) => entry.sql === "commit").length <= 1);
  });
});

describe("cancelFocusSession then startFocusSession", () => {
  it("cancels the active session and frees the slot for a new start", async () => {
    const handle = useScript([
      // cancelFocusSession: garden cleanup + status='cancelled' update.
      { match: "delete from garden_entries", rows: [] },
      { match: "status = 'cancelled'", rows: [{ id: 11 }] },
      // startFocusSession afterwards: no active rows, insert succeeds.
      { match: SELECT_PROFILES, rows: [{ id: PROFILE_ID }] },
      { match: UPDATE_STALE, rows: [] },
      { match: SELECT_ACTIVE, rows: [] },
      { match: INSERT_SESSION, rows: [sessionRow({ id: 50, started_at: new Date() })] },
    ]);
    restoreFns.push(handle.restore);

    await cancelFocusSession(PROFILE_ID, 11);

    const session = await startFocusSession(PROFILE_ID, 25);
    assert.equal(session.id, 50);
    assert.ok(handle.state.log.some((entry) => entry.sql.includes("'cancelled'")));
  });
});
