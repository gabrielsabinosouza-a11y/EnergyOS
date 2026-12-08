# Daily focus leaderboard

`GET /api/social/daily-focus?limit=50` returns the daily focus leaderboard for
the authenticated user. `limit` is clamped to 1–50 and defaults to 50.

The response contains the user's local `date`, `timezone`, and ISO `resetAt`,
the public `top` entries, and `yourPosition`. Public entries contain only
`userId`, `displayName`, `avatarUrl`, `badge`, `totalMinutes`, `rank`, and
`isCurrentUser`. `yourPosition` is personalized and also includes the viewer's
own public fields when their privacy setting is off; it is never included in
another user's public list.

The aggregate reads only ended, positive-duration sessions whose persisted
status and end reason identify them as completed. `duration_minutes` is stored
by the server after validating elapsed time against server timestamps and the
session target; the endpoint does not accept a client-supplied duration. A
database trigger stores `focus_date` from `ended_at` in the profile's saved
timezone (default `America/Sao_Paulo`), and the endpoint aggregates by that
server-derived local date. Ranking is by total minutes,
then the time that total was reached, then user ID for deterministic ordering.
The query is separate from the weekly Liga ranking.

`user_settings.daily_focus_ranking_visible` defaults to `true`. Opted-out users
are excluded from the public ranking, but the authenticated response still
returns their own private rank and total. The endpoint sends a private 15-second
HTTP cache policy; the UI polls every 30 seconds.

Migration `2026-12-02-social-daily-focus.sql` adds the visibility preference,
the session-local date trigger, and `focus_sessions_daily_leaderboard_idx` on
`(focus_date, profile_id)` for the indexed daily aggregate.
