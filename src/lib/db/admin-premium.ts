import pool from "../db";
import { parseProfileId, ValidationError } from "./validation";
import { PLAN_CYCLE_MONTHS, type PremiumPlan, type SubscriptionStatus } from "@/config/premium";

/**
 * Camada de dados do painel admin de Premium: listagem, estatísticas, cortesias
 * e pagamentos não vinculados. Toda escrita gera linha em admin_audit_log.
 */

export type PremiumRowStatus =
  | "paid" | "courtesy" | "late" | "canceled" | "expired"
  | "refunded" | "charged_back";

export interface PremiumAdminRow {
  subscriptionId: number;
  profileId: string;
  displayName: string | null;
  email: string | null;
  photoUrl: string | null;
  provider: string;
  plan: PremiumPlan;
  frequency: string | null;
  status: SubscriptionStatus;
  badge: PremiumRowStatus;
  accountCreatedAt: string;
  subscribedAt: string;
  lastPaymentAt: string | null;
  amountCents: number | null;
  currency: string | null;
  nextBillingAt: string | null;
  accessUntil: string;
}

const COURTESY_SQL = `s.provider in ('courtesy','dev','comp')`;
const COURTESY_PROVIDERS = new Set(["courtesy", "dev", "comp"]);

function badgeFor(provider: string, status: SubscriptionStatus, accessUntil: string): PremiumRowStatus {
  if (COURTESY_PROVIDERS.has(provider)) return "courtesy";
  if (status === "refunded") return "refunded";
  if (status === "charged_back") return "charged_back";
  if (status === "late") return "late";
  if (status === "canceled") return new Date(accessUntil).getTime() > Date.now() ? "canceled" : "expired";
  if (status === "active") return new Date(accessUntil).getTime() > Date.now() ? "paid" : "expired";
  return "expired";
}

const SORTABLE: Record<string, string> = {
  name: "p.display_name",
  email: "p.email",
  plan: "s.plan",
  status: "s.status",
  subscribed: "s.created_at",
  access: "s.access_until",
  amount: "s.amount_cents",
};

export async function listPremiumAdmin(opts: {
  search?: string;
  status?: string;
  plan?: string;
  sort?: string;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 25));
  const conditions: string[] = [];
  const values: unknown[] = [];

  if (opts.search) {
    values.push(`%${opts.search.toLowerCase()}%`);
    conditions.push(
      `(lower(coalesce(p.display_name,'')) like $${values.length}
        or lower(coalesce(p.email,'')) like $${values.length}
        or lower(coalesce(p.username,'')) like $${values.length})`,
    );
  }
  if (opts.status && opts.status !== "all") {
    // Badge-level filters are computed in SQL to match the UI exactly.
    const badgeSql: Record<string, string> = {
      paid: `s.provider = 'kiwify' and s.status = 'active' and s.access_until > now()`,
      courtesy: COURTESY_SQL,
      late: `s.provider = 'kiwify' and s.status = 'late'`,
      canceled: `s.provider = 'kiwify' and s.status = 'canceled' and s.access_until > now()`,
      expired: `(s.provider = 'kiwify' and (s.status = 'ended' or s.access_until <= now())
                  and s.status not in ('refunded','charged_back'))
                 or (s.status = 'canceled' and s.access_until <= now())`,
      refunded: `s.status = 'refunded'`,
      charged_back: `s.status = 'charged_back'`,
    };
    if (badgeSql[opts.status]) conditions.push(`(${badgeSql[opts.status]})`);
  }
  if (opts.plan && opts.plan !== "all") {
    values.push(opts.plan);
    conditions.push(`s.plan = $${values.length}`);
  }
  const where = conditions.length ? `where ${conditions.join(" and ")}` : "";

  const sortCol = SORTABLE[opts.sort ?? ""] ?? "s.created_at";
  const dir = opts.dir === "asc" ? "asc" : "desc";

  const count = await pool.query<{ n: string }>(
    `select count(*)::text as n
     from subscriptions s join profiles p on p.id = s.profile_id ${where}`,
    values,
  );
  const total = Number(count.rows[0]?.n ?? 0);

  values.push(pageSize, (page - 1) * pageSize);
  const result = await pool.query<{
    id: string; profile_id: string; display_name: string | null; email: string | null;
    photo_url: string | null; provider: string; plan: PremiumPlan; frequency: string | null;
    status: SubscriptionStatus; access_until: Date | string; created_at: Date | string;
    account_created_at: Date | string; last_payment_at: Date | string | null;
    amount_cents: number | null; currency: string | null; next_billing_at: Date | string | null;
  }>(
    `select s.id, s.profile_id, p.display_name, p.email, p.photo_url, s.provider,
            s.plan, s.frequency, s.status, s.access_until, s.created_at,
            p.created_at as account_created_at, s.last_payment_at, s.amount_cents,
            s.currency, s.next_billing_at
     from subscriptions s join profiles p on p.id = s.profile_id
     ${where}
     order by ${sortCol} ${dir} nulls last, s.id desc
     limit $${values.length - 1} offset $${values.length}`,
    values,
  );

  return {
    rows: result.rows.map((r) => ({
      subscriptionId: Number(r.id),
      profileId: r.profile_id,
      displayName: r.display_name,
      email: r.email,
      photoUrl: r.photo_url,
      provider: r.provider,
      plan: r.plan,
      frequency: r.frequency,
      status: r.status,
      badge: badgeFor(r.provider, r.status, new Date(r.access_until).toISOString()),
      accountCreatedAt: new Date(r.account_created_at).toISOString(),
      subscribedAt: new Date(r.created_at).toISOString(),
      lastPaymentAt: r.last_payment_at ? new Date(r.last_payment_at).toISOString() : null,
      amountCents: r.amount_cents,
      currency: r.currency,
      nextBillingAt: r.next_billing_at ? new Date(r.next_billing_at).toISOString() : null,
      accessUntil: new Date(r.access_until).toISOString(),
    })),
    total,
    page,
    pageSize,
  };
}

export async function getPremiumStats() {
  const [cards, mrrRows, currency] = await Promise.all([
    pool.query<{
      paid: string; courtesy: string; late: string; canceled: string;
    }>(
      `select
         count(*) filter (where s.provider = 'kiwify' and s.status = 'active' and s.access_until > now())::text as paid,
         count(*) filter (where ${COURTESY_SQL})::text as courtesy,
         count(*) filter (where s.provider = 'kiwify' and s.status = 'late')::text as late,
         count(*) filter (where s.provider = 'kiwify' and s.status = 'canceled' and s.access_until > now())::text as canceled
       from subscriptions s`,
    ),
    // MRR (paid only): each plan's amount ÷ its cycle length in months.
    pool.query<{ amount_cents: number; plan: PremiumPlan }>(
      `select amount_cents, plan from subscriptions s
       where s.provider = 'kiwify' and s.status = 'active' and s.access_until > now()
         and s.amount_cents is not null`,
    ),
    pool.query<{ currency: string | null }>(
      `select currency from subscriptions
       where provider = 'kiwify' and currency is not null limit 1`,
    ),
  ]);
  const monthlyCents = mrrRows.rows.reduce(
    (acc, r) => acc + r.amount_cents / PLAN_CYCLE_MONTHS[r.plan],
    0,
  );
  const c = cards.rows[0];
  return {
    paid: Number(c?.paid ?? 0),
    courtesy: Number(c?.courtesy ?? 0),
    late: Number(c?.late ?? 0),
    canceled: Number(c?.canceled ?? 0),
    mrrCents: Math.round(monthlyCents),
    currency: currency.rows[0]?.currency ?? "BRL",
  };
}

/** Grant (or extend) courtesy Premium. Reason is required. */
export async function grantCourtesy(opts: {
  profileId: string; adminId: string; reason: string; accessUntil?: Date | null;
}) {
  const profileId = parseProfileId(opts.profileId);
  const reason = opts.reason?.trim();
  if (!reason) throw new ValidationError("Motivo é obrigatório.");
  const client = await pool.connect();
  try {
    await client.query("begin");
    const grant = await client.query<{ id: string }>(
      `insert into courtesy_grants (profile_id, granted_by, reason, access_until)
       values ($1, $2, $3, $4) returning id`,
      [profileId, opts.adminId, reason, opts.accessUntil ?? null],
    );
    const grantId = grant.rows[0].id;
    const until = opts.accessUntil ?? new Date(Date.now() + 365 * 24 * 3600 * 1000);
    await client.query(
      `insert into subscriptions
         (profile_id, provider, provider_subscription_id, plan, status, access_until, raw)
       values ($1, 'courtesy', $2, 'monthly', 'active', $3, $4)
       on conflict (provider, provider_subscription_id) where provider_subscription_id is not null
       do update set status = 'active', access_until = excluded.access_until, updated_at = now()`,
      [profileId, `courtesy-${grantId}`, until, JSON.stringify({ grantId, reason })],
    );
    await client.query(
      `insert into admin_audit_log (admin_id, action, target_type, target_id, details)
       values ($1, 'premium.grant_courtesy', 'profile', $2, $3)`,
      [opts.adminId, profileId, JSON.stringify({ grantId, reason, accessUntil: until })],
    );
    await client.query("commit");
    return { grantId };
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

/** Revoke an active courtesy grant. Reason is required. */
export async function revokeCourtesy(opts: {
  grantId: number; adminId: string; reason: string;
}) {
  const reason = opts.reason?.trim();
  if (!reason) throw new ValidationError("Motivo é obrigatório.");
  const client = await pool.connect();
  try {
    await client.query("begin");
    const grant = await client.query<{ profile_id: string; status: string }>(
      `update courtesy_grants
       set status = 'revoked', revoked_at = now(), revoked_by = $2, revoke_reason = $3
       where id = $1 and status = 'active'
       returning profile_id, status`,
      [opts.grantId, opts.adminId, reason],
    );
    if (!grant.rows[0]) throw new ValidationError("Cortesia não encontrada ou já revogada.");
    const profileId = grant.rows[0].profile_id;
    await client.query(
      `update subscriptions set status = 'ended', access_until = now(), updated_at = now()
       where profile_id = $1 and provider = 'courtesy' and status = 'active'`,
      [profileId],
    );
    await client.query(
      `insert into admin_audit_log (admin_id, action, target_type, target_id, details)
       values ($1, 'premium.revoke_courtesy', 'profile', $2, $3)`,
      [opts.adminId, profileId, JSON.stringify({ grantId: opts.grantId, reason })],
    );
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

export async function listCourtesyGrants(profileId?: string) {
  const values: unknown[] = [];
  let where = "";
  if (profileId) {
    values.push(profileId);
    where = "where g.profile_id = $1";
  }
  const result = await pool.query(
    `select g.id, g.profile_id, g.reason, g.status, g.access_until, g.created_at,
            g.revoked_at, g.revoked_by, g.revoke_reason, p.display_name, p.email
     from courtesy_grants g join profiles p on p.id = g.profile_id
     ${where} order by g.created_at desc limit 200`,
    values,
  );
  return result.rows;
}

/** Drawer detail: subscription + webhook event history. */
export async function getPremiumSubscriptionDetail(subscriptionId: number) {
  const sub = await pool.query(
    `select s.*, p.display_name, p.email, p.photo_url, p.created_at as account_created_at
     from subscriptions s join profiles p on p.id = s.profile_id
     where s.id = $1`,
    [subscriptionId],
  );
  if (!sub.rows[0]) return null;
  const events = await pool.query(
    `select id, event_type, provider_order_id, created_at, payload
     from subscription_events
     where provider = 'kiwify'
       and (provider_subscription_id = $1 or provider_order_id = $2)
     order by created_at desc limit 100`,
    [sub.rows[0].provider_subscription_id, sub.rows[0].provider_order_id ?? ""],
  );
  const grants = await listCourtesyGrants(sub.rows[0].profile_id);
  return { subscription: sub.rows[0], events: events.rows, courtesyGrants: grants };
}

/** Unmatched payments parked by the webhook, awaiting manual linking. */
export async function listUnmatchedPayments() {
  const result = await pool.query(
    `select id, provider_subscription_id, provider_order_id, buyer_email, plan,
            status, access_until, amount_cents, currency, created_at
     from pending_subscriptions
     where claimed_by is null
     order by created_at desc limit 200`,
  );
  return result.rows;
}

/** Manually link a parked payment to a profile (admin action, audited). */
export async function linkUnmatchedPayment(opts: {
  pendingId: number; profileId: string; adminId: string;
}) {
  const profileId = parseProfileId(opts.profileId);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const pending = await client.query<{
      provider_subscription_id: string | null; provider_order_id: string;
      buyer_email: string; plan: PremiumPlan; status: SubscriptionStatus;
      access_until: Date | string; started_at: Date | string | null;
      next_billing_at: Date | string | null; payment_status: string | null;
      provider_customer_id: string | null; amount_cents: number | null; currency: string | null;
    }>(
      `select * from pending_subscriptions where id = $1 and claimed_by is null for update`,
      [opts.pendingId],
    );
    const p = pending.rows[0];
    if (!p) throw new ValidationError("Pagamento não encontrado ou já vinculado.");
    if (p.status !== "ended" && p.status !== "refunded" && p.status !== "charged_back") {
      await client.query(
        `insert into subscriptions
           (profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
            plan, status, access_until, started_at, next_billing_at, payment_status,
            provider_customer_id, amount_cents, currency, frequency, raw)
         values ($1, 'kiwify', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, null)
         on conflict (provider, provider_subscription_id) where provider_subscription_id is not null
         do update set profile_id = excluded.profile_id, status = excluded.status,
           access_until = excluded.access_until, updated_at = now()`,
        [
          profileId, p.provider_subscription_id, p.provider_order_id, p.buyer_email,
          p.plan, p.status, p.access_until, p.started_at, p.next_billing_at,
          p.payment_status, p.provider_customer_id, p.amount_cents, p.currency, p.plan,
        ],
      );
    }
    await client.query(
      `update pending_subscriptions set claimed_by = $2, updated_at = now() where id = $1`,
      [opts.pendingId, profileId],
    );
    await client.query(
      `insert into admin_audit_log (admin_id, action, target_type, target_id, details)
       values ($1, 'premium.link_unmatched', 'profile', $2, $3)`,
      [opts.adminId, profileId, JSON.stringify({ pendingId: opts.pendingId, orderId: p.provider_order_id })],
    );
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
