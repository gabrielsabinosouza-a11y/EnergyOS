/* energyOS service worker — offline shell + local reminders channel.
 * Kept intentionally dependency-free (plain ES5-ish JS) because it is served
 * as a static file from /public. */
const VERSION = "energyos-v2";
const CORE_ASSETS = [
  "/",
  "/Icons_energy_OS/logo.png",
  "/Icons_energy_OS/icon-192.png",
  "/Icons_energy_OS/icon-512.png",
  "/Icons_energy_OS/apple-touch-icon.png",
  "/Icons_energy_OS/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* ============================================================
   CACHE STRATEGY: Network-first for everything, with versioning.
   Never cache /api/* routes (auth/session state). Always clone the
   network response before reading/caching it, so the original can
   be safely consumed by the caller.
   ============================================================ */

function shouldBypass(request) {
  if (request.method !== "GET") return true;
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) return true;
  if (url.origin !== self.location.origin) return true; // skip cross-origin (Google APIs, CDNs, etc.)
  return false;
}

// Cache versioning: each deployment bumps VERSION, old caches auto-cleaned on activate.
function cacheNameFor(request) {
  // All requests get the same VERSION cache; we only store non-API stuff.
  return VERSION;
}

/* Network-first fetch: fetch from network, clone for cache, return response.
   This eliminates the "Response body is already used" clone error because
   we always clone the network response immediately after receiving it,
   before any code reads the body. The returned Response has its body still
   fresh for the caller. */
self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Bypass all API requests, cross-origin, and non-GET methods.
  if (shouldBypass(request)) return;

  // Navigations: network-first with offline fallback.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          // Clone immediately for cache; the caller still gets a fresh body.
          const copy = res.clone();
          if (res.ok) caches.open(VERSION).then((cache) => cache.put("/", copy));
          return res;
        })
        .catch(() =>
          caches.match("/").then((r) => r || new Response("Offline", { status: 503, headers: { "Content-Type": "text/html" } }))
        )
    );
    return;
  }

  // Same-origin static assets: network-first (so updates are immediate),
  // but we cache the clone so future offline works. This also avoids the
  // clone-race because we never call .clone() on a cached response whose
  // body may already be consumed.
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (!res.ok) return res; // don't cache errors
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put(request, copy));
        return res;
      })
      .catch(() => caches.match(request).then((r) => r || new Response("Offline", { status: 503 })))
  );
});

/* Local-reminder channel: the app posts {type:"REMINDER", ...} and the SW
 * renders it as an OS notification. This also makes the notification appear
 * when the app is open but its tab is hidden. */
self.addEventListener("message", (event) => {
  if (!event || !event.data || event.data.type !== "REMINDER") return;
  const { title, body, tag, icon } = event.data;
  try {
    self.registration.showNotification(title || "energyOS", {
      body: body || "",
      tag: tag || "reminder",
      icon: icon || "/Icons_energy_OS/icon-192.png",
      badge: "/Icons_energy_OS/icon-192.png",
      data: { url: event.data.url || "/dashboard" },
    });
  } catch { /* notifications unavailable */ }
});

self.addEventListener("notificationclick", (event) => {
  const data = event.notification.data || {};
  const base = data.url || "/dashboard";
  event.notification.close();
  broadcastEngagement(data, "clicked");
  // Deep link carries the delivery key so the page can also report the click
  // (the SW itself has no auth token for /api/*).
  const target = data.deliveryKey ? appendParam(base, "reminder", data.deliveryKey) : base;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});

/* ============================================================
   WEB PUSH (Premium Smart Reminders): pushes arrive even with
   the tab closed. Payload JSON: {title, body, tag, url, icon,
   deliveryKey, settingsUrl}.
   ============================================================ */

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch { /* malformed payload */ }
  if (!payload || !payload.title) return;
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body || "",
      tag: payload.tag || "premium-reminder",
      icon: payload.icon || "/Icons_energy_OS/icon-192.png",
      badge: "/Icons_energy_OS/icon-192.png",
      data: {
        url: payload.url || "/dashboard",
        deliveryKey: payload.deliveryKey,
        settingsUrl: payload.settingsUrl,
      },
      requireInteraction: false,
    })
  );
});

// Only user dismissals reach here; notificationclick sets data.clicked first.
self.addEventListener("notificationclose", (event) => {
  const data = event.notification.data || {};
  if (data.clicked) return;
  broadcastEngagement(data, "dismissed");
});

/**
 * Engagement goes through the page (which holds the auth token): the SW has
 * no Firebase ID token, so /api/push/events is called by the app after it
 * receives this message or sees the ?reminder= URL param.
 */
function broadcastEngagement(data, event) {
  if (!data || !data.deliveryKey) return;
  if (event === "clicked") data.clicked = true;
  const message = { type: "REMINDER_ENGAGEMENT", deliveryKey: data.deliveryKey, event: event };
  try {
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        try { client.postMessage(message); } catch { /* client gone */ }
      }
    });
  } catch { /* best-effort */ }
}

function appendParam(url, key, value) {
  try {
    const parsed = new URL(url, self.location.origin);
    parsed.searchParams.set(key, value);
    return parsed.pathname + parsed.search;
  } catch { return url; }
}