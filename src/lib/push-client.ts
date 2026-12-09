"use client";

import { api } from "./api-client";

/**
 * Client-side Web Push plumbing for Premium Smart Reminders.
 * Subscription lives in push_subscriptions (server); VAPID keys come from env.
 */

export type ReminderEngagementEvent = "opened" | "clicked" | "dismissed";

export interface PushStatus {
  configured: boolean;
  publicKey: string | null;
}

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export async function getPushStatus(): Promise<PushStatus> {
  try {
    return await api.getPushStatus();
  } catch {
    return { configured: false, publicKey: null };
  }
}

/**
 * Requests notification permission (if needed) and subscribes this browser to
 * web push. Returns a friendly error key when unsupported/denied/not-configured.
 */
export async function subscribeToPush(): Promise<{ ok: boolean; reason?: "unsupported" | "denied" | "not_configured" | "error" }> {
  if (!pushSupported()) return { ok: false, reason: "unsupported" };
  try {
    let permission = Notification.permission;
    if (permission === "default") {
      permission = await Notification.requestPermission();
    }
    if (permission !== "granted") return { ok: false, reason: "denied" };

    const status = await getPushStatus();
    if (!status.configured || !status.publicKey) return { ok: false, reason: "not_configured" };

    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(status.publicKey).buffer as ArrayBuffer,
      }));

    const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const endpoint = json.endpoint;
    const keys = json.keys;
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return { ok: false, reason: "error" };
    }
    await api.subscribePush({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } });
    window.dispatchEvent(new Event("energyos:push-changed"));
    return { ok: true };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export async function unsubscribePush(): Promise<void> {
  if (!pushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      const json = subscription.toJSON() as { endpoint?: string };
      if (json.endpoint) {
        await api.unsubscribePush(json.endpoint).catch(() => { /* row may already be gone */ });
      }
      await subscription.unsubscribe();
    }
    window.dispatchEvent(new Event("energyos:push-changed"));
  } catch { /* best-effort */ }
}

/** Reports a reminder engagement event with the user's auth token. */
export function reportReminderEngagement(deliveryKey: string, event: ReminderEngagementEvent): void {
  void api.reportReminderEvent(deliveryKey, event).catch(() => { /* metrics are best-effort */ });
}

interface ReminderEngagementMessage {
  type: "REMINDER_ENGAGEMENT";
  deliveryKey: string;
  event: ReminderEngagementEvent;
}

function isEngagementMessage(data: unknown): data is ReminderEngagementMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === "REMINDER_ENGAGEMENT" &&
    typeof (data as { deliveryKey?: unknown }).deliveryKey === "string"
  );
}

/**
 * Global listener: forwards SW engagement messages to /api/push/events and
 * picks up clicks that landed as ?reminder=<deliveryKey> deep links.
 * Installs once per page load; safe to call from any mounted component.
 */
export function installReminderEngagementListener(): void {
  if (typeof window === "undefined") return;
  const w = window as Window & { __reminderEngagementInstalled?: boolean };
  if (w.__reminderEngagementInstalled) return;
  w.__reminderEngagementInstalled = true;

  navigator.serviceWorker?.addEventListener("message", (event) => {
    if (isEngagementMessage(event.data)) {
      reportReminderEngagement(event.data.deliveryKey, event.data.event);
    }
  });

  try {
    const url = new URL(window.location.href);
    const deliveryKey = url.searchParams.get("reminder");
    if (deliveryKey) {
      reportReminderEngagement(deliveryKey, "clicked");
      url.searchParams.delete("reminder");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  } catch { /* ignore malformed URLs */ }
}
