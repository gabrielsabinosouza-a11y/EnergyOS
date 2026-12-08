import pool from "../db";
import { rankByTier, rankForLevel } from "@/lib/ranks";
import { levelFromXP } from "@/lib/xp-levels";
import { APP_TIMEZONE } from "@/lib/db/dates";
import type { DailyFocusResponseRow } from "@/lib/daily-focus-leaderboard";

interface DailyFocusRow {
  bucket: "top" | "viewer";
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  badge: "TOP 1" | "CREATOR" | null;
  total_xp: number | string | null;
  total_minutes: number | string;
  reached_at: Date | string;
  visible: boolean;
  rank: number | string;
}

export async function getDailyFocusLeaderboardRows(
  viewerId: string,
  date: string,
  requestedCount: number,
): Promise<DailyFocusResponseRow[]> {
  const result = await pool.query<DailyFocusRow>(
    `with bounds as (
       select ($1::date::timestamp at time zone $4) as day_start,
              (($1::date + 1)::timestamp at time zone $4) as day_end
     ),
     clips as (
       select p.id as user_id,
              p.display_name,
              p.photo_url as avatar_url,
              case
                when p.role in ('admin', 'owner') then 'CREATOR'
                when coalesce(p.times_top_1_global, 0) > 0 then 'TOP 1'
                else null
              end as badge,
              coalesce(ux.total_xp, 0) as total_xp,
              extract(epoch from (
                least(fs.ended_at, b.day_end)
                - greatest(
                    coalesce(fs.started_at, fs.ended_at - make_interval(mins => fs.duration_minutes)),
                    b.day_start
                  )
              )) as clip_seconds,
              fs.ended_at,
              coalesce(us.daily_focus_ranking_visible, true) as visible
         from focus_sessions fs
         join profiles p on p.id = fs.profile_id
         left join user_settings us on us.profile_id = fs.profile_id
         left join user_xp ux on ux.profile_id = p.id
         cross join bounds b
        where fs.ended_at is not null
          and fs.duration_minutes > 0
          and (fs.status is null or fs.status::text = 'completed')
          and (fs.end_reason is null or fs.end_reason = 'completed')
          and fs.ended_at > b.day_start
          and coalesce(fs.started_at, fs.ended_at) < b.day_end
     ),
     daily_totals as (
       select user_id,
              max(display_name) as display_name,
              max(avatar_url) as avatar_url,
              max(badge) as badge,
              max(total_xp) as total_xp,
              floor(sum(clip_seconds) / 60)::int as total_minutes,
              max(ended_at) as reached_at,
              bool_or(visible) as visible
         from clips
        group by user_id
       having floor(sum(clip_seconds) / 60) > 0
     ),
     public_ranked as (
       select daily_totals.*,
              row_number() over (order by total_minutes desc, reached_at asc, user_id asc)::int as rank
         from daily_totals
        where visible
     ),
     private_ranked as (
       select daily_totals.*,
              row_number() over (order by total_minutes desc, reached_at asc, user_id asc)::int as rank
         from daily_totals
     ),
     response_rows as (
       select 'top'::text as bucket, user_id, display_name, avatar_url, badge,
              total_xp, total_minutes, reached_at, visible, rank
         from public_ranked
        where rank <= $3
       union all
       select 'viewer'::text as bucket, user_id, display_name, avatar_url, badge,
              total_xp, total_minutes, reached_at, visible, rank
         from public_ranked
        where user_id = $2
       union all
       select 'viewer'::text as bucket, user_id, display_name, avatar_url, badge,
              total_xp, total_minutes, reached_at, visible, rank
         from private_ranked
        where user_id = $2 and not visible
     )
     select bucket, user_id, display_name, avatar_url, badge, level,
            total_minutes, reached_at, visible, rank
       from response_rows
      order by case when bucket = 'top' then 0 else 1 end, rank`,
    [date, viewerId, requestedCount, APP_TIMEZONE],
  );

  return result.rows.map((row) => ({
    bucket: row.bucket,
    userId: row.user_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    badge: row.badge,
    rankTitle: rankByTier(rankForLevel(levelFromXP(Number(row.total_xp ?? 0)).level)).name,
    totalMinutes: Number(row.total_minutes),
    reachedAt: typeof row.reached_at === "string" ? row.reached_at : row.reached_at.toISOString(),
    visible: row.visible,
    rank: Number(row.rank),
  }));
}
