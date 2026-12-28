"use client";

import posthog from "posthog-js";

const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";

let initialized = false;

export function initAnalytics() {
  if (initialized || typeof window === "undefined" || !POSTHOG_KEY) return;
  initialized = true;
  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    // Pageviews per route give feature-level usage; autocapture covers clicks.
    capture_pageview: true,
    capture_pageleave: true,
    autocapture: true,
    // Privacy: never send form contents or typed text; mask everything.
    mask_all_text: true,
    mask_all_element_attributes: true,
    session_recording: {
      maskAllInputs: true,
    },
    loaded: (ph) => {
      if (process.env.NODE_ENV === "development") ph.debug();
    },
  });
}

/** Identify by internal profile ID only — never email/name/bio. */
export function identifyUser(profileId: string) {
  if (!POSTHOG_KEY || typeof window === "undefined") return;
  posthog.identify(profileId);
}

export function resetAnalytics() {
  if (!POSTHOG_KEY || typeof window === "undefined") return;
  posthog.reset();
}

export function trackEvent(name: string, properties?: Record<string, unknown>) {
  if (!POSTHOG_KEY || typeof window === "undefined" || !initialized) return;
  posthog.capture(name, properties);
}
