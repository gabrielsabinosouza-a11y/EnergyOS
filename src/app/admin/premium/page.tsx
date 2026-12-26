"use client";

import { useCallback, useEffect, useState } from "react";
import { Crown, Gift, Link2, Loader2, X } from "lucide-react";
import {
  adminApi,
  type CourtesyGrant,
  type PremiumAdminRow,
  type PremiumEvent,
  type UnmatchedPayment,
} from "@/lib/api-client";

const STATUS_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "paid", label: "Pago" },
  { value: "courtesy", label: "Cortesia" },
  { value: "late", label: "Em atraso" },
  { value: "canceled", label: "Cancelado c/ acesso" },
  { value: "expired", label: "Expirado" },
  { value: "refunded", label: "Reembolsado" },
  { value: "charged_back", label: "Chargeback" },
];

const PLAN_OPTIONS = [
  { value: "all", label: "Todos os planos" },
  { value: "weekly", label: "Semanal" },
  { value: "monthly", label: "Mensal" },
  { value: "bimonthly", label: "Bimestral" },
  { value: "quarterly", label: "Trimestral" },
  { value: "semiannual", label: "Semestral" },
  { value: "annual", label: "Anual" },
];

const BADGE_LABEL: Record<PremiumAdminRow["badge"], string> = {
  paid: "Pago",
  courtesy: "Cortesia",
  late: "Em atraso",
  canceled: "Cancelado c/ acesso",
  expired: "Expirado",
  refunded: "Reembolsado",
  charged_back: "Chargeback",
};

const PLAN_LABEL: Record<string, string> = {
  weekly: "Semanal", monthly: "Mensal", bimonthly: "Bimestral",
  quarterly: "Trimestral", semiannual: "Semestral", annual: "Anual",
};

function fmtDate(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString("pt-BR") : "—";
}
function fmtMoney(cents: number | null, currency: string | null): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: currency ?? "BRL" })
    .format(cents / 100);
}
function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR");
}

export default function AdminPremiumPage() {
  const [stats, setStats] = useState<{ paid: number; courtesy: number; late: number; canceled: number; mrrCents: number; currency: string } | null>(null);
  const [rows, setRows] = useState<PremiumAdminRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [plan, setPlan] = useState("all");
  const [sort, setSort] = useState("subscribed");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<{
    subscription: Record<string, unknown>;
    events: PremiumEvent[];
    courtesyGrants: CourtesyGrant[];
  } | null>(null);
  const [unmatched, setUnmatched] = useState<UnmatchedPayment[] | null>(null);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const [grantTarget, setGrantTarget] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const pageSize = 25;

  const load = useCallback(() => {
    setError("");
    Promise.all([
      adminApi.getPremiumStats().catch(() => null),
      adminApi.listPremium({ search, status, plan, sort, dir, page, pageSize }),
    ])
      .then(([s, list]) => {
        if (s) setStats(s);
        setRows(list.rows);
        setTotal(list.total);
      })
      .catch((e: Error) => setError(e.message));
  }, [search, status, plan, sort, dir, page]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!showUnmatched) return;
    adminApi.listUnmatchedPayments()
      .then((r) => setUnmatched(r.payments))
      .catch(() => setUnmatched([]));
  }, [showUnmatched]);

  const openDetail = (id: number) => {
    setDetail(null);
    adminApi.getPremiumDetail(id)
      .then(setDetail)
      .catch((e: Error) => setError(e.message));
  };

  const toggleSort = (col: string) => {
    if (sort === col) setDir(dir === "asc" ? "desc" : "asc");
    else { setSort(col); setDir("desc"); }
    setPage(1);
  };

  const SortTh = ({ col, children }: { col: string; children: React.ReactNode }) => (
    <th onClick={() => toggleSort(col)} style={{ cursor: "pointer", userSelect: "none" }}>
      {children}{sort === col ? (dir === "asc" ? " ↑" : " ↓") : ""}
    </th>
  );

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div>
      <div className="admin-header">
        <div>
          <div className="kicker">PAINEL ADMINISTRATIVO</div>
          <h1>Premium</h1>
        </div>
        <button
          className="admin-btn"
          onClick={() => setShowUnmatched((v) => !v)}
        >
          <Link2 size={14} /> Pagamentos não vinculados
          {unmatched && unmatched.length > 0 ? ` (${unmatched.length})` : ""}
        </button>
      </div>

      {error && <div className="admin-error">{error}</div>}

      {stats && (
        <div className="admin-grid cols-4" style={{ marginBottom: 14 }}>
          <div className="admin-card"><div className="stat-value">{stats.paid}</div><div className="stat-label">Assinaturas ativas pagas</div></div>
          <div className="admin-card"><div className="stat-value">{stats.courtesy}</div><div className="stat-label">Cortesias ativas</div></div>
          <div className="admin-card"><div className="stat-value">{stats.late}</div><div className="stat-label">Em atraso</div></div>
          <div className="admin-card"><div className="stat-value">{stats.canceled}</div><div className="stat-label">Cancelados c/ acesso</div></div>
          <div className="admin-card"><div className="stat-value">{fmtMoney(stats.mrrCents, stats.currency)}</div><div className="stat-label">MRR</div></div>
        </div>
      )}

      {showUnmatched && (
        <div className="admin-card" style={{ marginBottom: 16 }}>
          <h3>Pagamentos não vinculados</h3>
          {!unmatched ? <Loader2 className="animate-spin" size={16} /> : unmatched.length === 0 ? (
            <p className="subtitle">Nenhum pagamento pendente de vínculo.</p>
          ) : (
            <table className="admin-table">
              <thead><tr><th>Pedido</th><th>Assinatura</th><th>E-mail</th><th>Plano</th><th>Valor</th><th>Recebido em</th><th></th></tr></thead>
              <tbody>
                {unmatched.map((p) => (
                  <tr key={p.id}>
                    <td>{p.provider_order_id}</td>
                    <td>{p.provider_subscription_id ?? "—"}</td>
                    <td>{p.buyer_email}</td>
                    <td>{PLAN_LABEL[p.plan] ?? p.plan}</td>
                    <td>{fmtMoney(p.amount_cents, p.currency)}</td>
                    <td>{fmtDate(p.created_at)}</td>
                    <td>
                      <button
                        className="admin-btn"
                        onClick={async () => {
                          const profileId = window.prompt(`Vincular ${p.buyer_email} ao profile ID:`);
                          if (!profileId) return;
                          setBusy(true);
                          try {
                            await adminApi.linkUnmatchedPayment(p.id, profileId.trim());
                            setUnmatched((u) => u?.filter((x) => x.id !== p.id) ?? null);
                          } catch (e) { setError((e as Error).message); }
                          setBusy(false);
                        }}
                        disabled={busy}
                      >
                        Vincular
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

          <div className="admin-card" style={{ padding: 0, overflowX: "auto" }}>
          <div className="admin-toolbar" style={{ padding: "12px 16px", marginBottom: 0 }}>
          <input
            className="admin-input"
            style={{ maxWidth: 280 }}
            placeholder="Buscar por nome, e-mail ou username…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
          <select className="admin-select" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className="admin-select" value={plan} onChange={(e) => { setPlan(e.target.value); setPage(1); }}>
            {PLAN_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>

        {!rows ? (
          <div className="admin-loading"><Loader2 size={18} className="animate-spin" /> Carregando…</div>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <SortTh col="name">Usuário</SortTh>
                <SortTh col="plan">Plano</SortTh>
                <th>Conta criada</th>
                <SortTh col="status">Status</SortTh>
                <SortTh col="subscribed">Assinou em</SortTh>
                <th>Último pagamento</th>
                <SortTh col="amount">Valor</SortTh>
                <th>Próx. cobrança</th>
                <SortTh col="access">Acesso até</SortTh>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.subscriptionId} onClick={() => openDetail(r.subscriptionId)} style={{ cursor: "pointer" }}>
                  <td>
                    <div className="admin-user-cell">
                      {r.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="admin-avatar" src={r.photoUrl} alt="" />
                      ) : (
                        <span className="admin-avatar placeholder">{(r.displayName ?? "?").slice(0, 1).toUpperCase()}</span>
                      )}
                      <div>
                        <div style={{ fontWeight: 600 }}>{r.displayName ?? "—"}</div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{r.email ?? r.profileId}</div>
                      </div>
                    </div>
                  </td>
                  <td>{PLAN_LABEL[r.plan] ?? r.plan}{r.frequency && r.frequency !== r.plan ? ` (${r.frequency})` : ""}</td>
                  <td>{fmtDate(r.accountCreatedAt)}</td>
                  <td><span className={`admin-badge premium-${r.badge}`}>{BADGE_LABEL[r.badge]}</span></td>
                  <td>{fmtDate(r.subscribedAt)}</td>
                  <td>{fmtDate(r.lastPaymentAt)}</td>
                  <td>{fmtMoney(r.amountCents, r.currency)}</td>
                  <td>{fmtDate(r.nextBillingAt)}</td>
                  <td>{fmtDate(r.accessUntil)}</td>
                  <td>
                    <button
                      className="admin-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setGrantTarget({ id: r.profileId, name: r.displayName ?? r.email ?? r.profileId });
                      }}
                    >
                      <Gift size={12} /> Cortesia
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={10} style={{ textAlign: "center", color: "var(--text-muted)" }}>Nenhuma assinatura encontrada.</td></tr>
              )}
            </tbody>
          </table>
        )}

        {totalPages > 1 && (
          <div className="admin-pagination">
            <button className="admin-btn icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Anterior">
              <span>‹</span>
            </button>
            <span>Página {page} de {totalPages} ({total})</span>
            <button className="admin-btn icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Próxima">
              <span>›</span>
            </button>
          </div>
        )}
          </div>

      {detail && (
        <div className="admin-drawer-overlay" onClick={() => setDetail(null)}>
          <div className="admin-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="admin-drawer-header">
              <h3>Detalhes da assinatura</h3>
              <button className="admin-btn" onClick={() => setDetail(null)}><X size={14} /></button>
            </div>
            <div className="admin-drawer-body">
              <p><strong>Plano:</strong> {PLAN_LABEL[String(detail.subscription.plan)] ?? String(detail.subscription.plan)}</p>
              <p><strong>Status:</strong> {String(detail.subscription.status)}</p>
              <p><strong>Acesso até:</strong> {fmtDate(String(detail.subscription.access_until))}</p>
              <p><strong>Provider:</strong> {String(detail.subscription.provider)}</p>
              {detail.courtesyGrants.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <h4 style={{ marginBottom: 6 }}>Cortesias</h4>
                  {detail.courtesyGrants.map((g) => (
                    <div key={g.id} style={{ fontSize: 13, marginBottom: 6, padding: "6px 8px", background: "var(--bg-surface)", borderRadius: 8 }}>
                      <div>{g.status === "active" ? "Ativa" : "Revogada"} — {g.reason}</div>
                      <div style={{ color: "var(--text-muted)", fontSize: 11 }}>
                        {fmtDateTime(g.created_at)}{g.revoked_at ? ` · revogada ${fmtDateTime(g.revoked_at)}: ${g.revoke_reason}` : ""}
                      </div>
                      {g.status === "active" && (
                        <button
                          className="admin-btn"
                          style={{ marginTop: 4 }}
                          onClick={async () => {
                            const reason = window.prompt("Motivo da revogação (obrigatório):");
                            if (!reason?.trim()) return;
                            if (!window.confirm("Revogar a cortesia Premium deste usuário?")) return;
                            await adminApi.revokeCourtesy(g.id, reason.trim());
                            openDetail(detail.subscription.id as number);
                            load();
                          }}
                        >
                          Revogar cortesia
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <h4 style={{ margin: "16px 0 6px" }}>Histórico de eventos</h4>
              {detail.events.length === 0 ? (
                <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Sem eventos registrados.</p>
              ) : (
                <table className="admin-table">
                  <thead><tr><th>Evento</th><th>Pedido</th><th>Data</th></tr></thead>
                  <tbody>
                    {detail.events.map((e) => (
                      <tr key={e.id}>
                        <td>{e.event_type}</td>
                        <td>{e.provider_order_id}</td>
                        <td>{fmtDateTime(e.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {grantTarget && (
        <GrantCourtesyModal
          target={grantTarget}
          onClose={() => setGrantTarget(null)}
          onDone={() => { setGrantTarget(null); load(); }}
        />
      )}
    </div>
  );
}

function GrantCourtesyModal({ target, onClose, onDone }: {
  target: { id: string; name: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await adminApi.grantCourtesy({
        profileId: target.id,
        reason: reason.trim(),
        accessUntil: until || null,
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="admin-drawer-overlay" onClick={onClose}>
      <div className="admin-drawer" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="admin-drawer-header">
          <h3><Crown size={16} style={{ marginRight: 6 }} /> Conceder cortesia Premium</h3>
          <button className="admin-btn" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="admin-drawer-body">
          <p style={{ fontSize: 13 }}>Usuário: <strong>{target.name}</strong> ({target.id})</p>
          {!confirming ? (
            <>
              <label style={{ display: "block", fontSize: 13, marginTop: 12 }}>
                Motivo (obrigatório)
                <input
                  style={{ width: "100%", marginTop: 4 }}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ex.: parceria, compensação, beta tester…"
                />
              </label>
              <label style={{ display: "block", fontSize: 13, marginTop: 12 }}>
                Acesso até (opcional — vazio = 1 ano)
                <input
                  style={{ width: "100%", marginTop: 4 }}
                  type="date"
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                />
              </label>
              {error && <div className="admin-error" style={{ marginTop: 8 }}>{error}</div>}
              <button
                className="admin-btn"
                style={{ marginTop: 16 }}
                disabled={!reason.trim() || busy}
                onClick={() => setConfirming(true)}
              >
                Continuar
              </button>
            </>
          ) : (
            <>
              <p style={{ marginTop: 12, fontSize: 14 }}>
                Confirmar concessão de <strong>Premium cortesia</strong> para{" "}
                <strong>{target.name}</strong>?
                <br /><span style={{ color: "var(--text-muted)" }}>Motivo: {reason}</span>
              </p>
              {error && <div className="admin-error" style={{ marginTop: 8 }}>{error}</div>}
              <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                <button className="admin-btn" disabled={busy} onClick={submit}>
                  {busy ? <Loader2 size={14} className="animate-spin" /> : "Confirmar"}
                </button>
                <button className="admin-btn" disabled={busy} onClick={() => setConfirming(false)}>
                  Voltar
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
