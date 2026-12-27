"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ShieldCheck, Crown, Loader2 } from "lucide-react";
import { useAuthRedirect } from "@/lib/auth-context";
import { getMyRole, type AdminRole } from "@/lib/api-client";
import { AdminRoleContext } from "./role-context";
import "./admin.css";

// premium.png was not provided in public/admin-icons/ (sources were in
// ADMIN/: faviicon.png -> logo.png, grupos.png -> groups.png). Premium keeps
// its existing Crown icon until premium.png is added; then set iconSrc here.
const navItems: Array<{
  href: string;
  label: string;
  exact: boolean;
  iconSrc?: string;
  fallbackIcon?: typeof Crown;
}> = [
  { href: "/admin", label: "Dashboard", iconSrc: "/admin-icons/dashboard.png", exact: true },
  { href: "/admin/usuarios", label: "Usuários", iconSrc: "/admin-icons/users.png", exact: false },
  { href: "/admin/grupos", label: "Grupos", iconSrc: "/admin-icons/groups.png", exact: false },
  { href: "/admin/equipe", label: "Equipe", iconSrc: "/admin-icons/team.png", exact: false },
  { href: "/admin/premium", label: "Premium", fallbackIcon: Crown, exact: false },
];

type RoleState = "loading" | AdminRole;

export default function AdminLayoutClient({ children }: { children: React.ReactNode }) {
  useAuthRedirect({ ifGuest: "/" });
  const pathname = usePathname();
  const [role, setRole] = useState<RoleState>("loading");

  useEffect(() => {
    let cancelled = false;
    getMyRole()
      .then((r) => { if (!cancelled) setRole(r === "user" ? "user" : r); })
      .catch(() => { if (!cancelled) setRole("user"); });
    return () => { cancelled = true; };
  }, []);

  if (role === "loading") {
    return (
      <div className="admin-shell">
        <div className="admin-loading" style={{ width: "100%" }}>
          <Loader2 size={18} className="animate-spin" /> Verificando permissões…
        </div>
      </div>
    );
  }

  if (role === "user") {
    return (
      <div className="admin-shell">
        <div className="admin-denied" style={{ width: "100%" }}>
          <ShieldCheck size={36} />
          <h2>Acesso restrito</h2>
          <p>
            O painel de administração é exclusivo para administradores. A permissão é
            verificada no servidor a cada requisição — esconder o botão não é suficiente,
            e tentativas de acesso por usuários comuns são bloqueadas.
          </p>
          <Link href="/dashboard" className="admin-btn primary">Voltar ao dashboard</Link>
        </div>
      </div>
    );
  }

  return (
    <AdminRoleContext.Provider value={role}>
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-brand">
          <Image
            src="/admin-icons/logo.png"
            alt=""
            width={36}
            height={36}
            className="admin-sidebar-logo"
          />
          <span>EnergyOS Admin</span>
        </div>
        <nav style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {navItems.map((item) => {
            const FallbackIcon = item.fallbackIcon;
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`admin-nav-item${active ? " active" : ""}`}
              >
                <span className="admin-nav-icon" aria-hidden="true">
                  {item.iconSrc ? (
                    <Image
                      src={item.iconSrc}
                      alt=""
                      width={28}
                      height={28}
                      className="admin-nav-icon-img"
                    />
                  ) : FallbackIcon ? (
                    <FallbackIcon size={20} className="admin-nav-fallback-icon" />
                  ) : null}
                </span>
                <span className="admin-nav-label">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="admin-sidebar-footer">
          <Link href="/configuracoes" style={{ color: "inherit", textDecoration: "none" }}>
            ← Voltar às configurações
          </Link>
        </div>
      </aside>
      <main className="admin-content">{children}</main>
    </div>
    </AdminRoleContext.Provider>
  );
}
