"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import { initAnalytics, identifyUser, resetAnalytics } from "@/lib/analytics";

/**
 * Initializes PostHog (no-op without NEXT_PUBLIC_POSTHOG_KEY) and identifies
 * the user by internal profile ID only.
 */
export function AnalyticsProvider({ children }: { children: React.ReactNode }) {
  const { user, status } = useAuth();
  const identifiedRef = useRef<string | null>(null);

  useEffect(() => {
    initAnalytics();
  }, []);

  useEffect(() => {
    if (status !== "authenticated" || !user) {
      if (status === "unauthenticated") {
        identifiedRef.current = null;
        resetAnalytics();
      }
      return;
    }
    if (identifiedRef.current === user.uid) return;
    identifiedRef.current = user.uid;
    // profileId is a server-side hash of the Firebase uid; fetch it once.
    api
      .getProfile()
      .then((res) => {
        if (res?.user?.id) identifyUser(res.user.id);
      })
      .catch(() => {});
  }, [user, status]);

  return <>{children}</>;
}
