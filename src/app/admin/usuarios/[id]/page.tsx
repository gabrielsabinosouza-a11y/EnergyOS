"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Timer, Flame, CheckCircle2, Coins, Target, ListChecks, MoonStar } from "lucide-react";
import { adminApi, type AdminUserDetail } from "@/lib/api-client";
import { useAdminRole } from "../../role-context";

const XP_SOURCE_LABELS: Record<string, string> = {
  task: "Tarefas",
  kanban: "Kanban",
  kanban_task: "Kanban",
  weekly_plan: "Planejamento",
  weekly_plan_occurrence: "Planejamento",
  focus: "Foco",
  streak_bonus: "Bônus de streak",
  daily_quest: "Missões diárias",
  daily_task: "Tarefas diárias",
  checkin: "Check-ins",
  checkin_streak: "Streak de check-in",
  goal: "Metas",
  achievement: "Conquistas",
  habit_completion: "Hábitos",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR");
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="admin-card">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <span style={{ color: "var(--accent)" }}>{icon}</span>
        <span className="stat-label">{label}</span>
      </div>
      <div className="stat-value" style={{ fontSize: 22 }}>{value}</div>
    </div>
  );
}

export default function AdminUserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const isOwner = useAdminRole() === "owner";
  const [user, setUser] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await adminApi.getUser(id);
      setUser(r.user);
      setNewName(r.user.displayName);
      setNow(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);

  async function act(fn: () => Promise<unknown>) {
    setActing(true);
    setActionError("");
    try {
      await fn();
      await load();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setActing(false);
    }
  }

  if (loading) {
    return <div className="admin-loading"><Loader2 size={18} className="animate-spin" /> Carregando usuário…</div>;
  }

  if (error || !user) {
    return (
      <div className="admin-denied">
        <h2>{error || "Usuário não encontrado"}</h2>
        <Link href="/admin/usuarios" className="admin-btn primary">Voltar para Usuários</Link>
      </div>
    );
  }

  const isBanned = user.bannedUntil !== null && now > 0 && new Date(user.bannedUntil).getTime() > now;

  return (
    <div>
      <div className="admin-header">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {user.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="admin-avatar" src={user.photoUrl} alt="" style={{ width: 52, height: 52 }} />
          ) : (
            <span className="admin-avatar placeholder" style={{ width: 52, height: 52, fontSize: 20 }}>
              {user.displayName.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <div className="kicker">USUÁRIO</div>
            <h1 style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {user.displayName}
              {user.role === "owner" && <span className="admin-badge" style={{ background: "rgba(255,215,107,.15)", color: "#ffd76b", border: "1px solid rgba(255,215,107,.4)" }}>Owner</span>}
              {user.role === "admin" && <span className="admin-badge admin">Admin</span>}
              {user.isPremium && <span className="admin-badge premium">Premium</span>}
              {isBanned && <span className="admin-badge banned">Banido</span>}
              {user.deletedAt && <span className="admin-badge deleted">Excluído</span>}
            </h1>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
              {user.email ?? "sem e-mail"} · criado em {fmtDate(user.createdAt)} · última atividade {fmtDate(user.lastActiveAt)}
            </div>
          </div>
        </div>
        <Link href="/admin/usuarios" className="admin-btn"><ArrowLeft size={14} /> Voltar</Link>
      </div>

      {actionError && <div className="admin-card" style={{ marginBottom: 12 }}><span className="admin-error">{actionError}</span></div>}
      {notice && <div className="admin-card" style={{ marginBottom: 12, borderColor: "var(--green)" }}><span style={{ color: "#4ade80" }}>{notice}</span></div>}

      <div className="admin-grid cols-4" style={{ marginBottom: 14 }}>
        <Stat icon={<Timer size={15} />} label="Minutos de foco (7d / total)" value={`${user.focusMinutesLast7Days} / ${user.focusMinutesTotal.toLocaleString("pt-BR")}`} />
        <Stat icon={<Flame size={15} />} label="Streak atual" value={String(user.currentStreak)} />
        <Stat icon={<Target size={15} />} label="Nível / XP total" value={`${user.level ?? "—"} / ${(user.totalXp ?? 0).toLocaleString("pt-BR")}`} />
        <Stat icon={<Coins size={15} />} label="Compras na loja / moedas gastas" value={`${user.storePurchases} / ${user.coinsSpent.toLocaleString("pt-BR")}`} />
      </div>

      <div className="admin-grid cols-4" style={{ marginBottom: 14 }}>
        <Stat icon={<CheckCircle2 size={15} />} label="Check-ins" value={user.checkins.toLocaleString("pt-BR")} />
        <Stat icon={<MoonStar size={15} />} label="Hábitos concluídos" value={user.habitCompletions.toLocaleString("pt-BR")} />
        <Stat icon={<ListChecks size={15} />} label="Tarefas concluídas" value={user.completedTasks.toLocaleString("pt-BR")} />
        <Stat icon={<Target size={15} />} label="Registros de metas" value={user.completedGoals.toLocaleString("pt-BR")} />
      </div>

      <div className="admin-grid cols-2" style={{ marginBottom: 14 }}>
        <div className="admin-card">
          <h3>XP por fonte</h3>
          <div className="subtitle">De onde vem a experiência deste usuário</div>
          {user.xpBySource.length === 0 ? (
            <div className="stat-label">Sem dados</div>
          ) : (
            user.xpBySource.map((s) => (
              <div className="admin-segment-row" key={s.source}>
                <span className="dot" style={{ background: "var(--accent)" }} />
                {XP_SOURCE_LABELS[s.source] ?? s.source}
                <span className="count">{s.total.toLocaleString("pt-BR")} XP</span>
              </div>
            ))
          )}
        </div>

        <div className="admin-card">
          <h3>Grupos</h3>
          <div className="subtitle">Participações e papéis</div>
          {user.groups.length === 0 ? (
            <div className="stat-label">Sem grupos</div>
          ) : (
            user.groups.map((g) => (
              <div className="admin-segment-row" key={g.id}>
                <span className="dot" style={{ background: g.isBanned ? "var(--red)" : "var(--purple)" }} />
                {g.name}
                <span className="count">{g.role}{g.isBanned ? " · banido do grupo" : ""}</span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="admin-card">
        <h3>Ações de administração</h3>
        <div className="subtitle">Todas as ações exigem confirmação e ficam registradas no log de auditoria</div>

        {user.role === "owner" ? (
          <p className="stat-label">A conta do proprietário não pode ser alterada.</p>
        ) : !isOwner && user.role !== "user" ? (
          <p className="stat-label">Apenas o proprietário pode gerenciar administradores.</p>
        ) : (
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label htmlFor="rename-inline" className="stat-label" style={{ display: "block", marginBottom: 4 }}>Renomear (nomes ofensivos)</label>
            <input id="rename-inline" className="admin-input" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <button className="admin-btn primary" disabled={acting || newName === user.displayName} onClick={() => void act(() => adminApi.renameUser(user.id, newName))}>
            Renomear
          </button>
          {user.deletedAt ? (
            <button className="admin-btn" disabled={acting} onClick={() => void act(() => adminApi.restoreUser(user.id))}>
              Restaurar conta
            </button>
          ) : (
            <>
              {isBanned ? (
                <button className="admin-btn" disabled={acting} onClick={() => void act(() => adminApi.unbanUser(user.id))}>
                  Desbanir
                </button>
              ) : (
                <button
                  className="admin-btn"
                  disabled={acting || (!isOwner && user.role !== "user")}
                  title={!isOwner && user.role !== "user" ? "Apenas o proprietário pode banir administradores" : undefined}
                  onClick={() => {
                    if (confirm(`Banir ${user.displayName} por 7 dias?`)) {
                      void act(() => adminApi.banUser(user.id, 7, "Banimento via painel"));
                    }
                  }}
                >
                  Banir por 7 dias
                </button>
              )}
              {isOwner && (user.role === "admin" ? (
                <button
                  className="admin-btn"
                  disabled={acting}
                  onClick={() => {
                    if (confirm(`Remover o papel de admin de ${user.displayName}?`)) {
                      void act(() => adminApi.setUserRole(user.id, "user"));
                    }
                  }}
                >
                  Remover admin
                </button>
              ) : (
                <button
                  className="admin-btn"
                  disabled={acting}
                  onClick={() => {
                    if (confirm(`Tornar ${user.displayName} admin?`)) {
                      void act(() => adminApi.setUserRole(user.id, "admin"));
                    }
                  }}
                >
                  Tornar admin
                </button>
              ))}
              <button
                className="admin-btn danger"
                disabled={acting}
                onClick={() => {
                  if (isOwner) {
                    const aviso = user.isPremium
                      ? `ATENÇÃO: ${user.displayName} tem Premium ativo. Excluir a conta mesmo assim?`
                      : `Excluir ${user.displayName}? A exclusão é suave e pode ser revertida.`;
                    if (confirm(aviso)) {
                      void act(() => adminApi.deleteUser(user.id));
                    }
                    return;
                  }
                  const reason = window.prompt(
                    `Motivo da exclusão de ${user.displayName} (enviado ao proprietário para aprovação):`,
                  );
                  if (!reason?.trim()) return;
                  void (async () => {
                    setActing(true);
                    setActionError("");
                    setNotice("");
                    try {
                      const res = await adminApi.deleteUser(user.id, reason.trim());
                      if (res.mode === "requested") {
                        setNotice("Solicitação de exclusão enviada ao proprietário. Nada foi excluído ainda.");
                      }
                      await load();
                    } catch (e) {
                      setActionError((e as Error).message);
                    } finally {
                      setActing(false);
                    }
                  })();
                }}
              >
                {isOwner ? "Excluir conta" : "Solicitar exclusão"}
              </button>
            </>
          )}
        </div>
        )}
        {isBanned && user.banReason && (
          <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 10 }}>
            Banido até {fmtDate(user.bannedUntil)} · motivo: {user.banReason}
          </p>
        )}
      </div>
    </div>
  );
}
