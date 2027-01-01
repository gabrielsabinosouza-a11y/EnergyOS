"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/lib/language-context";

export function AppFooter() {
  const pathname = usePathname();
  const { t } = useLanguage();
  const compact = ["/login", "/cadastro", "/signup", "/auth/callback"].includes(pathname);

  const copyright = t("footer.rightsReserved", "© 2026 EnergyOS. All rights reserved.");
  const developer = t("footer.developedBy", "Developed and maintained by Gabriel Felipe Sabino de Souza.");

  return (
    <footer className={`app-footer${compact ? " app-footer-compact" : ""}`}>
      <p className="app-footer-attribution">
        <span>{copyright}</span>
        {!compact && <span>{developer}</span>}
      </p>
      {compact ? (
        <p className="app-footer-developer">{developer}</p>
      ) : (
        <nav className="app-footer-links" aria-label={t("footer.legalLinks", "Legal links")}>
          <Link href="/terms">{t("footer.termsOfUse", "Terms of Use")}</Link>
          <Link href="/privacy">{t("footer.privacyPolicy", "Privacy Policy")}</Link>
        </nav>
      )}
    </footer>
  );
}
