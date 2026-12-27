/**
 * E2E checks for DM/group message notifications.
 *
 * Run with the dev server up on http://localhost:3000 and the
 * 2026-12-27-message-notifications migration applied to the LOCAL db:
 *
 *   node --conditions=react-server --import tsx scripts/e2e-message-notifications.mjs
 *
 * Creates synthetic local profiles and deletes them afterwards. Verifies:
 *  1. 100 rapid DMs: DB rate limit caps sends (429) and exactly ONE grouped
 *     notification exists for the recipient, never for the sender.
 *  2. Non-friend DM (incl. by-username path) and non-member group send → 403.
 *  3. Group messages notify members once (grouped), not non-members,
 *     not banned members, not the sender; preview ≤ 80 chars.
 *  4. Forged sender/recipient/title fields in the request body are ignored
 *     (sender = session user, recipient = addressed friend, server title).
 *  5. No client request can create a notification directly
 *     (POST /api/notifications → 405; unauthenticated send → 401).
 *  6. Recipient with the chat open (fresh read marker) gets no notification;
 *     opening the conversation marks the grouped notification read.
 *  7. Daily cap: after 10 new message notifications/day the message is
 *     still delivered but no new bell row is created; updating an existing
 *     unread grouped notification still works.
 *  8. Recipient with notifications disabled gets no bell notification.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* defaults to localhost db in src/lib/db.ts */
}

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const CAFE_ID = process.env.DEV_PROFILE_ID ?? "0e719da0-f486-469c-b27f-9b3b5612fb50";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://localhost:5432/energyos",
});
const q = (sql, params = []) => pool.query(sql, params);

const { sendDirectMessage, sendDirectMessageByUsername, markDmRead } = await import(
  "../src/lib/db/messages.ts"
);
const { sendGroupMessage } = await import("../src/lib/db/groups.ts");
const appPool = (await import("../src/lib/db.ts")).default;

const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
const A = randomUUID(); // sender
const B = randomUUID(); // main recipient
const C = randomUUID(); // outsider / second sender
const D = randomUUID(); // fourth user / group owner
const SYNTHETICS = [A, B, C, D];
const dmKey = (x, y) => `dm:${[x, y].sort().join(":")}`;

let groupId = null;

async function clearBuckets(senderId) {
  await q(`delete from rate_limit_buckets where bucket_key like $1`, [`msg:${senderId}%`]);
}

async function unreadFor(userId, conversationKey) {
  const { rows } = await q(
    `select id, title, body, data, conversation_key from notifications
     where user_id = $1 and conversation_key = $2 and read_at is null and dismissed_at is null
     order by id desc`,
    [userId, conversationKey],
  );
  return rows;
}

async function dmBetween(x, y) {
  const { rows } = await q(
    `select count(*)::int as n from direct_messages
     where least(sender_id, recipient_id) = least($1, $2)
       and greatest(sender_id, recipient_id) = greatest($1, $2)`,
    [x, y],
  );
  return rows[0].n;
}

async function expectStatus(fn, status, label) {
  try {
    await fn();
  } catch (error) {
    assert.equal(error?.status, status, `${label}: expected ${status}, got ${error?.status} (${error?.message})`);
    return;
  }
  assert.fail(`${label}: expected rejection with ${status}`);
}

async function setup() {
  const people = [
    [A, "E2E Sender"],
    [B, "E2E Recipient"],
    [C, "E2E Outsider"],
    [D, "E2E Fourth"],
  ];
  for (const [id, name] of people) {
    await q(`insert into profiles (id, display_name, username) values ($1, $2, $3)`, [
      id,
      name,
      `e2emsg${suffix}${name.slice(4, 5).toLowerCase()}`,
    ]);
    await q(
      `insert into user_settings (profile_id, notifications_enabled) values ($1, true)`,
      [id],
    );
  }
  const friend = async (x, y) => {
    await q(
      `insert into friendships (requester_id, addressee_id, status, accepted_at)
       values ($1, $2, 'accepted', now())`,
      [x, y],
    );
  };
  await friend(A, B);
  await friend(A, D);
  await friend(B, C);
  await friend(B, D);
  await friend(CAFE_ID, A); // for the HTTP forged-fields phase

  const { rows } = await q(
    `insert into groups (name, created_by) values ('E2E Group', $1) returning id`,
    [D],
  );
  groupId = Number(rows[0].id);
  await q(`insert into group_members (group_id, profile_id, role) values ($1, $2, 'OWNER')`, [groupId, D]);
  await q(`insert into group_members (group_id, profile_id, role) values ($1, $2, 'MEMBER')`, [groupId, B]);
  // Banned member must not be notifiedRead.
  await q(
    `insert into group_members (group_id, profile_id, role, is_banned) values ($1, $2, 'MEMBER', true)`,
    [groupId, C],
  );
}

async function cleanup() {
  const ids = SYNTHETICS;
  await q(`delete from notifications where user_id = any($1::text[])`, [ids]).catch(() => {});
  await q(
    `delete from direct_messages where sender_id = any($1::text[]) or recipient_id = any($1::text[])
       or (sender_id = $2 and recipient_id = $3) or (sender_id = $3 and recipient_id = $2)`,
    [ids, CAFE_ID, A],
  ).catch(() => {});
  if (groupId) {
    await q(`delete from group_messages where group_id = $1`, [groupId]).catch(() => {});
    await q(`delete from group_reads where group_id = $1`, [groupId]).catch(() => {});
    await q(`delete from group_members where group_id = $1`, [groupId]).catch(() => {});
    await q(`delete from groups where id = $1`, [groupId]).catch(() => {});
  }
  await q(`delete from dm_reads where profile_id = any($1::text[]) or other_id = any($1::text[])`, [ids]).catch(() => {});
  await q(
    `delete from friendships where requester_id = any($1::text[]) or addressee_id = any($1::text[])
       or (requester_id = $2 and addressee_id = $3) or (requester_id = $3 and addressee_id = $2)`,
    [ids, CAFE_ID, A],
  ).catch(() => {});
  await q(`delete from user_settings where profile_id = any($1::text[])`, [ids]).catch(() => {});
  for (const id of [...ids, CAFE_ID]) {
    await q(`delete from rate_limit_buckets where bucket_key like $1`, [`msg:${id}%`]).catch(() => {});
  }
  await q(`delete from profiles where id = any($1::text[])`, [ids]).catch(() => {});
}

const DEV_HEADERS = { "x-dev-auth-bypass": "1", "Content-Type": "application/json" };

async function main() {
  await setup();
  try {
    // 1) 100 rapid DMs: rate limit + exactly one grouped notification.
    await clearBuckets(A);
    let ok = 0;
    let limited = 0;
    for (let i = 0; i < 100; i++) {
      try {
        await sendDirectMessage(A, B, `rapid ${i}`);
        ok++;
      } catch (error) {
        assert.equal(error?.status, 429, `rapid #${i} should be 429, got ${error?.status}`);
        limited++;
      }
    }
    assert.ok(ok >= 1 && ok <= 10, `expected 1..10 accepted in-window sends, got ${ok}`);
    assert.equal(ok + limited, 100);
    assert.equal(await dmBetween(A, B), ok, "only accepted messages are persisted");
    const grouped = await unreadFor(B, dmKey(A, B));
    assert.equal(grouped.length, 1, "exactly one unread grouped notification for recipient");
    assert.equal(Number(grouped[0].data.unreadCount), ok);
    if (ok > 1) assert.equal(grouped[0].title, `${ok} novas mensagens de E2E Sender`);
    assert.equal(grouped[0].body.length <= 80, true);
    assert.equal((await unreadFor(A, dmKey(A, B))).length, 0, "sender is never notified");
    console.log(`PASS 1 rapid-fire: accepted=${ok} rate-limited=${limited} grouped=1`);

    // 2) Non-friend / non-member → 403, nothing persisted.
    await clearBuckets(A);
    await expectStatus(() => sendDirectMessage(A, C, "hi outsider"), 403, "DM to non-friend");
    assert.equal(await dmBetween(A, C), 0);
    const { rows: cRows } = await q(`select username from profiles where id = $1`, [C]);
    await expectStatus(
      () => sendDirectMessageByUsername(A, cRows[0].username, "hi by username"),
      403,
      "DM by-username to non-friend",
    );
    assert.equal(await dmBetween(A, C), 0, "by-username must not store non-friend messages");
    await expectStatus(() => sendGroupMessage(A, groupId, "hi group"), 403, "group send by non-member");
    console.log("PASS 2 authorization: non-friend and non-member rejected with 403");

    // 3) Group sends: grouped notification for members only.
    await clearBuckets(D);
    await sendGroupMessage(D, groupId, "group one");
    await sendGroupMessage(D, groupId, "group two");
    await sendGroupMessage(D, groupId, "group three");
    let groupNotifs = await unreadFor(B, `group:${groupId}`);
    assert.equal(groupNotifs.length, 1);
    assert.equal(Number(groupNotifs[0].data.unreadCount), 3);
    assert.equal(groupNotifs[0].title, "3 novas mensagens de E2E Fourth em E2E Group");
    assert.equal((await unreadFor(C, `group:${groupId}`)).length, 0, "banned member not notified");
    assert.equal((await unreadFor(D, `group:${groupId}`)).length, 0, "group sender not notified");
    await clearBuckets(D);
    await sendGroupMessage(D, groupId, "x".repeat(200));
    groupNotifs = await unreadFor(B, `group:${groupId}`);
    assert.equal(groupNotifs.length, 1);
    assert.equal(Number(groupNotifs[0].data.unreadCount), 4);
    assert.ok(groupNotifs[0].body.length <= 80, "group preview capped at 80 chars");
    console.log("PASS 3 group notifications grouped, members-only, preview capped");

    // 4) Forged fields over HTTP are ignored (session sender, addressed recipient).
    await clearBuckets(CAFE_ID);
    const forgedRes = await fetch(`${BASE}/api/dm/${A}`, {
      method: "POST",
      headers: DEV_HEADERS,
      body: JSON.stringify({
        body: "forged test",
        senderId: B,
        recipientId: B,
        sender_id: B,
        recipient_id: B,
        title: "hack",
        notificationUserId: B,
        url: "https://evil.example/phish",
      }),
    });
    assert.equal(forgedRes.status, 200, `forged-field send status ${forgedRes.status}`);
    const forgedBody = await forgedRes.json();
    assert.equal(forgedBody.message.senderId, CAFE_ID);
    assert.equal(forgedBody.message.recipientId, A);
    const cafeNotifs = await unreadFor(A, dmKey(CAFE_ID, A));
    assert.equal(cafeNotifs.length, 1);
    assert.ok(cafeNotifs[0].title.startsWith("Mensagem de "), `server-built title: ${cafeNotifs[0].title}`);
    assert.equal(
      (await unreadFor(B, dmKey(CAFE_ID, A))).length,
      0,
      "forged recipient B must not be notified",
    );
    console.log("PASS 4 forged sender/recipient/title ignored");

    // 5) No direct client notification creation.
    const directRes = await fetch(`${BASE}/api/notifications`, {
      method: "POST",
      headers: DEV_HEADERS,
      body: JSON.stringify({
        userId: A,
        recipientId: A,
        type: "message",
        title: "direct",
        body: "direct",
        idempotencyKey: "direct-create-test",
      }),
    });
    assert.equal(directRes.status, 405, `POST /api/notifications should be 405, got ${directRes.status}`);
    const { rows: directRows } = await q(
      `select count(*)::int as n from notifications where idempotency_key = 'direct-create-test'`,
    );
    assert.equal(directRows[0].n, 0);
    const unauthRes = await fetch(`${BASE}/api/dm/${A}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "no auth" }),
    });
    assert.equal(unauthRes.status, 401, `unauthenticated DM send should be 401, got ${unauthRes.status}`);
    console.log("PASS 5 no direct client notification creation (405 / 401)");

    // 6) Chat open → no notification; opening marks grouped row read.
    await clearBuckets(A);
    await markDmRead(D, A);
    await sendDirectMessage(A, D, "while you are looking");
    assert.equal((await unreadFor(D, dmKey(A, D))).length, 0, "open chat suppresses notification");
    await q(
      `update dm_reads set read_at = now() - interval '60 seconds' where profile_id = $1 and other_id = $2`,
      [D, A],
    );
    await clearBuckets(A);
    await sendDirectMessage(A, D, "after leaving");
    let dNotifs = await unreadFor(D, dmKey(A, D));
    assert.equal(dNotifs.length, 1);
    await markDmRead(D, A);
    assert.equal((await unreadFor(D, dmKey(A, D))).length, 0, "opening marks notification read");
    console.log("PASS 6 open-chat suppression + mark-read on open");

    // 7) Daily cap: delivered, but no new bell row; updates still work.
    // B already has 2 message notifications today (A-conv + group-conv).
    await clearBuckets(C);
    await sendDirectMessage(C, B, "cap seed conversation");
    assert.equal((await unreadFor(B, dmKey(B, C))).length, 1);
    const { rows: todayRows } = await q(
      `select count(*)::int as n from notifications
       where user_id = $1 and type = 'message'
         and created_at >= ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo'`,
      [B],
    );
    const need = 10 - todayRows[0].n;
    for (let i = 0; i < need; i++) {
      await q(
        `insert into notifications (user_id, type, title, body, data, idempotency_key, conversation_key)
         values ($1, 'message', 'seed', 'seed', '{}'::jsonb, $2, $3)`,
        [B, `seed:${randomUUID()}`, `seed:${i}`],
      );
    }
    await clearBuckets(D);
    const beforeD = await dmBetween(D, B);
    await sendDirectMessage(D, B, "over the daily cap");
    assert.equal((await dmBetween(D, B)) , beforeD + 1, "message still delivered over cap");
    assert.equal((await unreadFor(B, dmKey(B, D))).length, 0, "no new notification over daily cap");
    await clearBuckets(A);
    const beforeCount = Number((await unreadFor(B, dmKey(A, B)))[0].data.unreadCount);
    await sendDirectMessage(A, B, "updates existing despite cap");
    const afterRows = await unreadFor(B, dmKey(A, B));
    assert.equal(afterRows.length, 1);
    assert.equal(Number(afterRows[0].data.unreadCount), beforeCount + 1, "update does not consume a slot");
    console.log("PASS 7 daily cap: delivered, creation skipped, updates allowed");

    // 8) Globally muted recipient gets no bell notification.
    await q(`update user_settings set notifications_enabled = false where profile_id = $1`, [D]);
    await clearBuckets(A);
    await q(
      `update dm_reads set read_at = now() - interval '60 seconds' where profile_id = $1 and other_id = $2`,
      [D, A],
    );
    await sendDirectMessage(A, D, "muted recipient");
    dNotifs = await unreadFor(D, dmKey(A, D));
    assert.equal(dNotifs.length, 0, "notifications_enabled=false suppresses bell row");
    await q(`update user_settings set notifications_enabled = true where profile_id = $1`, [D]);
    console.log("PASS 8 globally muted recipient not notified");

    console.log("\nALL MESSAGE-NOTIFICATION CHECKS PASSED");
  } finally {
    await cleanup().catch((error) => {
      console.error("cleanup failed:", error?.message ?? error);
    });
    await pool.end().catch(() => {});
    await appPool.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error("FAILED:", error);
  process.exitCode = 1;
});
