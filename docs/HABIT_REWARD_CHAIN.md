# Habit reward chain — end-to-end reference

Last verified: 2026-12-04 (all rules exercised against the live DB with a
disposable profile — 12/12 checks passed; see "Verification" below).

## Rules (what the user sees on the Hábitos panel)

- The first **10** habits completed in a day grant **+10 XP and +10 coins**
  each (`HABIT_REWARD` / `HABIT_DAILY_REWARD_LIMIT` in `src/lib/daily-limits.ts`).
- Completing **all** scheduled habits for the day grants a one-time
  **+10 coins** bonus (`HABIT_ALL_BONUS_COINS`).
- Counter habits (`dailyTarget > 1`, e.g. "pray 0/2") reward exactly when the
  count reaches the target (2/2), once.
- Unchecking a habit does **not** refund; re-checking the same habit on the
  same day never rewards twice.

## Flow when a habit is checked (PATCH /api/daily-tasks/[id])

1. **Route** (`src/app/api/daily-tasks/[id]/route.ts`): auth (Firebase token →
   profile id), `ensureUserBootstrap`, then
   `setDailyTaskProgress(profileId, taskId, completedCount, todayIso())`.
   A checkbox sends `completedCount: 0|1`; the `+` counter habit sends the new
   count. Metadata edits / archive go through the same route (`updateHabitMetadata`,
   `deactivateDailyTask`); POST (create) is in `/api/daily-tasks/route.ts`.

2. **Toggle** (`toggleDailyTask` → `updateDailyTaskProgress` in
   `src/lib/db/daily-tasks.ts`), all inside ONE transaction:
   - Locks the profile row (`profiles for update`) and the habit row —
     serializes all reward writes per user.
   - Reads/creates `daily_task_log (task_id, log_date)`; clamps the count to
     `dailyTarget`; computes `completionTriggered`.
   - Idempotency lives in two places:
     - `daily_task_log.rewards_claimed` (per habit per day) — once true, the
       habit can never re-reward that day, even after uncheck/re-check.
     - `xp_ledger` unique index on `(profile_id, source, source_id)` with
       `source = 'daily_task'`, `source_id = '<taskId>:<YYYY-MM-DD>'` and
       `ON CONFLICT DO NOTHING` — the last line of defense against races.
   - Daily cap: counts today's `daily_task` ledger rows; stops rewarding at
     `HABIT_DAILY_REWARD_LIMIT` (10). Claimed-but-capped completions still set
     `rewards_claimed` so they can't be rewarded retroactively.

3. **XP** (`creditXP` in `src/lib/db/xp.ts`): applies the 2x XP-boost
   (`calculateXPWithBoost`), inserts the idempotent `xp_ledger` row, upserts
   `user_xp.total_xp` (level is always derived from total XP, never stored),
   and advances the `XP_EARNED` daily mission via `recordMissionProgress`.
   The league board is NOT touched here when running inside a caller
   transaction — see step 5.

4. **Coins** (`addCoins` in `src/lib/db/settings.ts`): upserts
   `user_settings.coins`. Same helper used by every reward source.

5. **League** (`addLeagueXP` in `src/lib/db/league-new.ts`): called AFTER the
   toggle transaction commits (`creditXP` deliberately skips it when given a
   transaction client). Recomputes the user's weekly XP from the ledger and
   updates `league_group_members.weekly_xp` — this is what feeds the Liga
   leaderboard.

6. **Missions** (`recordMissionProgress` in `src/lib/db/daily-quests.ts`):
   advances `TASKS_COMPLETED` (habit path) and `XP_EARNED` (all XP paths).
   It MUST run on the caller's transaction client — `initializeUserDailyQuests`
   inserts into `user_quest_progress`, whose FK takes `FOR KEY SHARE` on the
   locked `profiles` row; on a second connection that self-deadlocks (this was
   the production 500/hang — see "History").

7. **All-complete bonus**: whenever a toggle leaves the user with every
   scheduled habit completed, an insert into `daily_habit_bonus_log
   (profile_id, bonus_date)` with `ON CONFLICT DO NOTHING` grants +10 coins
   exactly once per day. This runs for any completion that reaches the
   all-complete state — including one whose habit was already rewarded earlier
   that day.

## Frontend (no page reload)

`src/components/dashboard/recurring-daily-tasks.tsx`:
- Optimistic update of the checkbox/counter, then `api.setDailyTaskProgress`.
- On success: `data.task` replaces the optimistic row; coin pill updates via
  `onCoinsChange` → header `HeaderPills`; XP pill updates via `onXpGain` →
  fresh `getUserXP`; a `RewardClaimModal` shows the coin/XP gain and
  `notifyReward` pushes a toast to the global reward-notification stack
  (`src/components/reward-notification-stack.tsx`); mission widget refreshes.
- On failure: the optimistic update is rolled back AND one clear error message
  is shown inline (with an OK dismiss) — no silent revert.
- The `completed/total` progress counter (e.g. 0/16) is derived from the same
  local state, so it updates immediately and is corrected by the server row.

## Other reward sources (all share this coin/XP system)

| Source | XP | Coins | League |
| --- | --- | --- | --- |
| Habit check | `creditXP('daily_task', …)` | `addCoins` | `addLeagueXP` (post-commit) |
| Focus session | `creditXP('focus', sessionId)` | `addCoins` | via `creditXP` |
| Daily mission claim | ledger `daily_quest` + `user_xp` | `addCoins` | `addLeagueXP` |
| Sleep check-in | ledger `sleep_checkin` + `user_xp` | `addCoins` | `addLeagueXP` |
| Check-ins /Sono | `checkin-rewards.ts` | `addCoins` | `addLeagueXP` |
| Kanban / tasks / goals | `creditXP` | `addCoins` | via `creditXP` / post-commit |

All of them write `xp_ledger` (idempotent) and credit `user_settings.coins`,
so the store, coin pill and league all read the same numbers.

## Verification (2026-12-04)

Script exercised on a disposable profile (since deleted): check → +10/+10;
toggle spam → no double reward; uncheck → not completed, no refund;
re-check same day → no reward; counter 1/2 → nothing, 2/2 → +10/+10 once;
all-complete bonus → +10 coins exactly once (incl. re-completed habit);
league `weekly_xp` updated; `sum(xp_ledger) == user_xp.total_xp`.

## History — why PATCH /api/daily-tasks used to 500

Two production bugs, both fixed:

1. **Self-deadlock (the intermittent 500)**: the toggle transaction locked the
   `profiles` row, then `recordMissionProgress → initializeUserDailyQuests`
   inserted mission rows on a SECOND pool connection. The insert's FK check
   needs `FOR KEY SHARE` on that same `profiles` row → it waited on the first
   connection → Vercel killed the function → 500 → the UI's optimistic check
   reverted. It only "worked" when today's missions had already been assigned
   by an earlier GET /api/daily-quests. Fix: mission assignment now runs on the
   caller's transaction client (`initializeUserDailyQuests(..., { db })`).

2. **Wrong parameter index (constant 500s on /api/social/daily-focus)**: the
   leaderboard query referenced `$4` but only 3 parameters were passed, so
   Postgres failed with `42P18 could not determine data type of parameter $3`
   on every request. Fixed to `$3`.
