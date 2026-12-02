-- ═══════════════════════════════════════════════════════════════════════════
-- Sleep check-in abuse report — READ ONLY.
--
-- Finds users who received more than one daily check-in reward on the same
-- product day, and quantifies the excess coins/XP.
--
-- Reward ledger sources written by the check-in flow (src/lib/db/checkins.ts
-- + src/lib/db/checkin-rewards.ts):
--   source = 'checkin'         → base reward, source_id = daily_checkins.id
--   source = 'checkin_streak'  → streak bonus,  source_id = YYYYMMDD (text)
--
-- A legitimate day has AT MOST one 'checkin' row and one 'checkin_streak' row
-- per user. Anything beyond that is excess.
--
-- Run against production/Neon read replica or a staging branch. Do NOT apply
-- corrections from this file — see checkin-abuse-correct.sql.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1) Users with more than one check-in ROW on the same day ────────────────
-- (Only possible if the unique (profile_id, checkin_date) constraint was
-- missing when the rows were written.)

select
  profile_id,
  checkin_date,
  count(*) as checkin_rows,
  array_agg(id order by id) as row_ids
from daily_checkins
group by profile_id, checkin_date
having count(*) > 1
order by checkin_rows desc, profile_id;

-- ── 2) Users with more than one 'checkin' reward on the same day ────────────
-- Joins xp_ledger.source_id (daily_checkins.id stored as text) back to the
-- check-in row to recover the product day.

with checkin_grants as (
  select
    l.profile_id,
    c.checkin_date,
    l.id as ledger_id,
    l.xp_amount,
    l.coins_amount,
    l.created_at
  from xp_ledger l
  join daily_checkins c
    on c.id::text = l.source_id
  where l.source = 'checkin'
),
ranked as (
  select
    *,
    row_number() over (partition by profile_id, checkin_date order by ledger_id) as rn
  from checkin_grants
)
select
  profile_id,
  checkin_date,
  count(*) as grants,
  sum(xp_amount) as total_xp,
  sum(coins_amount) as ledgered_coins,
  -- Excess = everything after the first grant of the day.
  sum(xp_amount) filter (where rn > 1) as excess_xp,
  sum(coins_amount) filter (where rn > 1) as excess_ledgered_coins,
  -- Legacy grants predate coins_amount auditing; estimate 5 coins per excess
  -- grant (CHECKIN_COINS in src/lib/daily-limits.ts).
  (count(*) filter (where rn > 1)) * 5 as estimated_excess_coins
from ranked
group by profile_id, checkin_date
having count(*) > 1
order by profile_id, checkin_date;

-- ── 3) Duplicate 'checkin_streak' bonuses on the same day ───────────────────
-- source_id is the YYYYMMDD product-day key, so duplicates would mean the
-- per-day ledger dedupe failed.

with streak_grants as (
  select
    profile_id,
    source_id as day_key,
    id as ledger_id,
    xp_amount,
    created_at,
    row_number() over (partition by profile_id, source_id order by id) as rn
  from xp_ledger
  where source = 'checkin_streak'
)
select
  profile_id,
  day_key,
  count(*) as grants,
  sum(xp_amount) filter (where rn > 1) as excess_xp
from streak_grants
group by profile_id, day_key
having count(*) > 1
order by profile_id, day_key;

-- ── 4) Per-user abuse summary ───────────────────────────────────────────────
-- One row per offending user: total excess XP and estimated excess coins.

with checkin_grants as (
  select l.profile_id, c.checkin_date, l.id as ledger_id, l.xp_amount, l.coins_amount
  from xp_ledger l
  join daily_checkins c on c.id::text = l.source_id
  where l.source = 'checkin'
),
ranked as (
  select *, row_number() over (partition by profile_id, checkin_date order by ledger_id) as rn
  from checkin_grants
),
excess as (
  select
    profile_id,
    sum(xp_amount) filter (where rn > 1) as excess_xp,
    sum(coins_amount) filter (where rn > 1)
      + (count(*) filter (where rn > 1)) * 5 as estimated_excess_coins,
    count(*) filter (where rn > 1) as excess_grants
  from ranked
  group by profile_id
)
select *
from excess
where excess_grants > 0
order by estimated_excess_coins desc, excess_xp desc;
