import type { PremiumPlan } from "@/config/premium";

export function getKiwifyCheckoutUrl(
  plan: PremiumPlan,
  urls: Record<PremiumPlan, string>,
  params?: { email?: string; userId?: string }
): string | null {
  try {
    const url = new URL(urls[plan]);
    if (!url.protocol.startsWith("http")) return null;

    // Append tracking/pre-fill parameters if supported by Kiwify
    // Note: Verify with Kiwify docs if these parameters are accepted
    if (params?.email) {
      url.searchParams.set("email", params.email);
    }
    if (params?.userId) {
      url.searchParams.set("s1", params.userId);
    }

    return url.href;
  } catch {
    return null;
  }
}
