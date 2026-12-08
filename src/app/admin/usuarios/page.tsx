"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search, Loader2, Plus, ChevronLeft, ChevronRight, MoreHorizontal,
} from "lucide-react";
import { adminApi, type AdminUserSummary } from "@/lib/api-client";
import { useAdminRole } from "../role-context";

type StatusFilter = "all" | "active" | "banned" | "deleted" | "premium" | "admin";

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "active", label: "Ativos" },
  { value: "banned", label: "Banidos" },
  { value: "premium", label: "Premium" },
  { value: "admin", label: "Admins" },
  { value: "deleted", label: "Excluídos" },
];

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR");
}

function isCurrentlyBanned(u: Pick<AdminUserSummary, "bannedUntil">, now: number): boolean {
  return u.bannedUntil !== null && now > 0 && new Date(u.bannedUntil).getTime() > now;
}

function UserBadges({ u, now }: { u: AdminUserSummary; now: number }) {
  const isBanned = isCurrentlyBanned(u, now);
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {u.role === "owner" && <span className="admin-badge" style={{ background: "rgba(255,215,107,.15)", color: "#ffd76b", border: "1px solid rgba(255,215,107,.4)" }}>Owner</span>}
      {u.role === "admin" && <span className="admin-badge admin">Admin</span>}
      {u.isPremium && <span className="admin-badge premium">Premium</span>}
      {isBanned && <span className="admin-badge banned">Banido</span>}
      {u.deletedAt && <span className="admin-badge deleted">Excluído</span>}
      {!u.deletedAt && !isBanned && <span className="admin-badge active">Ativo</span>}
    </span>
  );
}

interface ActionModalState {
  kind: "ban" | "rename" | "delete" | "promote" | "demote" | "create" | null;
  user: AdminUserSummary | null;
}

interface RowAction {
  label: string;
  onClick: () => void;
  danger?: boolean;
  title?: string;
}

/** Ações em uma linha no desktop; menu "..." em telas pequenas. */
function RowActions({ items }: { items: RowAction[] }) {
  if (items.length === 0) return <span className="stat-label">—</span>;
  const closeMenu = (e: React.MouseEvent) => {
    (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
  };
  return (
    <div className="admin-actions">
      {items.map((it, i) => (
        <button
          key={`inline-${i}`}
          className={`admin-btn admin-inline${it.danger ? " danger" : ""}`}
          title={it.title}
          onClick={it.onClick}
        >
          {it.label}
        </button>
      ))}
      <details className="admin-actions-more">
        <summary aria-label="Mais ações">
          <MoreHorizontal size={16} />
        </summary>
        <div className="admin-actions-dropdown">
          {items.map((it, i) => (
            <button
              key={`menu-${i}`}
              className={`admin-btn${it.danger ? " danger" : ""}`}
              title={it.title}
              onClick={(e) => { closeMenu(e); it.onClick(); }}
            >
              {it.label}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}

export default function AdminUsersPage() {
  const router = useRouter();
  const role = useAdminRole();
  const isOwner = role === "owner";
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);

  const [modal, setModal] = useState<ActionModalState>({ kind: null, user: null });
  const [banDays, setBanDays] = useState("7");
  const [banReason, setBanReason] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [notice, setNotice] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [actionError, setActionError] = useState("");
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await adminApi.listUsers({ search, status, page, pageSize });
      setUsers(r.users);
      setTotal(r.total);
      setNow(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [search, status, page, pageSize]);

  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function openModal(kind: ActionModalState["kind"], user: AdminUserSummary | null) {
    setActionError("");
    if (user && kind === "rename") setNewName(user.displayName);
    if (kind === "ban") { setBanDays("7"); setBanReason(""); }
    if (kind === "delete") setDeleteReason("");
    if (kind === "create") { setNewName(""); setNewEmail(""); setNewPassword(""); }
    setModal({ kind, user });
  }

  async function runAction(fn: () => Promise<unknown>, closeAfter = true) {
    setActing(true);
    setActionError("");
    try {
      await fn();
      if (closeAfter) setModal({ kind: null, user: null });
      await load();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setActing(false);
    }
  }

  const u = modal.user;

  return (
    <div>
      <div className="admin-header">
        <div>
          <div className="kicker">GERENCIAMENTO</div>
          <h1>Usuários</h1>
        </div>
        <button className="admin-btn primary" onClick={() => openModal("create", null)}>
          <Plus size={15} /> Criar usuário
        </button>
      </div>

      <div className="admin-toolbar">
        <form
          onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(searchInput); }}
          style={{ display: "flex", gap: 8, flex: 1, maxWidth: 360 }}
        >
          <input
            className="admin-input"
            style={{ flex: 1 }}
            placeholder="Buscar por nome, e-mail ou username…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <button type="submit" className="admin-btn icon" aria-label="Buscar">
            <Search size={15} />
          </button>
        </form>
        <select
          className="admin-select"
          value={status}
          onChange={(e) => { setPage(1); setStatus(e.target.value as StatusFilter); }}
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      {error && <div className="admin-card" style={{ marginBottom: 12 }}><span className="admin-error">{error}</span></div>}
      {notice && <div className="admin-card" style={{ marginBottom: 12, borderColor: "var(--green)" }}><span style={{ color: "#4ade80" }}>{notice}</span></div>}

      <div className="admin-card" style={{ padding: 0, overflowX: "auto" }}>
        <table className="admin-table">
          <thead>
            <tr>
              <th>Usuário</th>
              <th>Status</th>
              <th>Nível</th>
              <th>Streak</th>
              <th>Criado em</th>
              <th>Última atividade</th>
              <th style={{ textAlign: "right" }}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7}><div className="admin-loading"><Loader2 size={16} className="animate-spin" /> Carregando…</div></td></tr>
            ) : users.length === 0 ? (
              <tr><td colSpan={7}><div className="admin-loading">Nenhum usuário encontrado.</div></td></tr>
            ) : (
              users.map((user) => (
                <tr key={user.id}>
                  <td>
                    <div className="admin-user-cell">
                      {user.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="admin-avatar" src={user.photoUrl} alt="" />
                      ) : (
                        <span className="admin-avatar placeholder">{user.displayName.slice(0, 1).toUpperCase()}</span>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <Link href={`/admin/usuarios/${user.id}`} className="name" style={{ color: "var(--text)", textDecoration: "none" }}>
                          {user.displayName}
                        </Link>
                        <div className="sub">{user.email ?? user.username ?? user.id}</div>
                      </div>
                    </div>
                  </td>
                  <td><UserBadges u={user} now={now} /></td>
                  <td>{user.level ?? "—"}</td>
                  <td>{user.currentStreak}</td>
                  <td>{fmtDate(user.createdAt)}</td>
                  <td>{fmtDate(user.lastActiveAt)}</td>
                  <td>
                    {(() => {
                      const items: RowAction[] = [];
                      if (user.deletedAt) {
                        if (isOwner || user.role === "user") {
                          items.push({
                            label: "Restaurar",
                            title: "Restaurar conta excluída",
                            onClick: () => { void runAction(() => adminApi.restoreUser(user.id), false); },
                          });
                        }
                      } else if (user.role !== "owner") {
                        // Admins só agem sobre usuários comuns; o Owner age sobre todos.
                        const canModerate = isOwner || user.role === "user";
                        if (canModerate) {
                          items.push({ label: "Renomear", onClick: () => openModal("rename", user) });
                          items.push({
                            label: isCurrentlyBanned(user, now) ? "Desbanir" : "Banir",
                            onClick: () => openModal("ban", user),
                          });
                          items.push({
                            label: "Excluir",
                            danger: true,
                            title: isOwner ? "Excluir conta (soft delete)" : "Solicitar exclusão ao proprietário",
                            onClick: () => openModal("delete", user),
                          });
                        }
                        if (isOwner) {
                          items.push(
                            user.role === "admin"
                              ? { label: "Remover admin", danger: true, onClick: () => openModal("demote", user) }
                              : { label: "Tornar admin", onClick: () => openModal("promote", user) },
                          );
                        }
                      }
                      return <RowActions items={items} />;
                    })()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="admin-pagination">
        <span>{total.toLocaleString("pt-BR")} usuários · página {page} de {totalPages}</span>
        <button className="admin-btn icon" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Anterior">
          <ChevronLeft size={15} />
        </button>
        <button className="admin-btn icon" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Próxima">
          <ChevronRight size={15} />
        </button>
      </div>

      {modal.kind && u && modal.kind !== "create" && (
        <div className="admin-modal-overlay" onClick={() => !acting && setModal({ kind: null, user: null })}>
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            {modal.kind === "ban" && (isCurrentlyBanned(u, now) ? (
              <>
                <h3>Desbanir {u.displayName}?</h3>
                <p>O acesso da conta será restaurado imediatamente.</p>
                <div className="admin-modal-actions">
                  <button className="admin-btn" disabled={acting} onClick={() => setModal({ kind: null, user: null })}>Cancelar</button>
                  <button className="admin-btn primary" disabled={acting} onClick={() => void runAction(() => adminApi.unbanUser(u.id))}>
                    {acting ? <Loader2 size={14} className="animate-spin" /> : null} Desbanir
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3>Banir {u.displayName}</h3>
                <p>A conta será bloqueada no servidor até o fim do período. Outros admins não podem ser banidos.</p>
                <div className="field">
                  <label htmlFor="ban-days">Dias de banimento (1 a 365)</label>
                  <input id="ban-days" className="admin-input" type="number" min={1} max={365} value={banDays} onChange={(e) => setBanDays(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="ban-reason">Motivo</label>
                  <input id="ban-reason" className="admin-input" value={banReason} onChange={(e) => setBanReason(e.target.value)} placeholder="Ex.: nome ofensivo, spam…" />
                </div>
                <div className="admin-modal-actions">
                  <button className="admin-btn" disabled={acting} onClick={() => setModal({ kind: null, user: null })}>Cancelar</button>
                  <button className="admin-btn danger" disabled={acting} onClick={() => void runAction(() => adminApi.banUser(u.id, Number(banDays), banReason))}>
                    {acting ? <Loader2 size={14} className="animate-spin" /> : null} Banir
                  </button>
                </div>
              </>
            ))}

            {modal.kind === "rename" && (
              <>
                <h3>Renomear {u.displayName}</h3>
                <p>Use para substituir nomes ofensivos.</p>
                <div className="field">
                  <label htmlFor="new-name">Novo nome</label>
                  <input id="new-name" className="admin-input" value={newName} onChange={(e) => setNewName(e.target.value)} />
                </div>
                <div className="admin-modal-actions">
                  <button className="admin-btn" disabled={acting} onClick={() => setModal({ kind: null, user: null })}>Cancelar</button>
                  <button className="admin-btn primary" disabled={acting} onClick={() => void runAction(() => adminApi.renameUser(u.id, newName))}>
                    {acting ? <Loader2 size={14} className="animate-spin" /> : null} Salvar
                  </button>
                </div>
              </>
            )}

            {modal.kind === "delete" && (
              <>
                <h3>{isOwner ? "Excluir" : "Solicitar exclusão de"} {u.displayName}?</h3>
                {isOwner ? (
                  <p>
                    Exclusão suave: o perfil é desativado e o usuário perde o acesso, mas o
                    histórico (XP, foco, grupos) é preservado e pode ser restaurado por 30 dias.
                    {u.isPremium && " Atenção: este usuário tem assinatura Premium ativa."}
                  </p>
                ) : (
                  <p>
                    Sua solicitação será enviada ao proprietário, que recebe uma notificação
                    com Aprovar/Recusar. Nada é excluído até a aprovação. Pedidos expiram em 72h.
                    {u.isPremium && " Atenção: este usuário tem assinatura Premium ativa."}
                  </p>
                )}
                {!isOwner && (
                  <div className="field">
                    <label htmlFor="delete-reason">Motivo da exclusão</label>
                    <input
                      id="delete-reason"
                      className="admin-input"
                      value={deleteReason}
                      onChange={(e) => setDeleteReason(e.target.value)}
                      placeholder="Ex.: conta duplicada, pedido do próprio usuário…"
                    />
                  </div>
                )}
                <div className="admin-modal-actions">
                  <button className="admin-btn" disabled={acting} onClick={() => setModal({ kind: null, user: null })}>Cancelar</button>
                  <button
                    className="admin-btn danger"
                    disabled={acting || (!isOwner && !deleteReason.trim())}
                    onClick={() =>
                      void runAction(async () => {
                        const res = await adminApi.deleteUser(u.id, deleteReason);
                        if (res.mode === "requested") {
                          setNotice(`Solicitação de exclusão de ${u.displayName} enviada ao proprietário.`);
                        }
                      })
                    }
                  >
                    {acting ? <Loader2 size={14} className="animate-spin" /> : null}
                    {isOwner ? "Excluir" : "Solicitar exclusão"}
                  </button>
                </div>
              </>
            )}

            {modal.kind === "promote" && (
              <>
                <h3>Tornar {u.displayName} admin?</h3>
                <p>Admins podem gerenciar usuários, grupos e ver todas as métricas do painel.</p>
                <div className="admin-modal-actions">
                  <button className="admin-btn" disabled={acting} onClick={() => setModal({ kind: null, user: null })}>Cancelar</button>
                  <button className="admin-btn primary" disabled={acting} onClick={() => void runAction(() => adminApi.setUserRole(u.id, "admin"))}>
                    {acting ? <Loader2 size={14} className="animate-spin" /> : null} Promover
                  </button>
                </div>
              </>
            )}

            {modal.kind === "demote" && (
              <>
                <h3>Remover admin de {u.displayName}?</h3>
                <p>A conta volta a ser um usuário comum. O último admin não pode ser removido.</p>
                <div className="admin-modal-actions">
                  <button className="admin-btn" disabled={acting} onClick={() => setModal({ kind: null, user: null })}>Cancelar</button>
                  <button className="admin-btn danger" disabled={acting} onClick={() => void runAction(() => adminApi.setUserRole(u.id, "user"))}>
                    {acting ? <Loader2 size={14} className="animate-spin" /> : null} Remover admin
                  </button>
                </div>
              </>
            )}

            {actionError && <div className="admin-error">{actionError}</div>}
          </div>
        </div>
      )}

      {modal.kind === "create" && (
        <div className="admin-modal-overlay" onClick={() => !acting && setModal({ kind: null, user: null })}>
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Criar usuário</h3>
            <p>
              Cria uma conta real (Firebase + perfil). A senha inicial é definida por você e
              nunca é armazenada — combine-a com a pessoa ou peça para redefinir no login.
            </p>
            <div className="field">
              <label htmlFor="create-name">Nome</label>
              <input id="create-name" className="admin-input" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="create-email">E-mail</label>
              <input id="create-email" className="admin-input" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="create-password">Senha inicial (mín. 6 caracteres)</label>
              <input id="create-password" className="admin-input" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>
            <div className="admin-modal-actions">
              <button className="admin-btn" disabled={acting} onClick={() => setModal({ kind: null, user: null })}>Cancelar</button>
              <button
                className="admin-btn primary"
                disabled={acting}
                onClick={() =>
                  void runAction(() =>
                    adminApi.createUser({ displayName: newName, email: newEmail, password: newPassword }).then(() => {
                      router.refresh();
                    }),
                  )
                }
              >
                {acting ? <Loader2 size={14} className="animate-spin" /> : null} Criar
              </button>
            </div>
            {actionError && <div className="admin-error">{actionError}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
