"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Users, UsersRound, ShieldCheck, Crown, Loader2 } from "lucide-react";
import { useAuthRedirect } from "@/lib/auth-context";
import { getMyRole, type AdminRole } from "@/lib/api-client";
import { AdminRoleContext } from "./role-context";
import "./admin.css";

const navItems = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/admin/usuarios", label: "Usuários", icon: Users, exact: false },
  { href: "/admin/grupos", label: "Grupos", icon: UsersRound, exact: false },
  { href: "/admin/equipe", label: "Equipe", icon: ShieldCheck, exact: false },
  { href: "/admin/premium", label: "Premium", icon: Crown, exact: false },
];

type RoleState = "loading" | AdminRole;

export default function AdminLayout({ children }: { children: React.ReactNode }) {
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
          <ShieldCheck size={22} />
          <span>EnergyOS Admin</span>
        </div>
        <nav style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`admin-nav-item${active ? " active" : ""}`}
              >
                <Icon size={17} />
                {item.label}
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
