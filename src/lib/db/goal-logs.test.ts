import test from "node:test";
import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import {
  GOAL_LOG_ACTIONS,
  goalRewardSourceKey,
  resetGoalProgressInTransaction,
  revertGoalCompletion,
} from "./goal-logs";

test("goal logs accept the explicit reset action", () => {
  assert.ok(GOAL_LOG_ACTIONS.includes("reset"));
});

test("reopening a unique goal keeps the same completion reward ledger key", () => {
  const beforeReset = goalRewardSourceKey(42, "unique", "2026-04-10");
  const afterReset = goalRewardSourceKey(42, "unique", "2026-04-11");
  assert.equal(afterReset, beforeReset);
});

test("reset records a new baseline and preserves historical goal logs", async () => {
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  await resetGoalProgressInTransaction(
    {
      query: async (sql, values) => {
        queries.push({ sql, values });
      },
    },
    "profile-1",
    42,
  );

  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /progress_reset_at = now\(\), completed_at = null/);
  assert.match(queries[0].sql, /where profile_id = \$1 and id = \$2/);
  assert.doesNotMatch(queries[0].sql, /delete from goal_logs/i);
  assert.deepEqual(queries[0].values, ["profile-1", 42]);
});

// ── Regression: revert must not destroy reward idempotency ────────────────────
//
// Bug: revertGoalCompletion used to DELETE the xp_ledger row. That destroyed
// the unique (profile_id, source, source_id) idempotency key, so a completed
// "unique" goal (sourceKey "<id>:u:once" — documented as paying once ever)
// could be uncompleted and re-completed for fresh XP/coins, repeatedly. It was
// also combined with greatest(0, …) clamps: coins already spent were never
// clawed back, yet the re-award paid the full amount again — infinite coin
// farming. The fix negates xp_amount instead of deleting: the row keeps
// blocking re-awards forever and xp_amount > 0 makes the revert itself
// idempotent.

/** Stateful in-memory xp_ledger honoring the dedupe index + xp_amount > 0 guard. */
function createLedgerClient(initialXp = 50) {
  let xpAmount = initialXp;
  const statements: string[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (/update xp_ledger/i.test(sql)) {
        if (xpAmount <= 0) return { rows: [], rowCount: 0 };
        xpAmount = -xpAmount;
        return {
          rows: [{ xp_amount: xpAmount, created_at: "2020-01-01T00:00:00Z" }],
          rowCount: 1,
        };
      }
      if (/update user_xp/i.test(sql)) return { rows: [], rowCount: 1 };
      if (/update user_settings/i.test(sql)) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as PoolClient;
  return { client, statements, xpAmount: () => xpAmount };
}

const fakeGoal = { id: 42, frequency: "unique" } as never;

test("revert negates the ledger row instead of deleting it", async () => {
  const { client, statements, xpAmount } = createLedgerClient(50);
  const result = await revertGoalCompletion(client, "p1", fakeGoal, "42:u:once", "2099-01-01");

  assert.equal(result.revertedXp, 50);
  assert.equal(result.revertedCoins, 50);
  assert.equal(xpAmount(), -50, "ledger row must remain, negated");
  assert.match(statements[0], /update xp_ledger/i);
  assert.match(statements[0], /xp_amount = -xp_amount/);
  assert.match(statements[0], /xp_amount > 0/);
  assert.doesNotMatch(statements[0], /delete from xp_ledger/i);
});

test("a second revert is a no-op (cannot double-subtract)", async () => {
  const { client } = createLedgerClient(50);
  await revertGoalCompletion(client, "p1", fakeGoal, "42:u:once", "2099-01-01");
  const second = await revertGoalCompletion(client, "p1", fakeGoal, "42:u:once", "2099-01-01");
  assert.deepEqual(second, { revertedXp: 0, revertedCoins: 0 });
});

// ── Integration (opt-in): full award → revert → re-award cycle on real DB ──────
import { describe, it, beforeEach, afterEach } from "node:test";
import pool from "../db";
import { createGoal } from "./goals";
import { applyGoalLogAction } from "./goal-logs";

const describeDb = process.env.RUN_DB_TESTS === "1" ? describe : describe.skip;

describeDb("goal completion reward revert (real DB)", () => {
  const PID = "goal-revert-regression-test";

  beforeEach(async () => {
    await pool.query(`insert into profiles (id, display_name) values ($1,'t') on conflict (id) do nothing`, [PID]);
    for (const t of ["goal_logs", "xp_ledger", "user_xp", "user_settings", "goals", "habits", "habit_completions"]) {
      const col = t === "goals" ? "profile_id" : "profile_id";
      await pool.query(`delete from ${t} where ${col} = $1`, [PID]).catch(() => {});
    }
  });
  afterEach(async () => { await pool.end(); });

  it("uncheck→recheck cannot re-claim the unique completion reward", async () => {
    const goal = await createGoal(PID, { title: "once", targetValue: 1 });

    const done = await applyGoalLogAction(PID, goal.id, { action: "increment" });
    assert.equal(done.xpAwarded > 0, true);
    assert.equal(done.coinsAwarded, 50);

    const undone = await applyGoalLogAction(PID, goal.id, { action: "uncheck" });
    assert.equal(undone.revertedXp, done.xpAwarded);
    assert.equal(undone.revertedCoins, 50);

    // Re-completing must NOT pay again: the negated ledger row still holds the
    // unique key, so creditXP conflicts and returns 0.
    const redo = await applyGoalLogAction(PID, goal.id, { action: "increment" });
    assert.equal(redo.xpAwarded, 0);
    assert.equal(redo.coinsAwarded, 0);

    // And the revert itself is idempotent — a second uncheck reverts nothing.
    const undone2 = await applyGoalLogAction(PID, goal.id, { action: "uncheck" });
    assert.equal(undone2.revertedXp, 0);
    assert.equal(undone2.revertedCoins, 0);
  });
});
