#!/usr/bin/env node

/**
 * scripts/kiwify-webhook-test.ts
 *
 * Local test script for Kiwify webhook events. Builds fake payloads, signs them
 * with HMAC-SHA1, and POSTs to the local webhook endpoint.
 *
 * Usage:
 *   npx ts-node scripts/kiwify-webhook-test.ts [event-type] [--url http://localhost:3000]
 *
 * Examples:
 *   npx ts-node scripts/kiwify-webhook-test.ts approved
 *   npx ts-node scripts/kiwify-webhook-test.ts renewed
 *   npx ts-node scripts/kiwify-webhook-test.ts canceled
 *   npx ts-node scripts/kiwify-webhook-test.ts bad-signature
 */

import { createHmac } from "node:crypto";
import { randomUUID } from "node:crypto";

const BASE_URL = process.argv.includes("--url")
  ? process.argv[process.argv.indexOf("--url") + 1]
  : "http://localhost:3000";

const WEBHOOK_TOKEN = process.env.KIWIFY_WEBHOOK_TOKEN || "test-webhook-token-12345";
const MONTHLY_PRODUCT_ID = process.env.KIWIFY_MONTHLY_PRODUCT_ID || "prod-monthly-123";
const ANNUAL_PRODUCT_ID = process.env.KIWIFY_ANNUAL_PRODUCT_ID || "prod-annual-456";

const TEST_PROFILE_ID = "test-profile-" + randomUUID().slice(0, 8);
const TEST_SUBSCRIPTION_ID = "sub-" + randomUUID().slice(0, 12);
const TEST_ORDER_ID = "order-" + randomUUID().slice(0, 12);
const TEST_EMAIL = "test@example.com";

interface WebhookPayload {
  webhook_event_type: string;
  order_id: string;
  subscription_id?: string;
  order_status?: string;
  email?: string;
  buyer_email?: string;
  Customer?: { id: string; email: string };
  Product?: { id: string };
  Subscription?: {
    id: string;
    customer_access?: {
      has_access: boolean;
      access_until: string;
    };
    start_date?: string;
    next_payment?: string;
  };
}

function buildPayload(eventType: string, overrides: Partial<WebhookPayload> = {}): WebhookPayload {
  const now = new Date();
  const accessUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const nextPayment = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  const base: WebhookPayload = {
    webhook_event_type: eventType,
    order_id: TEST_ORDER_ID,
    subscription_id: TEST_SUBSCRIPTION_ID,
    order_status: "paid",
    email: TEST_EMAIL,
    Customer: {
      id: "cust-" + randomUUID().slice(0, 8),
      email: TEST_EMAIL,
    },
    Product: {
      id: MONTHLY_PRODUCT_ID,
    },
    Subscription: {
      id: TEST_SUBSCRIPTION_ID,
      customer_access: {
        has_access: true,
        access_until: accessUntil,
      },
      start_date: now.toISOString(),
      next_payment: nextPayment,
    },
  };

  return { ...base, ...overrides };
}

function signPayload(payload: WebhookPayload): string {
  const body = JSON.stringify(payload);
  const signature = createHmac("sha1", WEBHOOK_TOKEN).update(body).digest("hex");
  return signature;
}

async function sendWebhook(
  eventType: string,
  payload: WebhookPayload,
  signature: string | null,
  description: string
): Promise<void> {
  const body = JSON.stringify(payload);
  const url = new URL("/api/kiwify/webhook", BASE_URL);
  if (signature) {
    url.searchParams.set("signature", signature);
  }

  console.log(`\
📤 ${description}`);
  console.log(`   Event: ${eventType}`);
  console.log(`   URL: ${url.toString()}`);
  console.log(`   Signature: ${signature ? signature.slice(0, 16) + "..." : "(none)"}`);

  try {
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body,
    });

    const result = await response.json();
    console.log(`   Status: ${response.status}`);
    console.log(`   Response: ${JSON.stringify(result)}`);

    if (response.ok) {
      console.log(`   ✅ Success`);
    } else {
      console.log(`   ❌ Failed`);
    }
  } catch (error) {
    console.error(`   ❌ Error:`, error instanceof Error ? error.message : error);
  }
}

async function runTests(): Promise<void> {
  const eventType = process.argv[2] || "all";

  console.log(`\
🧪 Kiwify Webhook Test Suite`);
  console.log(`   Base URL: ${BASE_URL}`);
  console.log(`   Token: ${WEBHOOK_TOKEN.slice(0, 16)}...`);
  console.log(`   Monthly Product: ${MONTHLY_PRODUCT_ID}`);
  console.log(`   Annual Product: ${ANNUAL_PRODUCT_ID}`);

  if (eventType === "all" || eventType === "approved") {
    const payload = buildPayload("order_approved", {
      order_status: "paid",
      Product: { id: MONTHLY_PRODUCT_ID },
    });
    const signature = signPayload(payload);
    await sendWebhook("order_approved", payload, signature, "✅ Valid: order_approved (monthly)");
  }

  if (eventType === "all" || eventType === "renewed") {
    const payload = buildPayload("subscription_renewed", {
      order_status: "paid",
      Product: { id: ANNUAL_PRODUCT_ID },
    });
    const signature = signPayload(payload);
    await sendWebhook("subscription_renewed", payload, signature, "✅ Valid: subscription_renewed (annual)");
  }

  if (eventType === "all" || eventType === "late") {
    const payload = buildPayload("subscription_late", {
      order_status: "pending",
    });
    const signature = signPayload(payload);
    await sendWebhook("subscription_late", payload, signature, "⚠️  Valid: subscription_late (renewal failed)");
  }

  if (eventType === "all" || eventType === "canceled") {
    const payload = buildPayload("subscription_canceled", {
      order_status: "paid",
      Subscription: {
        id: TEST_SUBSCRIPTION_ID,
        customer_access: {
          has_access: true,
          access_until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        },
      },
    });
    const signature = signPayload(payload);
    await sendWebhook("subscription_canceled", payload, signature, "🛑 Valid: subscription_canceled (keeps access)");
  }

  if (eventType === "all" || eventType === "refunded") {
    const payload = buildPayload("order_refunded", {
      order_status: "refunded",
    });
    const signature = signPayload(payload);
    await sendWebhook("order_refunded", payload, signature, "💸 Valid: order_refunded (revokes access)");
  }

  if (eventType === "all" || eventType === "chargeback") {
    const payload = buildPayload("chargeback", {
      order_status: "chargedback",
    });
    const signature = signPayload(payload);
    await sendWebhook("chargeback", payload, signature, "⚡ Valid: chargeback (revokes access)");
  }

  if (eventType === "all" || eventType === "bad-signature") {
    const payload = buildPayload("order_approved");
    await sendWebhook("order_approved", payload, "0000000000000000000000000000000000000000", "❌ Invalid: bad signature (expect 401)");
  }

  if (eventType === "all" || eventType === "duplicate") {
    const payload = buildPayload("order_approved");
    const signature = signPayload(payload);
    console.log(`\
📤 Sending duplicate (should be idempotent)...`);
    await sendWebhook("order_approved", payload, signature, "🔄 Valid: order_approved (first)");
    await new Promise((r) => setTimeout(r, 500));
    await sendWebhook("order_approved", payload, signature, "🔄 Valid: order_approved (duplicate - expect 200 with duplicate=true)");
  }

  if (eventType === "all" || eventType === "unmatched") {
    const payload = buildPayload("order_approved", {
      email: "unmatched-" + randomUUID().slice(0, 8) + "@example.com",
      Customer: {
        id: "cust-" + randomUUID().slice(0, 8),
        email: "unmatched-" + randomUUID().slice(0, 8) + "@example.com",
      },
    });
    const signature = signPayload(payload);
    await sendWebhook("order_approved", payload, signature, "❓ Valid: order_approved (unmatched email - parks as pending)");
  }

  console.log(`\
✅ Test suite complete\
`);
}

runTests().catch((error) => {
  console.error("Test suite failed:", error);
  process.exit(1);
});
