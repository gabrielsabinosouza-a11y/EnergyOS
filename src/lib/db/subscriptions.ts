import pool from "../db";
import { parseProfileId, ValidationError } from "./validation";
import { ACCESS_GRANTING_STATUSES, type PremiumPlan, type SubscriptionStatus } from "@/config/premium";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  entitlementsFor,
  freeEntitlements,
  type PremiumEntitlements,
  type PremiumStatus,
  type SubscriptionInfo,
} from "@/lib/premium";

/**
 * Camada de dados de assinaturas Premium (Kiwify). Toda a lógica de "quem é
 * premium" passa por aqui — nunca reimplemente o predicado em outro lugar.
 */

interface SubscriptionRow {
  profile_id: string;
  provider: string;
  provider_subscription_id: string | null;
  provider_order_id: string | null;
  buyer_email: string | null;
  plan: PremiumPlan;
  status: SubscriptionStatus;
  access_until: Date | string;
  started_at: Date | string | null;
  next_billing_at: Date | string | null;
  payment_status: string | null;
}

/** Fragmento SQL canônico: a assinatura concede acesso AGORA. */
const ACTIVE_SQL = `status = any($1::text[]) and access_until > now()`;

function mapSubscription(row: SubscriptionRow): SubscriptionInfo {
  return {
    plan: row.plan,
    status: row.status,
    accessUntil: new Date(row.access_until).toISOString(),
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    nextBillingAt: row.next_billing_at ? new Date(row.next_billing_at).toISOString() : null,
    paymentStatus: row.payment_status,
    provider: row.provider,
  };
}

const SUBSCRIPTION_SELECT = `select profile_id, provider, provider_subscription_id, provider_order_id,
                                    buyer_email, plan, status, access_until, started_at,
                                    next_billing_at, payment_status
                             from subscriptions`;

/** Assinatura que ainda concede acesso (melhor linha ativa do usuário). */
async function getActiveSubscription(profileId: string): Promise<SubscriptionInfo | null> {
  const result = await pool.query<SubscriptionRow>(
    `${SUBSCRIPTION_SELECT}
     where profile_id = $2 and ${ACTIVE_SQL}
     order by access_until desc
     limit 1`,
    [[...ACCESS_GRANTING_STATUSES], profileId],
  );
  const row = result.rows[0];
  return row ? mapSubscription(row) : null;
}

async function getLatestSubscription(profileId: string): Promise<SubscriptionInfo | null> {
  const result = await pool.query<SubscriptionRow>(
    `${SUBSCRIPTION_SELECT}
     where profile_id = $1
     order by updated_at desc, id desc
     limit 1`,
    [profileId],
  );
  const row = result.rows[0];
  return row ? mapSubscription(row) : null;
}

/** Status Premium completo para a API /api/premium. */
export async function getPremiumStatus(profileId: string): Promise<PremiumStatus> {
  parseProfileId(profileId);
  const [activeSubscription, subscription] = await Promise.all([
    getActiveSubscription(profileId),
    getLatestSubscription(profileId),
  ]);
  const isPremium = activeSubscription !== null;
  return {
    entitlements: isPremium
      ? { ...entitlementsFor(true), showPremiumBadge: await getShowPremiumBadge(profileId) }
      : { ...freeEntitlements(), showPremiumBadge: await getShowPremiumBadge(profileId) },
    subscription,
  };
}

/** Apenas os entitlements (atalho para enforcement em endpoints). */
export async function getEntitlements(profileId: string): Promise<PremiumEntitlements> {
  parseProfileId(profileId);
  const subscription = await getActiveSubscription(profileId);
  const base = entitlementsFor(subscription !== null);
  return { ...base, showPremiumBadge: await getShowPremiumBadge(profileId) };
}

/**
 * Batch: retorna o conjunto de profile_ids Premium entre os informados.
 * Usado para propagar `isPremium` em listas (amigos, busca, membros, chat).
 */
export async function getPremiumProfileIds(profileIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(profileIds.filter(Boolean))];
  if (ids.length === 0) return new Set();
  const result = await pool.query<{ profile_id: string }>(
    `select distinct profile_id from subscriptions
     where profile_id = any($2::text[]) and ${ACTIVE_SQL}`,
    [[...ACCESS_GRANTING_STATUSES], ids],
  );
  return new Set(result.rows.map((r) => r.profile_id));
}

/** Atalho booleano para um único usuário. */
export async function isPremiumUser(profileId: string): Promise<boolean> {
  parseProfileId(profileId);
  const result = await pool.query<{ ok: boolean }>(
    `select exists(
       select 1 from subscriptions
       where profile_id = $2 and ${ACTIVE_SQL}
     ) as ok`,
    [[...ACCESS_GRANTING_STATUSES], profileId],
  );
  return result.rows[0]?.ok === true;
}

/** Preferência de exibição do selo (user_settings.show_premium_badge). */
export async function getShowPremiumBadge(profileId: string): Promise<boolean> {
  const result = await pool.query<{ show_premium_badge: boolean | null }>(
    `select show_premium_badge from user_settings where profile_id = $1`,
    [profileId],
  );
  return result.rows[0]?.show_premium_badge ?? true;
}

/* ------------------------------------------------------------------ */
/*  Escrita — usada pelo webhook Kiwify e pelo grant de dev            */
/* ------------------------------------------------------------------ */

export interface KiwifySubscriptionEvent {
  eventType: string;
  subscriptionId?: string;
  orderId?: string;
  plan: PremiumPlan;
  status?: SubscriptionStatus;
  accessUntil: Date | null;
  startedAt?: Date | null;
  nextBillingAt?: Date | null;
  paymentStatus?: string | null;
  providerCustomerId?: string | null;
  buyerEmail?: string;
  profileId?: string;
  raw?: unknown;
}

/**
 * Registra o evento (dedup por provider+order_id+event_type) e faz upsert da
 * assinatura. Retorna "processed" | "duplicate".
 */
export async function recordSubscriptionEvent(
  event: KiwifySubscriptionEvent,
): Promise<"processed" | "duplicate"> {
  const client = await pool.connect();
  try {
    await client.query("begin");

    const inserted = await client.query(
      `insert into subscription_events
         (provider, event_type, provider_subscription_id, provider_order_id, profile_id, payload)
       values ('kiwify', $1, $2, $3, $4, $5)
       on conflict (provider, provider_order_id, event_type) do nothing
       returning id`,
      [
        event.eventType,
        event.subscriptionId ?? null,
        event.orderId ?? "",
        event.profileId ?? null,
        event.raw ? JSON.stringify(event.raw) : null,
      ],
    );
    if (inserted.rows.length === 0) {
      await client.query("rollback");
      return "duplicate";
    }

    // Informational events (such as PIX issued or a declined renewal) update
    // payment metadata only and never grant or revoke access by themselves.
    if (event.subscriptionId && event.profileId && !event.status && event.paymentStatus) {
      await client.query(
        `update subscriptions
         set provider_order_id = coalesce($2, provider_order_id),
             payment_status = $3,
             raw = $4,
             updated_at = now()
         where provider = 'kiwify' and provider_subscription_id = $1`,
        [
          event.subscriptionId,
          event.orderId ?? null,
          event.paymentStatus,
          event.raw ? JSON.stringify(event.raw) : null,
        ],
      );
    }

    if (event.subscriptionId && event.profileId && event.status) {
      const current = await client.query<{ access_until: Date | string }>(
        `select access_until from subscriptions
         where provider = 'kiwify' and provider_subscription_id = $1
         for update`,
        [event.subscriptionId],
      );
      const accessUntil = event.accessUntil ?? current.rows[0]?.access_until ?? null;
      if (event.status === "active" && !accessUntil) {
        throw new ValidationError("Kiwify approval is missing the paid-through date.");
      }
      if (!accessUntil) {
        await client.query("commit");
        return "processed";
      }
      await client.query(
        `insert into subscriptions
           (profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
            plan, status, access_until, started_at, next_billing_at, payment_status,
            provider_customer_id, raw)
         values ($1, 'kiwify', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         on conflict (provider, provider_subscription_id) where provider_subscription_id is not null
         do update set
           profile_id = excluded.profile_id,
           provider_order_id = excluded.provider_order_id,
           buyer_email = coalesce(excluded.buyer_email, subscriptions.buyer_email),
           plan = excluded.plan,
           status = excluded.status,
           access_until = excluded.access_until,
           started_at = coalesce(excluded.started_at, subscriptions.started_at),
           next_billing_at = coalesce(excluded.next_billing_at, subscriptions.next_billing_at),
           payment_status = coalesce(excluded.payment_status, subscriptions.payment_status),
           provider_customer_id = coalesce(excluded.provider_customer_id, subscriptions.provider_customer_id),
           raw = excluded.raw,
           updated_at = now()`,
        [
          event.profileId,
          event.subscriptionId,
          event.orderId ?? null,
          event.buyerEmail ?? null,
          event.plan,
          event.status,
          accessUntil,
          event.startedAt ?? null,
          event.nextBillingAt ?? null,
          event.paymentStatus ?? null,
          event.providerCustomerId ?? null,
          event.raw ? JSON.stringify(event.raw) : null,
        ],
      );
    }

    await client.query("commit");
    return "processed";
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Dev-only: concede ou revoga Premium diretamente (sem Kiwify).
 * Nunca chamar em produção — a rota já é bloqueada por env.
 */
export async function devSetPremium(
  profileId: string,
  grant: boolean,
  plan: PremiumPlan = "monthly",
): Promise<void> {
  parseProfileId(profileId);
  if (!grant) {
    await pool.query(
      `update subscriptions set status = 'ended', access_until = now(), updated_at = now()
       where profile_id = $1 and provider = 'dev'`,
      [profileId],
    );
    return;
  }
  await pool.query(
    `insert into subscriptions
       (profile_id, provider, provider_subscription_id, plan, status, access_until)
     values ($1, 'dev', $2, $3, 'active', now() + interval '30 days')
     on conflict (provider, provider_subscription_id) where provider_subscription_id is not null
     do update set status = 'active', access_until = now() + interval '30 days', updated_at = now()`,
    [profileId, `dev-${profileId}`, plan],
  );
}

/** Valida que um plano é mensal ou anual. */
export function parsePlan(value: unknown): PremiumPlan {
  if (value === "monthly" || value === "annual") return value;
  throw new ValidationError("Plano inválido.");
}

/* ------------------------------------------------------------------ */
/*  Compras pendentes (webhook sem usuário correspondente)             */
/* ------------------------------------------------------------------ */

/**
 * Estaciona uma compra do Kiwify que não pôde ser vinculada a um profile
 * (nem por tracking param nem por e-mail). Idempotente por order_id.
 */
export async function parkPendingSubscription(event: KiwifySubscriptionEvent & { buyerEmail: string }): Promise<void> {
  if (!event.status || !event.accessUntil || !event.subscriptionId) return;
  await pool.query(
    `insert into pending_subscriptions
       (provider, provider_subscription_id, provider_order_id, buyer_email,
        plan, status, access_until, started_at, next_billing_at, payment_status,
        provider_customer_id, raw)
     values ('kiwify', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     on conflict (provider, provider_order_id)
     do update set
       provider_subscription_id = excluded.provider_subscription_id,
       status = excluded.status,
       access_until = excluded.access_until,
       started_at = coalesce(excluded.started_at, pending_subscriptions.started_at),
       next_billing_at = coalesce(excluded.next_billing_at, pending_subscriptions.next_billing_at),
       payment_status = coalesce(excluded.payment_status, pending_subscriptions.payment_status),
       provider_customer_id = coalesce(excluded.provider_customer_id, pending_subscriptions.provider_customer_id),
       raw = excluded.raw`,
    [
      event.subscriptionId ?? null,
      event.orderId ?? "",
      event.buyerEmail.toLowerCase(),
      event.plan,
      event.status,
      event.accessUntil,
      event.startedAt ?? null,
      event.nextBillingAt ?? null,
      event.paymentStatus ?? null,
      event.providerCustomerId ?? null,
      event.raw ? JSON.stringify(event.raw) : null,
    ],
  );
}

/**
 * Vincula compras pendentes ao profile cuja linha em `profiles` tem o mesmo
 * e-mail. Retorna quantas foram reivindicadas. Chamada no signup/claim.
 */
export async function claimPendingSubscriptions(
  profileId: string,
  verifiedEmail?: string | null,
): Promise<number> {
  parseProfileId(profileId);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const profile = verifiedEmail ? null : await client.query<{ email: string | null }>(
      `select email from profiles where id = $1`,
      [profileId],
    );
    const email = verifiedEmail?.trim().toLowerCase() ?? profile?.rows[0]?.email?.toLowerCase();
    if (!email) {
      await client.query("rollback");
      return 0;
    }
    const pending = await client.query<{
      provider_subscription_id: string | null;
      provider_order_id: string | null;
      buyer_email: string;
      plan: PremiumPlan;
      status: SubscriptionStatus;
      access_until: Date | string;
      started_at: Date | string | null;
      next_billing_at: Date | string | null;
      payment_status: string | null;
      provider_customer_id: string | null;
      raw: unknown;
    }>(
      `select * from pending_subscriptions
       where claimed_by is null and lower(buyer_email) = $1
       order by created_at`,
      [email],
    );
    for (const row of pending.rows) {
      // Só materializa como assinatura se o status ainda concede acesso
      // (canceled/ended históricos ficam apenas no log de eventos).
      await client.query(
        `insert into subscription_events
           (provider, event_type, provider_subscription_id, provider_order_id, profile_id, payload)
         values ('kiwify', 'pending_claimed', $1, $2, $3, $4)
         on conflict (provider, provider_order_id, event_type) do nothing`,
        [
          row.provider_subscription_id,
          row.provider_order_id ?? "",
          profileId,
          row.raw ? JSON.stringify(row.raw) : null,
        ],
      );
      if (row.provider_subscription_id && ACCESS_GRANTING_STATUSES.includes(row.status)) {
        await client.query(
          `insert into subscriptions
             (profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
              plan, status, access_until, started_at, next_billing_at, payment_status,
              provider_customer_id, raw)
           values ($1, 'kiwify', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           on conflict (provider, provider_subscription_id) where provider_subscription_id is not null
           do update set
             profile_id = excluded.profile_id,
             provider_order_id = excluded.provider_order_id,
             buyer_email = coalesce(excluded.buyer_email, subscriptions.buyer_email),
             plan = excluded.plan,
             status = excluded.status,
             access_until = excluded.access_until,
             started_at = coalesce(excluded.started_at, subscriptions.started_at),
             next_billing_at = coalesce(excluded.next_billing_at, subscriptions.next_billing_at),
             payment_status = coalesce(excluded.payment_status, subscriptions.payment_status),
             provider_customer_id = coalesce(excluded.provider_customer_id, subscriptions.provider_customer_id),
             raw = excluded.raw,
             updated_at = now()`,
          [
            profileId,
            row.provider_subscription_id,
            row.provider_order_id,
            row.buyer_email,
            row.plan,
            row.status,
            row.access_until,
            row.started_at,
            row.next_billing_at,
            row.payment_status,
            row.provider_customer_id,
            row.raw ? JSON.stringify(row.raw) : null,
          ],
        );
      }
      await client.query(
        `update pending_subscriptions set claimed_by = $1 where provider_order_id = $2 and claimed_by is null`,
        [profileId, row.provider_order_id],
      );
    }
    await client.query("commit");
    return pending.rows.length;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export function hashPremiumLinkCode(profileId: string, buyerEmail: string, code: string): string {
  return createHash("sha256")
    .update(`${profileId}:${buyerEmail.trim().toLowerCase()}:${code}`)
    .digest("hex");
}

export async function createPremiumLinkChallenge(
  profileId: string,
  buyerEmail: string,
  code: string,
): Promise<boolean> {
  parseProfileId(profileId);
  const email = buyerEmail.trim().toLowerCase();
  const codeHash = hashPremiumLinkCode(profileId, email, code);
  const result = await pool.query(
    `insert into premium_link_challenges (profile_id, buyer_email, code_hash, expires_at)
     select $1, $2, $3, now() + interval '10 minutes'
     where exists (
       select 1 from pending_subscriptions
       where claimed_by is null and lower(buyer_email) = $2
         and status = any($4::text[]) and access_until > now()
     )
     on conflict (profile_id)
     do update set buyer_email = excluded.buyer_email,
                   code_hash = excluded.code_hash,
                   attempts = 0,
                   expires_at = excluded.expires_at,
                   created_at = now()
     where premium_link_challenges.created_at < now() - interval '60 seconds'
     returning profile_id`,
    [profileId, email, codeHash, [...ACCESS_GRANTING_STATUSES]],
  );
  return result.rows.length > 0;
}

export async function verifyPremiumLinkChallenge(
  profileId: string,
  buyerEmail: string,
  code: string,
): Promise<number> {
  parseProfileId(profileId);
  const email = buyerEmail.trim().toLowerCase();
  const expected = Buffer.from(hashPremiumLinkCode(profileId, email, code), "hex");
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await client.query<{ code_hash: string; attempts: number }>(
      `select code_hash, attempts from premium_link_challenges
       where profile_id = $1 and lower(buyer_email) = $2 and expires_at > now()
       for update`,
      [profileId, email],
    );
    const challenge = result.rows[0];
    if (!challenge || challenge.attempts >= 5) {
      await client.query("rollback");
      return 0;
    }

    const actual = Buffer.from(challenge.code_hash, "hex");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      await client.query(
        `update premium_link_challenges set attempts = attempts + 1 where profile_id = $1`,
        [profileId],
      );
      await client.query("commit");
      return 0;
    }

    await client.query(`delete from premium_link_challenges where profile_id = $1`, [profileId]);
    await client.query("commit");
    return await claimPendingSubscriptions(profileId, email);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
