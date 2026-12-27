"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const COPYRIGHT = "© 2026 EnergyOS. All rights reserved.";
const DEVELOPER = "Developed and maintained by Gabriel Felipe Sabino de Souza.";

export function AppFooter() {
  const pathname = usePathname();
  const compact = pathname.startsWith("/(auth)") || ["/login", "/cadastro", "/signup", "/auth/callback"].includes(pathname);

  return (
    <footer className={`app-footer${compact ? " app-footer-compact" : ""}`}>
      <p className="app-footer-attribution">
        <span>{COPYRIGHT}</span>
        {!compact && <span>{DEVELOPER}</span>}
      </p>
      {compact ? (
        <p className="app-footer-developer">{DEVELOPER}</p>
      ) : (
        <nav className="app-footer-links" aria-label="Links legais">
          <Link href="/terms">Termos de Uso</Link>
          <Link href="/privacy">Política de Privacidade</Link>
        </nav>
      )}
    </footer>
  );
}
