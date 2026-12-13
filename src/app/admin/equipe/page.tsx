"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, ShieldCheck } from "lucide-react";
import { adminApi, type AdminUserSummary, type AuditEntry } from "@/lib/api-client";
import { useAdminRole } from "../role-context";

function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR");
}

const ACTION_LABELS: Record<string, string> = {
  "user.rename": "Renomeou usuário",
  "user.delete": "Excluiu usuário",
  "user.restore": "Restaurou usuário",
  "user.ban": "Baniu usuário",
  "user.unban": "Desbaniu usuário",
  "user.promote": "Promoveu a admin",
  "user.demote": "Removeu admin",
  "user.delete_request": "Solicitou exclusão",
  "delete_request.approve": "Aprovou exclusão",
  "delete_request.reject": "Recusou exclusão",
  "user.rename.blocked": "Bloqueado: renomear",
  "user.delete.blocked": "Bloqueado: excluir",
  "user.ban.blocked": "Bloqueado: banir",
  "user.unban.blocked": "Bloqueado: desbanir",
  "user.restore.blocked": "Bloqueado: restaurar",
  "user.role_change.blocked": "Bloqueado: mudar papel",
  "delete_request.decide.blocked": "Bloqueado: decidir exclusão",
  "group.create": "Criou grupo",
  "group.rename": "Renomeou grupo",
  "group.delete": "Excluiu grupo",
  "group.add_member": "Adicionou membro",
  "group.remove_member": "Removeu membro",
};

export default function AdminTeamPage() {
  const isOwner = useAdminRole() === "owner";
  const [team, setTeam] = useState<Array<AdminUserSummary & { isAdmin: true }> | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    adminApi.getTeam()
      .then((r) => { if (!cancelled) { setTeam(r.team); setAudit(r.audit); } })
      .catch((e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div>
      <div className="admin-header">
        <div>
          <div className="kicker">ACESSO ADMINISTRATIVO</div>
          <h1>Equipe</h1>
        </div>
      </div>

      {error && <div className="admin-card" style={{ marginBottom: 12 }}><span className="admin-error">{error}</span></div>}

      <div className="admin-card" style={{ marginBottom: 14, padding: 0, overflowX: "auto" }}>
        <table className="admin-table">
          <thead>
            <tr>
              <th>Administrador</th>
              <th>E-mail</th>
              <th>Desde</th>
              <th>Última atividade</th>
            </tr>
          </thead>
          <tbody>
            {team === null ? (
              <tr><td colSpan={4}><div className="admin-loading"><Loader2 size={16} className="animate-spin" /> Carregando…</div></td></tr>
            ) : team.length === 0 ? (
              <tr><td colSpan={4}><div className="admin-loading">Nenhum admin encontrado.</div></td></tr>
            ) : (
              team.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div className="admin-user-cell">
                      <ShieldCheck size={16} style={{ color: "var(--purple)" }} />
                      <Link href={`/admin/usuarios/${a.id}`} className="name" style={{ color: "var(--text)", textDecoration: "none" }}>
                        {a.displayName}
                      </Link>
                      {a.role === "owner" && (
                        <span className="admin-badge" style={{ background: "rgba(255,215,107,.15)", color: "#ffd76b", border: "1px solid rgba(255,215,107,.4)" }}>Owner</span>
                      )}
                      {a.isPremium && <span className="admin-badge premium">Premium</span>}
                    </div>
                  </td>
                  <td>{a.email ?? "—"}</td>
                  <td>{new Date(a.createdAt).toLocaleDateString("pt-BR")}</td>
                  <td>{a.lastActiveAt ? new Date(a.lastActiveAt).toLocaleDateString("pt-BR") : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {isOwner && (
      <div className="admin-card">
        <h3>Log de auditoria</h3>
        <div className="subtitle">Quem fez o quê, com quem e quando — somente o proprietário pode ver (ações mais recentes primeiro)</div>
        {audit === null ? (
          <div className="admin-loading" style={{ padding: 24 }}><Loader2 size={16} className="animate-spin" /></div>
        ) : audit.length === 0 ? (
          <div className="stat-label">Nenhuma ação registrada ainda.</div>
        ) : (
          audit.map((entry) => (
            <div className="admin-audit-row" key={entry.id}>
              <span className="action">{ACTION_LABELS[entry.action] ?? entry.action}</span>
              <span className="meta">
                por {entry.adminName ?? entry.adminId}
                {entry.details && Object.keys(entry.details).length > 0
                  ? ` · ${JSON.stringify(entry.details)}`
                  : ""}
              </span>
              <span className="when">{fmtWhen(entry.createdAt)}</span>
            </div>
          ))
        )}
      </div>
      )}
    </div>
  );
}
