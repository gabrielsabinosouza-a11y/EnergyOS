import pool from "../db";
import { parseProfileId } from "./validation";

/**
 * Persistent per-user quota for signed Cloudinary upload grants.
 *
 * Each row counts how many upload signatures a profile has been granted on a
 * given UTC day. The counter lives in Postgres so the limit holds across
 * serverless instances — unlike the process-local rate limiter.
 */
export const MEDIA_SIGN_DAILY_QUOTA = 200;

/**
 * Atomically consumes one upload-signature grant for the profile's current
 * UTC day. Returns false when the daily quota is already exhausted.
 */
export async function consumeMediaSignGrant(profileId: string): Promise<boolean> {
  parseProfileId(profileId);
  const result = await pool.query(
    `insert into media_sign_grants (profile_id, day, grant_count)
     values ($1, (now() at time zone 'utc')::date, 1)
     on conflict (profile_id, day)
     do update set grant_count = media_sign_grants.grant_count + 1
     where media_sign_grants.grant_count < $2
     returning grant_count`,
    [profileId, MEDIA_SIGN_DAILY_QUOTA],
  );
  return result.rows.length > 0;
}
