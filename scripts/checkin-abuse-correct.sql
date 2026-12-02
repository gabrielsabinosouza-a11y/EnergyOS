-- ═══════════════════════════════════════════════════════════════════════════
-- Sleep check-in abuse CORRECTION — OPTIONAL, MANUAL ONLY.
--
-- ⚠️  DO NOT run automatically. Review the output of
--     scripts/checkin-abuse-report.sql first, adjust the numbers, and run
--     this inside a transaction on a staging branch before production.
--
-- What it does, per offending user/day:
--   1. Deletes the excess xp_ledger rows (keeps the earliest grant of each
--      day — the legitimate one).
--   2. Subtracts the excess XP from user_xp.total_xp.
--   3. Subtracts the excess coins from user_settings.coins.
--      NOTE: legacy grants did not write coins_amount to xp_ledger, so coin
--      excess is ESTIMATED at 5 coins per extra grant (CHECKIN_COINS). Verify
--      against the report before applying.
--   4. Rebuilds league_entries.xp for affected (profile, week) pairs by
--      subtracting the excess XP attributed to that ISO week.
--
-- Everything is wrapped in one transaction — review the NOTICE output, then
-- COMMIT or ROLLBACK manually.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ── Step 1+2: remove excess 'checkin' ledger rows and claw back XP/coins ────

create temporary table checkin_excess on commit drop as
with checkin_grants as (
  select
    l.id as ledger_id,
    l.profile_id,
    c.checkin_date,
    l.xp_amount,
    l.coins_amount,
    row_number() over (partition by l.profile_id, c.checkin_date order by l.id) as rn
  from xp_ledger l
  join daily_checkins c on c.id::text = l.source_id
  where l.source = 'checkin'
)
select *
from checkin_grants
where rn > 1;

-- Excess XP/coins per user (aggregated across all days).
create temporary table checkin_excess_totals on commit drop as
select
  profile_id,
  sum(xp_amount) as excess_xp,
  -- Prefer ledgered coins_amount; fall back to the 5-coin estimate per grant
  -- when the column was never populated for that row.
  sum(greatest(coins_amount, 5)) as excess_coins,
  count(*) as excess_grants
from checkin_excess
group by profile_id;

select * from checkin_excess_totals order by excess_coins desc;

-- Delete the excess ledger rows (audit trail of WHAT was removed is kept in
-- this transaction's output above; optionally export it first).
delete from xp_ledger l
using checkin_excess e
where l.id = e.ledger_id;

-- Claw back XP (never below zero).
update user_xp ux
set total_xp = greatest(0, ux.total_xp - t.excess_xp),
    updated_at = now()
from checkin_excess_totals t
where ux.profile_id = t.profile_id;

-- Claw back coins (never below zero).
update user_settings us
set coins = greatest(0, us.coins - t.excess_coins)
from checkin_excess_totals t
where us.profile_id = t.profile_id;

-- ── Step 3: rebuild league_entries for affected users/weeks ─────────────────
-- league_entries.xp is a per-(profile, ISO-week) aggregate. Recompute it from
-- the cleaned xp_ledger so standings self-heal. Adjust the week derivation to
-- your league reset rule if it differs (Monday-start ISO week assumed).

-- Example (commented out — verify the week math against league-new.ts first):
--
-- update league_entries le
-- set xp = sub.recomputed_xp
-- from (
--   select l.profile_id,
--          date_trunc('week', l.created_at)::date as week_start,
--          sum(l.xp_amount) as recomputed_xp
--   from xp_ledger l
--   group by l.profile_id, date_trunc('week', l.created_at)::date
-- ) sub
-- where le.profile_id = sub.profile_id
--   and le.week_start = sub.week_start
--   and le.profile_id in (select profile_id from checkin_excess_totals);

-- ── Step 4: duplicate 'checkin_streak' rows (rare; ledger key is per-day) ───
--
-- with streak_excess as (
--   select id
--   from (
--     select id,
--            row_number() over (partition by profile_id, source_id order by id) as rn
--     from xp_ledger
--     where source = 'checkin_streak'
--   ) s
--   where rn > 1
-- )
-- delete from xp_ledger l using streak_excess e where l.id = e.id;

-- ── Review before committing ────────────────────────────────────────────────
-- select * from checkin_excess_totals;
-- select profile_id, total_xp from user_xp where profile_id in (select profile_id from checkin_excess_totals);
-- select profile_id, coins from user_settings where profile_id in (select profile_id from checkin_excess_totals);

-- commit;   -- ← uncomment after review
rollback;    -- ← safe default: nothing is applied
