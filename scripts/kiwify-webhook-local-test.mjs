import { createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";

const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const endpoint = new URL(process.env.KIWIFY_LOCAL_TEST_URL ?? "http://127.0.0.1:3000/api/kiwify/webhook");
const databaseUrl = process.env.DATABASE_URL;

if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") {
  throw new Error("Refusing to run the Kiwify test in a production environment.");
}
if (endpoint.protocol !== "http:" || !localHosts.has(endpoint.hostname) || endpoint.pathname !== "/api/kiwify/webhook") {
  throw new Error("The webhook test target must be the local /api/kiwify/webhook endpoint.");
}
if (!databaseUrl) throw new Error("DATABASE_URL must point to a local test database.");

const database = new URL(databaseUrl);
if (!localHosts.has(database.hostname)) {
  throw new Error("Refusing to run the Kiwify test against a non-local database.");
}

const secret = process.env.KIWIFY_WEBHOOK_TOKEN;
const monthlyProductId = process.env.KIWIFY_MONTHLY_PRODUCT_ID;
const annualProductId = process.env.KIWIFY_ANNUAL_PRODUCT_ID;
const profileId = process.env.KIWIFY_LOCAL_TEST_PROFILE_ID;
if (!secret || !monthlyProductId || !annualProductId || !profileId) {
  throw new Error("Set KIWIFY_WEBHOOK_TOKEN, both Premium product IDs, and KIWIFY_LOCAL_TEST_PROFILE_ID.");
}

const pool = new Pool({ connectionString: databaseUrl });
const client = await pool.connect();

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function getAccountSnapshot() {
  const result = await client.query(
    `select coalesce(settings.coins, 0)::integer as coins,
            coalesce(xp.total_xp, 0)::integer as total_xp,
            (select count(*)::integer from user_decorations where profile_id = profile.id) as decorations
     from profiles profile
     left join user_settings settings on settings.profile_id = profile.id
     left join user_xp xp on xp.profile_id = profile.id
     where profile.id = $1`,
    [profileId],
  );
  assert(result.rows[0], "The selected local profile does not exist.");
  return result.rows[0];
}

async function sendEvent(eventType, subscriptionId, orderId, productId, accessUntil, orderStatus, hasAccess) {
  const payload = {
    webhook_event_type: eventType,
    order_id: orderId,
    subscription_id: subscriptionId,
    order_status: orderStatus,
    Product: { product_id: productId },
    Subscription: {
      id: subscriptionId,
      start_date: new Date().toISOString(),
      next_payment: accessUntil,
      customer_access: { has_access: hasAccess, access_until: accessUntil },
    },
    Customer: { email: "local-webhook-test@example.invalid" },
    TrackingParameters: { s1: profileId },
  };
  const body = JSON.stringify(payload);
  const signature = createHmac("sha1", secret).update(body).digest("hex");
  const url = new URL(endpoint);
  url.searchParams.set("signature", signature);
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  const result = await response.json();
  assert(response.ok && result.ok === true, `Webhook event ${eventType} failed: HTTP ${response.status}`);
  return result;
}

async function assertStatus(subscriptionId, expected) {
  const result = await client.query(
    `select status, access_until
     from subscriptions
     where provider = 'kiwify' and provider_subscription_id = $1 and profile_id = $2`,
    [subscriptionId, profileId],
  );
  assert(result.rows[0]?.status === expected, `Expected ${subscriptionId} to be ${expected}; got ${result.rows[0]?.status ?? "missing"}.`);
  return result.rows[0];
}

async function assertAccountUnchanged(before) {
  const after = await getAccountSnapshot();
  assert(
    before.coins === after.coins && before.total_xp === after.total_xp && before.decorations === after.decorations,
    "Webhook processing changed coins, XP, or purchased decorations.",
  );
}

const accountBefore = await getAccountSnapshot();
const suffix = randomUUID();
const paidThrough = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const firstSubscription = `local-refund-test-${suffix}`;
const secondSubscription = `local-new-purchase-test-${suffix}`;

try {
  const profile = await client.query(`select 1 from profiles where id = $1`, [profileId]);
  assert(profile.rows[0], "The selected local profile does not exist.");

  await sendEvent("order_approved", firstSubscription, `approved-${suffix}`, monthlyProductId, paidThrough, "paid", true);
  await assertStatus(firstSubscription, "active");

  await sendEvent("subscription_canceled", firstSubscription, `canceled-${suffix}`, monthlyProductId, paidThrough, "canceled", false);
  const canceled = await assertStatus(firstSubscription, "canceled");
  assert(new Date(canceled.access_until).getTime() > Date.now(), "Cancellation removed access before the paid period ended.");

  const lateApproval = await sendEvent("order_approved", firstSubscription, `late-approval-${suffix}`, monthlyProductId, paidThrough, "paid", true);
  assert(lateApproval.stale === true, "A late approval was not marked stale after cancellation.");
  await assertStatus(firstSubscription, "canceled");

  await sendEvent("order_refunded", firstSubscription, `refund-${suffix}`, monthlyProductId, paidThrough, "refunded", false);
  await assertStatus(firstSubscription, "ended");

  const postRefundApproval = await sendEvent("order_approved", firstSubscription, `post-refund-${suffix}`, monthlyProductId, paidThrough, "paid", true);
  assert(postRefundApproval.stale === true, "A late approval was not marked stale after refund.");
  await assertStatus(firstSubscription, "ended");

  await sendEvent("order_approved", secondSubscription, `new-purchase-${suffix}`, annualProductId, paidThrough, "paid", true);
  await assertStatus(secondSubscription, "active");
  await sendEvent("chargeback", secondSubscription, `chargeback-${suffix}`, annualProductId, paidThrough, "chargedback", false);
  await assertStatus(secondSubscription, "ended");

  await assertAccountUnchanged(accountBefore);
  console.log("Local Kiwify event sequence passed; coins, XP, and purchased decorations were unchanged.");
} finally {
  client.release();
  await pool.end();
}
