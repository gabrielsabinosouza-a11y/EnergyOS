"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, ChevronDown, ChevronUp, UserPlus, UserMinus, Pencil, Trash2 } from "lucide-react";
import { adminApi, type AdminGroupSummary } from "@/lib/api-client";

export default function AdminGroupsPage() {
  const [groups, setGroups] = useState<AdminGroupSummary[] | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newIsPublic, setNewIsPublic] = useState(false);
  const [renameId, setRenameId] = useState<number | null>(null);
  const [renameName, setRenameName] = useState("");
  const [addMemberId, setAddMemberId] = useState<Record<number, string>>({});
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const r = await adminApi.listGroups();
      setGroups(r.groups);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);

  async function run(fn: () => Promise<unknown>, close: () => void) {
    setActing(true);
    setActionError("");
    try {
      await fn();
      close();
      await load();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setActing(false);
    }
  }

  function toggle(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <div>
      <div className="admin-header">
        <div>
          <div className="kicker">GERENCIAMENTO</div>
          <h1>Grupos</h1>
        </div>
        <button className="admin-btn primary" onClick={() => { setActionError(""); setCreateOpen(true); }}>
          <Plus size={15} /> Criar grupo
        </button>
      </div>

      {error && <div className="admin-card" style={{ marginBottom: 12 }}><span className="admin-error">{error}</span></div>}

      {groups === null ? (
        <div className="admin-loading"><Loader2 size={18} className="animate-spin" /> Carregando grupos…</div>
      ) : groups.length === 0 ? (
        <div className="admin-card"><div className="stat-label">Nenhum grupo criado.</div></div>
      ) : (
        <div className="admin-grid" style={{ gridTemplateColumns: "1fr" }}>
          {groups.map((g) => (
            <div className="admin-card admin-group-card" key={g.id}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  {renameId === g.id ? (
                    <div style={{ display: "flex", gap: 8 }}>
                      <input className="admin-input" value={renameName} onChange={(e) => setRenameName(e.target.value)} />
                      <button
                        className="admin-btn primary"
                        disabled={acting}
                        onClick={() => void run(() => adminApi.renameGroup(g.id, renameName), () => setRenameId(null))}
                      >
                        Salvar
                      </button>
                      <button className="admin-btn" onClick={() => setRenameId(null)}>Cancelar</button>
                    </div>
                  ) : (
                    <>
                      <h3 style={{ fontSize: 16 }}>{g.name}</h3>
                      <div className="subtitle" style={{ marginBottom: 0 }}>
                        {g.memberCount} membro(s) · {g.isPublic ? "público" : "privado"}
                        {g.ownerName ? ` · dono: ${g.ownerName}` : ""} · criado em {new Date(g.createdAt).toLocaleDateString("pt-BR")}
                        {g.description ? ` · ${g.description}` : ""}
                      </div>
                    </>
                  )}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="admin-btn icon" title="Renomear" onClick={() => { setRenameId(g.id); setRenameName(g.name); }}>
                    <Pencil size={14} />
                  </button>
                  <button
                    className="admin-btn icon danger"
                    title="Excluir grupo"
                    onClick={() => {
                      if (confirm(`Excluir o grupo "${g.name}" e todos os seus membros/mensagens? Essa ação não pode ser revertida.`)) {
                        void run(() => adminApi.deleteGroup(g.id), () => undefined);
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                  <button className="admin-btn icon" onClick={() => toggle(g.id)} aria-label="Ver membros">
                    {expanded.has(g.id) ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </div>
              </div>

              {expanded.has(g.id) && (
                <div style={{ marginTop: 12 }}>
                  <div className="admin-members-list">
                    {g.members.length === 0 ? (
                      <div className="stat-label">Sem membros.</div>
                    ) : (
                      g.members.map((m) => (
                        <div className="admin-user-cell" key={m.id}>
                          <Link href={`/admin/usuarios/${m.id}`} className="name" style={{ color: "var(--text)", textDecoration: "none" }}>
                            {m.displayName}
                          </Link>
                          <span className="admin-badge" style={{ background: "var(--bg-tertiary)", color: "var(--text-secondary)" }}>{m.role}</span>
                          {m.isBanned && <span className="admin-badge banned">banido</span>}
                          <span style={{ flex: 1 }} />
                          <button
                            className="admin-btn icon"
                            title="Remover do grupo"
                            onClick={() => {
                              if (confirm(`Remover ${m.displayName} do grupo "${g.name}"?`)) {
                                void run(() => adminApi.removeGroupMember(g.id, m.id), () => undefined);
                              }
                            }}
                          >
                            <UserMinus size={14} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <input
                      className="admin-input"
                      style={{ maxWidth: 340 }}
                      placeholder="ID do perfil para adicionar…"
                      value={addMemberId[g.id] ?? ""}
                      onChange={(e) => setAddMemberId((prev) => ({ ...prev, [g.id]: e.target.value }))}
                    />
                    <button
                      className="admin-btn"
                      disabled={acting || !(addMemberId[g.id] ?? "").trim()}
                      onClick={() => void run(() => adminApi.addGroupMember(g.id, (addMemberId[g.id] ?? "").trim()), () => setAddMemberId((prev) => ({ ...prev, [g.id]: "" })))}
                    >
                      <UserPlus size={14} /> Adicionar
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {createOpen && (
        <div className="admin-modal-overlay" onClick={() => !acting && setCreateOpen(false)}>
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Criar grupo</h3>
            <p>Você será o dono do grupo. Renomeie grupos com nomes ofensivos usando o lápis na lista.</p>
            <div className="field">
              <label htmlFor="group-name">Nome</label>
              <input id="group-name" className="admin-input" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="group-desc">Descrição (opcional)</label>
              <input id="group-desc" className="admin-input" value={newDescription} onChange={(e) => setNewDescription(e.target.value)} />
            </div>
            <div className="field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input id="group-public" type="checkbox" checked={newIsPublic} onChange={(e) => setNewIsPublic(e.target.checked)} />
              <label htmlFor="group-public" style={{ marginBottom: 0 }}>Grupo público</label>
            </div>
            <div className="admin-modal-actions">
              <button className="admin-btn" disabled={acting} onClick={() => setCreateOpen(false)}>Cancelar</button>
              <button
                className="admin-btn primary"
                disabled={acting || !newName.trim()}
                onClick={() => void run(() => adminApi.createGroup({ name: newName, description: newDescription || undefined, isPublic: newIsPublic }), () => { setCreateOpen(false); setNewName(""); setNewDescription(""); setNewIsPublic(false); })}
              >
                {acting ? <Loader2 size={14} className="animate-spin" /> : null} Criar
              </button>
            </div>
            {actionError && <div className="admin-error">{actionError}</div>}
          </div>
        </div>
      )}

      {actionError && !createOpen && (
        <div className="admin-card" style={{ marginTop: 12 }}><span className="admin-error">{actionError}</span></div>
      )}
    </div>
  );
}
