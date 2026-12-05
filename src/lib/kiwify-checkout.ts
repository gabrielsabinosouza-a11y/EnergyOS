import type { PremiumPlan } from "@/config/premium";

export function getKiwifyCheckoutUrl(
  plan: PremiumPlan,
  urls: Record<PremiumPlan, string>,
): string | null {
  try {
    const url = new URL(urls[plan]);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
