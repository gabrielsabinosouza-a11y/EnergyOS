-- Supports the daily-focus leaderboard overlap scan (sessions intersecting the
-- product day), which filters on ended_at/started_at rather than focus_date.
create index if not exists focus_sessions_leaderboard_overlap_idx
  on focus_sessions (ended_at)
  where ended_at is not null and duration_minutes > 0;
