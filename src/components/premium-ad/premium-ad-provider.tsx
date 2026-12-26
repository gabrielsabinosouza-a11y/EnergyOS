"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import {
  isPremiumAdCoolingDown,
  markPremiumAdShown,
  pickPremiumAdVideo,
} from "@/lib/premium-ad";
import { PremiumAdModal } from "./premium-ad-modal";

interface PremiumAdContextValue {
  /**
   * Shows the Premium self-promo ad (free users only) and resolves when it
   * closes — or immediately for Premium users, while status is loading, on
   * cooldown, or on any failure. Safe to call from any trigger handler:
   * `await showAd();` then continue the pending action.
   */
  showAd: () => Promise<void>;
}

const PremiumAdContext = createContext<PremiumAdContextValue>({
  showAd: () => Promise.resolve(),
});

/** Fallback for components rendered outside the provider — never blocks. */
export function usePremiumAd(): PremiumAdContextValue {
  return useContext(PremiumAdContext);
}

export function PremiumAdProvider({ children }: { children: ReactNode }) {
  const [adVideoSrc, setAdVideoSrc] = useState<string | null>(null);
  const adResolveRef = useRef<(() => void) | null>(null);
  // Tri-state: null = still loading, true/false = resolved. Premium users and
  // unresolved status never see the ad.
  const premiumRef = useRef<boolean | null>(null);
  const premiumPromiseRef = useRef<Promise<boolean | null> | null>(null);
  const pendingRef = useRef<Promise<void> | null>(null);

  const ensurePremiumStatus = useCallback((): Promise<boolean | null> => {
    if (premiumRef.current !== null) return Promise.resolve(premiumRef.current);
    if (!premiumPromiseRef.current) {
      premiumPromiseRef.current = api
        .getPremiumStatus()
        .then((status) => {
          const isPremium = status.entitlements.isPremium === true;
          premiumRef.current = isPremium;
          return isPremium;
        })
        .catch((err) => {
          // Fail closed: if we can't verify the user is free, don't risk
          // showing the ad to a Premium subscriber.
          console.warn("[premium-ad] could not verify Premium status:", err);
          premiumRef.current = null;
          return null;
        });
    }
    return premiumPromiseRef.current;
  }, []);

  // Warm the status check on mount so the first trigger doesn't wait.
  useEffect(() => {
    void ensurePremiumStatus();
  }, [ensurePremiumStatus]);

  const showAd = useCallback((): Promise<void> => {
    // Dedupe: concurrent triggers share one ad — never two modals, never two
    // reward paths.
    if (pendingRef.current) return pendingRef.current;

    const run = (async () => {
      const isPremium = await ensurePremiumStatus();
      if (isPremium !== false) return; // loading, premium, or unverifiable → no ad
      if (isPremiumAdCoolingDown()) return;

      await new Promise<void>((resolve) => {
        adResolveRef.current = resolve;
        setAdVideoSrc(pickPremiumAdVideo());
      });
      markPremiumAdShown();
    })();

    pendingRef.current = run.finally(() => {
      pendingRef.current = null;
    });
    return pendingRef.current;
  }, [ensurePremiumStatus]);

  const closeAd = useCallback(() => {
    adResolveRef.current?.();
    adResolveRef.current = null;
    setAdVideoSrc(null);
  }, []);

  return (
    <PremiumAdContext.Provider value={{ showAd }}>
      {children}
      {adVideoSrc && (
        <PremiumAdModal
          open
          videoSrc={adVideoSrc}
          onClose={closeAd}
        />
      )}
    </PremiumAdContext.Provider>
  );
}
