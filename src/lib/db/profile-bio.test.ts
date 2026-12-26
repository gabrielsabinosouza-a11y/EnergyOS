import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import pool from "../db";
import { ForbiddenError } from "../errors";
import { parseBio, ValidationError } from "./validation";
import { getProfile, updateBio } from "./profiles";
import { getProfileData } from "./profile-data";

describe("parseBio", () => {
  it("trims and keeps plain text (quotes/apostrophes are not escaped)", () => {
    assert.equal(parseBio('  Olá, "mundo" & café!  '), 'Olá, "mundo" & café!');
    assert.equal(parseBio("it's me"), "it's me");
  });

  it("returns null for empty/whitespace so saving clears the bio", () => {
    assert.equal(parseBio(""), null);
    assert.equal(parseBio("   \n\t "), null);
  });

  it("rejects non-strings, >100 chars, HTML and control characters", () => {
    assert.throws(() => parseBio(123), ValidationError);
    assert.throws(() => parseBio(null), ValidationError);
    assert.throws(() => parseBio("a".repeat(101)), ValidationError);
    assert.equal(parseBio("a".repeat(100)), "a".repeat(100));
    assert.throws(() => parseBio("<script>alert(1)</script>"), ValidationError);
    assert.throws(() => parseBio("a < b"), ValidationError);
    assert.throws(() => parseBio("bad\u0000char"), ValidationError);
  });
});

// These tests INSERT/DELETE a disposable profile + subscription. They only run
// when explicitly opted in via RUN_DB_TESTS=1 against a local/disposable DB.
const describeDb = process.env.RUN_DB_TESTS === "1" ? describe : describe.skip;
const TEST_PROFILE_ID = "00000000-0000-4000-8000-0000000000b1";

describeDb("profile bio persistence", () => {
  before(async () => {
    await pool.query(`delete from profiles where id = $1`, [TEST_PROFILE_ID]);
    await pool.query(
      `insert into profiles (id, display_name, email, photo_url, role, bio)
       values ($1, 'Bio Tester', 'bio@test.local', 'data:image/png;base64,abc', 'user', null)`,
      [TEST_PROFILE_ID],
    );
    await pool.query(
      `insert into subscriptions (profile_id, provider, plan, status, access_until)
       values ($1, 'kiwify', 'monthly', 'active', now() + interval '30 days')`,
      [TEST_PROFILE_ID],
    );
  });

  after(async () => {
    await pool.query(`delete from profiles where id = $1`, [TEST_PROFILE_ID]);
  });

  it("premium can save, edit and clear while preserving other profile fields", async () => {
    const saved = await updateBio(TEST_PROFILE_ID, '  Foco "total" hoje!  ');
    assert.equal(saved.bio, 'Foco "total" hoje!');
    assert.equal(saved.isPremium, true);

    const reloaded = await getProfile(TEST_PROFILE_ID);
    assert.equal(reloaded.bio, 'Foco "total" hoje!');
    assert.equal(reloaded.displayName, "Bio Tester");
    assert.equal(reloaded.email, "bio@test.local");
    assert.equal(reloaded.photoUrl, "data:image/png;base64,abc");
    assert.equal(reloaded.role, "user");

    const edited = await updateBio(TEST_PROFILE_ID, "Bio editada");
    assert.equal(edited.bio, "Bio editada");

    const cleared = await updateBio(TEST_PROFILE_ID, "   ");
    assert.equal(cleared.bio, undefined);
    const row = await pool.query<{ bio: string | null }>(
      `select bio from profiles where id = $1`,
      [TEST_PROFILE_ID],
    );
    assert.equal(row.rows[0]?.bio, null);
  });

  it("blocks free users and hides expired bio without deleting it", async () => {
    await updateBio(TEST_PROFILE_ID, "Bio guardada");

    await pool.query(
      `update subscriptions set status = 'ended', access_until = now() - interval '1 day'
       where profile_id = $1`,
      [TEST_PROFILE_ID],
    );

    await assert.rejects(
      () => updateBio(TEST_PROFILE_ID, "tentativa free"),
      (error: unknown) => error instanceof ForbiddenError && error.status === 403,
    );

    const row = await pool.query<{ bio: string | null }>(
      `select bio from profiles where id = $1`,
      [TEST_PROFILE_ID],
    );
    assert.equal(row.rows[0]?.bio, "Bio guardada");

    const profileData = await getProfileData(TEST_PROFILE_ID);
    assert.equal(profileData.isPremium, false);
    assert.equal(profileData.bio, undefined);

    // Re-enabling Premium makes the preserved bio visible again.
    await pool.query(
      `update subscriptions set status = 'active', access_until = now() + interval '30 days'
       where profile_id = $1`,
      [TEST_PROFILE_ID],
    );
    const restored = await getProfileData(TEST_PROFILE_ID);
    assert.equal(restored.isPremium, true);
    assert.equal(restored.bio, "Bio guardada");
  });
});
