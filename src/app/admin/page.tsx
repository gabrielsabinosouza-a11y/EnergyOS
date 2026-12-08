"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity, UserPlus, Timer, Crown, Loader2, TrendingUp, TrendingDown,
} from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { adminApi, type AdminStats, type AdminDeleteRequest } from "@/lib/api-client";
import { useAdminRole } from "./role-context";

const RANGES = [
  { days: 7, label: "7 dias" },
  { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" },
];

function formatDateBR(isoDate: string) {
  const [, m, d] = isoDate.split("-");
  return `${d}/${m}`;
}

function relativeActive(iso: string | null): string {
  if (!iso) return "Nunca";
  const diff = Date.now() - new Date(iso).getTime();
  const days = Math.floor(diff / 86400000);
  if (days <= 0) return "Hoje";
  if (days === 1) return "Ontem";
  if (days < 30) return `${days} ${days === 1 ? "dia" : "dias"} atrás`;
  const months = Math.floor(days / 30);
  return `${months} ${months === 1 ? "mês" : "meses"} atrás`;
}

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  trend?: { value: number; label: string };
}

function StatCard({ icon, label, value, trend }: StatCardProps) {
  return (
    <div className="admin-card">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <span style={{ color: "var(--accent)" }}>{icon}</span>
        <span className="stat-label">{label}</span>
      </div>
      <div className="stat-value">{value}</div>
      {trend && (
        <div className={trend.value >= 0 ? "stat-trend-up" : "stat-trend-down"} style={{ marginTop: 4 }}>
          {trend.value >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{" "}
          {trend.value >= 0 ? "+" : ""}{trend.value}% {trend.label}
        </div>
      )}
    </div>
  );
}

function RetentionGauge({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <div className="admin-gauge">
        <div className="value" style={{ color: "var(--text-muted)" }}>—</div>
        <div className="caption">Sem dados</div>
      </div>
    );
  }
  const clamped = Math.max(0, Math.min(100, value));
  const circumference = Math.PI * 120;
  const offset = circumference * (1 - clamped / 100);
  return (
    <div className="admin-gauge">
      <svg viewBox="0 0 160 90" width="200" height="112">
        <path
          d="M 20 80 A 60 60 0 0 1 140 80"
          fill="none"
          stroke="var(--bg-tertiary)"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d="M 20 80 A 60 60 0 0 1 140 80"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
        <text x="80" y="72" textAnchor="middle" fill="var(--text)" fontSize="22" fontWeight="800">
          {clamped.toFixed(1)}%
        </text>
      </svg>
      <div className="caption">Retenção de 7 dias (ativos nos últimos 7d entre usuários com 7d+ de casa)</div>
    </div>
  );
}

type TopUser = AdminStats["topUsers"][number];

/** Painel de solicitações de exclusão — visível apenas para o Owner. */
function DeleteRequestsPanel() {
  const [requests, setRequests] = useState<AdminDeleteRequest[] | null>(null);
  const [error, setError] = useState("");
  const [actingId, setActingId] = useState<number | null>(null);

  const load = () => {
    adminApi.getDeleteRequests()
      .then((r) => { setRequests(r.requests); setError(""); })
      .catch((e: Error) => setError(e.message));
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, []);

  async function decide(id: number, decision: "approve" | "reject") {
    setActingId(id);
    try {
      await adminApi.decideDeleteRequest(id, decision);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setActingId(null);
    }
  }

  if (requests !== null && requests.length === 0 && !error) return null;

  return (
    <div className="admin-card" style={{ marginBottom: 14, borderColor: "rgba(255,180,84,.4)" }}>
      <h3 style={{ color: "#ffb454" }}>Solicitações de exclusão pendentes</h3>
      <div className="subtitle">Aprove ou recuse — pedidos expiram em 72 horas</div>
      {error && <div className="admin-error" style={{ margin: "8px 0" }}>{error}</div>}
      {requests === null ? (
        <div className="admin-loading" style={{ padding: 24 }}><Loader2 size={16} className="animate-spin" /></div>
      ) : (
        requests.map((r) => (
          <div className="admin-delete-request" key={r.id}>
            <div style={{ minWidth: 0 }}>
              <strong>{r.targetName}</strong>
              <div className="meta">
                por {r.requestedByName ?? r.requestedBy} · {new Date(r.createdAt).toLocaleString("pt-BR")} · expira {new Date(r.expiresAt).toLocaleString("pt-BR")}
              </div>
              <div className="meta">Motivo: {r.reason}</div>
            </div>
            <div className="actions">
              <button className="admin-btn danger" disabled={actingId === r.id} onClick={() => void decide(r.id, "reject")}>
                Recusar
              </button>
              <button className="admin-btn primary" disabled={actingId === r.id} onClick={() => void decide(r.id, "approve")}>
                {actingId === r.id ? <Loader2 size={14} className="animate-spin" /> : null} Aprovar
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export default function AdminDashboardPage() {
  const isOwner = useAdminRole() === "owner";
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      adminApi.getStats(days)
        .then((r) => { if (!cancelled) { setStats(r.stats); setError(""); } })
        .catch((e: Error) => { if (!cancelled) setError(e.message); })
        .finally(() => { if (!cancelled) setLoading(false); });
    };
    load();
    // Atualização sem reload: revalida a cada 30s.
    const timer = setInterval(load, 30000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [days]);

  const maxFeatureUses = stats ? Math.max(...stats.featureUsage.map((f) => f.uses), 1) : 1;
  const newUsersTrend =
    stats && stats.newUsersWeek > 0
      ? { value: Math.round(((stats.newUsersDay * 7) / stats.newUsersWeek - 1) * 100), label: "vs semana" }
      : undefined;

  return (
    <div>
      <div className="admin-header">
        <div>
          <div className="kicker">PAINEL DE ADMINISTRAÇÃO</div>
          <h1>Visão geral</h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {RANGES.map((r) => (
            <button
              key={r.days}
              className={`admin-btn${days === r.days ? " primary" : ""}`}
              onClick={() => setDays(r.days)}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="admin-card" style={{ borderColor: "var(--red)" }}>
          <span className="admin-error">{error}</span>
        </div>
      )}

      {isOwner && <DeleteRequestsPanel />}

      {loading && !stats ? (
        <div className="admin-loading"><Loader2 size={18} className="animate-spin" /> Carregando métricas…</div>
      ) : stats ? (
        <>
          <div className="admin-grid cols-4" style={{ marginBottom: 14 }}>
            <StatCard
              icon={<Activity size={16} />}
              label="Usuários ativos (dia / semana / mês)"
              value={`${stats.activeUsersDay} / ${stats.activeUsersWeek} / ${stats.activeUsersMonth}`}
            />
            <StatCard
              icon={<UserPlus size={16} />}
              label="Novos usuários (dia / semana / mês)"
              value={`${stats.newUsersDay} / ${stats.newUsersWeek} / ${stats.newUsersMonth}`}
              trend={newUsersTrend}
            />
            <StatCard
              icon={<Timer size={16} />}
              label="Minutos de foco (7 dias / total)"
              value={`${stats.focusMinutesLast7Days.toLocaleString("pt-BR")} / ${stats.focusMinutesTotal.toLocaleString("pt-BR")}`}
            />
            <StatCard
              icon={<Crown size={16} />}
              label="Premium pagos / cortesia"
              value={`${stats.premiumPaidUsers.toLocaleString("pt-BR")} / ${stats.premiumGrantedUsers.toLocaleString("pt-BR")}`}
            />
          </div>

          <div className="admin-grid cols-4" style={{ marginBottom: 14 }}>
            <StatCard icon={<Activity size={16} />} label="Check-ins totais" value={stats.totalCheckins.toLocaleString("pt-BR")} />
            <StatCard icon={<Activity size={16} />} label="Hábitos concluídos" value={stats.totalHabitsCompleted.toLocaleString("pt-BR")} />
            <StatCard icon={<Activity size={16} />} label="Tarefas concluídas" value={stats.totalTasksCompleted.toLocaleString("pt-BR")} />
            <StatCard
              icon={<Activity size={16} />}
              label="Compras na loja"
              value={stats.storePurchases.toLocaleString("pt-BR")}
            />
          </div>

          <div className="admin-grid cols-2" style={{ marginBottom: 14 }}>
            <div className="admin-card">
              <h3>Engajamento ao longo do tempo</h3>
              <div className="subtitle">Minutos de foco e usuários ativos por dia ({days === 7 ? "últimos 7 dias" : days === 30 ? "últimos 30 dias" : "últimos 90 dias"})</div>
              <div style={{ width: "100%", height: 280 }}>
                <ResponsiveContainer>
                  <LineChart data={stats.timeline}>
                    <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatDateBR}
                      tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis yAxisId="left" tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} width={36} />
                    <Tooltip
                      contentStyle={{
                        background: "var(--bg-primary)",
                        border: "1px solid var(--border-strong)",
                        borderRadius: 10,
                        color: "var(--text)",
                      }}
                      labelFormatter={(label) => formatDateBR(String(label))}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="focusMinutes"
                      name="Minutos de foco"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      dot={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="activeUsers"
                      name="Usuários ativos"
                      stroke="var(--purple)"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="admin-card">
              <h3>Retenção</h3>
              <div className="subtitle">Usuários que continuaram ativos</div>
              <RetentionGauge value={stats.retention7Days} />
              <div style={{ display: "flex", justifyContent: "space-around", marginTop: 12, fontSize: 12, color: "var(--text-muted)" }}>
                <div>
                  <div className="stat-value" style={{ fontSize: 18 }}>{stats.avgStreak.toFixed(1)}</div>
                  <div>Streak médio</div>
                </div>
                <div>
                  <div className="stat-value" style={{ fontSize: 18 }}>{stats.totalUsers.toLocaleString("pt-BR")}</div>
                  <div>Usuários totais</div>
                </div>
                <div>
                  <div className="stat-value" style={{ fontSize: 18 }}>{stats.bannedUsers}</div>
                  <div>Banidos agora</div>
                </div>
              </div>
            </div>
          </div>

          <div className="admin-grid cols-3">
            <div className="admin-card">
              <h3>Usuários mais engajados</h3>
              <div className="subtitle">Top 5 por XP · últimos 30 dias de foco</div>
              {stats.topUsers.length === 0 ? (
                <div className="stat-label">Sem dados</div>
              ) : (
                stats.topUsers.slice(0, 5).map((u: TopUser, i: number) => (
                  <Link
                    key={u.id}
                    href={`/admin/usuarios/${u.id}`}
                    className="admin-feature-row"
                    style={{ textDecoration: "none", color: "inherit" }}
                  >
                    <span style={{ color: "var(--text-muted)", width: 16 }}>{i + 1}</span>
                    {u.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="admin-avatar" src={u.photoUrl} alt="" />
                    ) : (
                      <span className="admin-avatar placeholder">{u.displayName.slice(0, 1).toUpperCase()}</span>
                    )}
                    <span className="name" style={{ fontWeight: 700, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {u.displayName}
                    </span>
                    <span className="count">{u.xp.toLocaleString("pt-BR")} XP · {u.focusMinutes.toLocaleString("pt-BR")} min foco · {relativeActive(u.lastActiveAt)}</span>
                  </Link>
                ))
              )}
            </div>

            <div className="admin-card">
              <h3>Funcionalidades mais usadas</h3>
              <div className="subtitle">Total de eventos acumulados</div>
              {stats.featureUsage.length === 0 ? (
                <div className="stat-label">Sem dados</div>
              ) : (
                stats.featureUsage.map((f) => (
                  <div className="admin-feature-row" key={f.feature}>
                    <span style={{ width: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.feature}</span>
                    <div className="bar"><div style={{ width: `${(f.uses / maxFeatureUses) * 100}%` }} /></div>
                    <span className="count">{f.uses.toLocaleString("pt-BR")}</span>
                  </div>
                ))
              )}
            </div>

            <div className="admin-card">
              <h3>Segmentação</h3>
              <div className="subtitle">Premium vs Grátis e por nível</div>
              {stats.segmentationPremium.map((s, i) => (
                <div className="admin-segment-row" key={s.segment}>
                  <span className="dot" style={{ background: i === 0 ? "var(--orange)" : "var(--accent)" }} />
                  {s.segment}
                  <span className="count">{s.count.toLocaleString("pt-BR")}</span>
                </div>
              ))}
              <div className="subtitle" style={{ marginTop: 12, marginBottom: 4 }}>Por nível</div>
              {stats.segmentationLevel.length === 0 ? (
                <div className="stat-label">Sem dados</div>
              ) : (
                stats.segmentationLevel.map((s) => (
                  <div className="admin-segment-row" key={s.level}>
                    <span className="dot" style={{ background: "var(--purple)" }} />
                    Nível {s.level}
                    <span className="count">{s.count.toLocaleString("pt-BR")}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
