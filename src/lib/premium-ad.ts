/* ------------------------------------------------------------------ */
/*  EnergyOS Premium self-promo ad — config + cooldown helpers.        */
/*  No third-party ads: the only ad is our own MP4 promoting Premium.  */
/* ------------------------------------------------------------------ */

/** Promo videos played for free users. Add more paths to rotate creatives. */
export const PREMIUM_AD_VIDEOS = ["/ads/premium-ad.mp4"] as const;

/** Minutes between eligible ad impressions. 0 = ad on every trigger. */
export const AD_COOLDOWN_MINUTES = 0;

const LAST_SHOWN_KEY = "energyos:premium-ad:last-shown";

export function pickPremiumAdVideo(): string {
  const index = Math.floor(Math.random() * PREMIUM_AD_VIDEOS.length);
  return PREMIUM_AD_VIDEOS[index];
}

export function isPremiumAdCoolingDown(now: number = Date.now()): boolean {
  if (AD_COOLDOWN_MINUTES <= 0) return false;
  try {
    const raw = window.localStorage.getItem(LAST_SHOWN_KEY);
    if (!raw) return false;
    const last = Number(raw);
    return Number.isFinite(last) && now - last < AD_COOLDOWN_MINUTES * 60_000;
  } catch {
    return false;
  }
}

export function markPremiumAdShown(now: number = Date.now()): void {
  try {
    window.localStorage.setItem(LAST_SHOWN_KEY, String(now));
  } catch {
    /* private mode — cooldown simply won't persist */
  }
}
