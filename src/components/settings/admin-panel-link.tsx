"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, ArrowRight } from "lucide-react";
import { getMyRole, type AdminRole } from "@/lib/api-client";

/**
 * Card "Painel de administração" nas Configurações. Visível apenas para
 * admins — o papel vem do servidor (/api/profile) e é re-verificado em toda
 * rota do painel via requireAdmin().
 */
export function AdminPanelCard() {
  const [role, setRole] = useState<"loading" | AdminRole>("loading");

  useEffect(() => {
    let cancelled = false;
    getMyRole()
      .then((r) => { if (!cancelled) setRole(r); })
      .catch(() => { if (!cancelled) setRole("user"); });
    return () => { cancelled = true; };
  }, []);

  // "owner" também é nível admin (conta do criador) — só "user" fica de fora.
  if (role === "loading" || role === "user") return null;

  return (
    <div className="app-teaser" style={{ borderColor: "var(--accent)", alignItems: "center" }}>
      <span className="settings-section-icon" style={{ width: 44, height: 44 }}>
        <ShieldCheck size={22} />
      </span>
      <div style={{ flex: 1 }}>
        <span className="app-coming-soon">ADMIN</span>
        <h3>Painel de administração</h3>
        <p>Gerencie usuários, grupos e veja o engajamento da comunidade em tempo real.</p>
      </div>
      <Link href="/admin" className="admin-btn primary">
        Abrir painel <ArrowRight size={14} />
      </Link>
    </div>
  );
}
