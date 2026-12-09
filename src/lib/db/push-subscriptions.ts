import pool from "../db";
import { parseProfileId } from "./validation";

export interface PushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function getActiveSubscriptions(profileId: string): Promise<PushSubscriptionRow[]> {
  parseProfileId(profileId);
  const result = await pool.query<PushSubscriptionRow>(
    `select endpoint, p256dh, auth
     from push_subscriptions
     where profile_id = $1 and disabled_at is null
     order by created_at desc`,
    [profileId],
  );
  return result.rows;
}

export async function upsertSubscription(input: {
  profileId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}): Promise<void> {
  parseProfileId(input.profileId);
  await pool.query(
    `insert into push_subscriptions (profile_id, endpoint, p256dh, auth, user_agent, disabled_at, failure_count)
     values ($1, $2, $3, $4, $5, null, 0)
     on conflict (endpoint) do update
       set profile_id = excluded.profile_id,
           p256dh = excluded.p256dh,
           auth = excluded.auth,
           user_agent = excluded.user_agent,
           disabled_at = null,
           failure_count = 0,
           created_at = now()`,
    [input.profileId, input.endpoint, input.p256dh, input.auth, input.userAgent ?? null],
  );
}

export async function removeSubscription(profileId: string, endpoint: string): Promise<void> {
  parseProfileId(profileId);
  await pool.query(`delete from push_subscriptions where profile_id = $1 and endpoint = $2`, [profileId, endpoint]);
}

export async function markSubscriptionFailures(endpoints: string[], failures: Array<{ endpoint: string; message: string }>): Promise<void> {
  if (endpoints.length > 0) {
    // 404/410 — the endpoint is gone for good.
    await pool.query(
      `update push_subscriptions set disabled_at = now() where endpoint = any($1::text[])`,
      [endpoints],
    );
  }
  for (const failure of failures) {
    await pool.query(
      `update push_subscriptions
       set failure_count = failure_count + 1,
           disabled_at = case when failure_count + 1 >= 3 then now() else disabled_at end
       where endpoint = $1`,
      [failure.endpoint],
    );
  }
}
