/**
 * Web Push delivery (VAPID). Configured via env vars:
 *  - PUSH_VAPID_PUBLIC_KEY / NEXT_PUBLIC_PUSH_VAPID_PUBLIC_KEY (client + server)
 *  - PUSH_VAPID_PRIVATE_KEY (server only)
 *  - PUSH_VAPID_SUBJECT (mailto: contact, defaults to the support address)
 *
 * Generate keys once with: npx web-push generate-vapid-keys
 */
import * as webpush from "web-push";

let configured = false;

function publicKey(): string | null {
  return process.env.PUSH_VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_PUSH_VAPID_PUBLIC_KEY ?? null;
}

/** Public key for the client's PushManager.subscribe call. */
export function vapidPublicKeyForClient(): string | null {
  return publicKey();
}

export function isPushConfigured(): boolean {
  return Boolean(publicKey() && process.env.PUSH_VAPID_PRIVATE_KEY);
}

function ensureConfigured(): boolean {
  if (configured) return true;
  const pub = publicKey();
  const priv = process.env.PUSH_VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.PUSH_VAPID_SUBJECT || "mailto:support@energyos.app", pub, priv);
  configured = true;
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  icon?: string;
  /** delivery_key from premium_reminder_events — used for engagement tracking. */
  deliveryKey?: string;
  settingsUrl?: string;
}

export interface PushSendResult {
  sent: number;
  /** Endpoints gone (404/410) or rejected 3+ times — caller disables them. */
  deadEndpoints: string[];
  errors: Array<{ endpoint: string; message: string }>;
}

const MAX_FAILURES = 3;

export async function sendPush(
  subscriptions: Array<{ endpoint: string; p256dh: string; auth: string }>,
  payload: PushPayload,
): Promise<PushSendResult> {
  const result: PushSendResult = { sent: 0, deadEndpoints: [], errors: [] };
  if (!ensureConfigured() || subscriptions.length === 0) return result;

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), {
          TTL: 3600,
        });
        result.sent += 1;
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        const message = error instanceof Error ? error.message : String(error);
        // 404/410 = subscription expired (browser uninstalled, permission
        // revoked); repeated failures also retire the endpoint.
        if (statusCode === 404 || statusCode === 410) {
          result.deadEndpoints.push(sub.endpoint);
        } else {
          result.errors.push({ endpoint: sub.endpoint, message });
        }
      }
    }),
  );
  return result;
}

export const PUSH_MAX_FAILURES = MAX_FAILURES;
