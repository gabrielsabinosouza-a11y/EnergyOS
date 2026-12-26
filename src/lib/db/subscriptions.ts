import pool from "../db";
import type { Pool, PoolClient } from "pg";
import { parseProfileId, ValidationError } from "./validation";
import { ACCESS_GRANTING_STATUSES, type PremiumPlan, type SubscriptionStatus } from "@/config/premium";
import { AppError } from "@/lib/errors";
import {
  canApplyKiwifyStatusTransition,
  resolveKiwifyAccessUntil,
} from "@/lib/kiwify-webhook";
import { PREMIUM_AURA_TYPES } from "@/lib/energy-assets";
import { PREMIUM_FRAME_IDS } from "@/lib/premium-frames";
import {
  CLAIM_MAX_ATTEMPTS,
  claimCodeMatches,
  claimRateLimitMessage,
  evaluateClaimRateLimits,
  hashClaimCode,
  isValidClaimCodeFormat,
} from "@/lib/premium-claim";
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
export async function isPremiumUser(
  profileId: string,
  db: Pool | PoolClient = pool,
): Promise<boolean> {
  parseProfileId(profileId);
  const result = await db.query<{ ok: boolean }>(
    `select exists(
       select 1 from subscriptions
       where profile_id = $2 and ${ACTIVE_SQL}
     ) as ok`,
    [[...ACCESS_GRANTING_STATUSES], profileId],
  );
  return result.rows[0]?.ok === true;
}

export interface PremiumStreak {
  /** Início da sequência Premium atual (ISO), ou null se não Premium. */
  since: string | null;
  /** Dias corridos desde `since` (0 quando não Premium). */
  days: number;
  /** true se a sequência atual inclui um plano anual ativo. */
  hasActiveAnnual: boolean;
}

/**
 * Sequência Premium contínua atual: início = started_at mais antigo entre as
 * assinaturas que concedem acesso agora (fallback created_at para linhas
 * legadas sem started_at). Uma lapse esvazia o conjunto → since null e os
 * dias zeram; uma ressubscrição recomeça do started_at da nova assinatura.
 * `hasActiveAnnual` alimenta o tier instantâneo do plano anual.
 */
export async function getPremiumStreak(profileId: string): Promise<PremiumStreak> {
  parseProfileId(profileId);
  const result = await pool.query<{ since: Date | string | null; has_annual: boolean }>(
    `select min(coalesce(started_at, created_at)) as since,
            bool_or(plan = 'annual') as has_annual
     from subscriptions
     where profile_id = $2 and ${ACTIVE_SQL}`,
    [[...ACCESS_GRANTING_STATUSES], profileId],
  );
  const row = result.rows[0];
  const since = row?.since ? new Date(row.since) : null;
  const days = since ? Math.max(0, Math.floor((Date.now() - since.getTime()) / 86_400_000)) : 0;
  return { since: since ? since.toISOString() : null, days, hasActiveAnnual: row?.has_annual === true };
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
  amountCents?: number | null;
  currency?: string | null;
  frequency?: PremiumPlan | null;
  raw?: unknown;
}

async function clearPremiumSelections(client: PoolClient, profileId: string): Promise<void> {
  await client.query(
    `update profiles
     set equipped_decoration_id = null
     where id = $1
       and equipped_decoration_id = any($2::text[])
       and not exists (
         select 1 from user_decorations
         where profile_id = profiles.id
           and decoration_id = profiles.equipped_decoration_id
       )`,
    [profileId, [...PREMIUM_FRAME_IDS]],
  );
  await client.query(
    `update user_settings
     set last_selected_aura = case
           when last_selected_aura = any($2::text[]) then 'flame'
           else last_selected_aura
         end,
         seasonal_theme = case
           when seasonal_theme = 'prime' then null
           else seasonal_theme
         end
     where profile_id = $1`,
    [profileId, [...PREMIUM_AURA_TYPES]],
  );
}

async function clearPremiumSelectionsIfExpired(client: PoolClient, profileId: string): Promise<void> {
  const active = await client.query<{ has_access: boolean }>(
    `select exists(
       select 1 from subscriptions
       where profile_id = $1 and status = any($2::text[]) and access_until > now()
     ) as has_access`,
    [profileId, [...ACCESS_GRANTING_STATUSES]],
  );
  if (!active.rows[0]?.has_access) await clearPremiumSelections(client, profileId);
}

/**
 * Registra o evento (dedup por provider+order_id+event_type) e faz upsert da
 * assinatura. Eventos atrasados não reabrem assinaturas canceladas/encerradas.
 */
export async function recordSubscriptionEvent(
  event: KiwifySubscriptionEvent,
): Promise<"processed" | "duplicate" | "stale"> {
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

    // Refund/chargeback revoke access immediately — always applied, never
    // blocked by ordering, and terminal for future events.
    if (event.status === "refunded" || event.status === "charged_back") {
      if (event.subscriptionId) {
        await client.query(
          `update subscriptions
           set status = $2, access_until = now(),
               amount_cents = coalesce($3, amount_cents),
               currency = coalesce($4, currency),
               updated_at = now()
           where provider = 'kiwify' and provider_subscription_id = $1`,
          [event.subscriptionId, event.status, event.amountCents ?? null, event.currency ?? null],
        );
      }
      await client.query("commit");
      return "processed";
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

    // Plan changes update plan/frequency without touching access.
    if (event.eventType === "subscription_plan_changed" && event.subscriptionId && event.profileId) {
      await client.query(
        `update subscriptions
         set plan = $2, frequency = coalesce($3, frequency),
             next_billing_at = coalesce($4, next_billing_at),
             amount_cents = coalesce($5, amount_cents),
             currency = coalesce($6, currency),
             raw = $7,
             updated_at = now()
         where provider = 'kiwify' and provider_subscription_id = $1`,
        [
          event.subscriptionId,
          event.plan,
          event.frequency ?? event.plan,
          event.nextBillingAt ?? null,
          event.amountCents ?? null,
          event.currency ?? null,
          event.raw ? JSON.stringify(event.raw) : null,
        ],
      );
    }

    if (event.subscriptionId && event.profileId && event.status) {
      const current = await client.query<{ status: SubscriptionStatus; access_until: Date | string }>(
        `select status, access_until from subscriptions
         where provider = 'kiwify' and provider_subscription_id = $1
         for update`,
        [event.subscriptionId],
      );
      const currentRow = current.rows[0];
      if (!canApplyKiwifyStatusTransition(currentRow?.status ?? null, event.status)) {
        await client.query("commit");
        return "stale";
      }

      const accessUntil = resolveKiwifyAccessUntil(
        event.status,
        currentRow?.access_until ?? null,
        event.accessUntil,
      ) ?? (event.status === "canceled" || event.status === "ended" ? new Date() : null);
      if (event.status === "active" && !accessUntil) {
        throw new ValidationError("Kiwify approval is missing the paid-through date.");
      }
      if (!accessUntil) {
        await client.query("commit");
        return "processed";
      }
      const updated = await client.query(
        `insert into subscriptions
           (profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
            plan, status, access_until, started_at, next_billing_at, payment_status,
            provider_customer_id, amount_cents, currency, frequency, last_payment_at, raw)
         values ($1, 'kiwify', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                 case when $6 in ('active','late') then now() else null end, $15)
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
           amount_cents = coalesce(excluded.amount_cents, subscriptions.amount_cents),
           currency = coalesce(excluded.currency, subscriptions.currency),
           frequency = coalesce(excluded.frequency, subscriptions.frequency),
           last_payment_at = coalesce(excluded.last_payment_at, subscriptions.last_payment_at),
           raw = excluded.raw,
           updated_at = now()
         where subscriptions.status not in ('canceled', 'ended', 'refunded', 'charged_back')
            or excluded.status = 'ended'
            or (subscriptions.status = 'canceled' and excluded.status = 'canceled')`,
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
          event.amountCents ?? null,
          event.currency ?? null,
          event.frequency ?? event.plan,
          event.raw ? JSON.stringify(event.raw) : null,
        ],
      );
      if (updated.rowCount === 0) {
        await client.query("commit");
        return "stale";
      }
      await clearPremiumSelectionsIfExpired(client, event.profileId);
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

/** Valida que um plano é uma frequência suportada. */
export function parsePlan(value: unknown): PremiumPlan {
  if (value === "weekly" || value === "monthly" || value === "bimonthly"
    || value === "quarterly" || value === "semiannual" || value === "annual") return value;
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
  if (!event.status || !event.subscriptionId) return;
  const accessUntil = event.accessUntil
    ?? (event.status === "canceled" || event.status === "ended" ? new Date() : null);
  if (!accessUntil) return;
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
       raw = excluded.raw
     where pending_subscriptions.status not in ('canceled', 'ended')
        or excluded.status = 'ended'
        or (pending_subscriptions.status = 'canceled' and excluded.status = 'canceled')`,
    [
      event.subscriptionId ?? null,
      event.orderId ?? "",
      event.buyerEmail.toLowerCase(),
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
      // Preserve the pending event sequence so terminal status cannot be lost.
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
      if (row.provider_subscription_id) {
        const current = await client.query<{ status: SubscriptionStatus }>(
          `select status from subscriptions
           where provider = 'kiwify' and provider_subscription_id = $1
           for update`,
          [row.provider_subscription_id],
        );
        if (canApplyKiwifyStatusTransition(current.rows[0]?.status ?? null, row.status)) {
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
               updated_at = now()
             where subscriptions.status not in ('canceled', 'ended')
                or excluded.status = 'ended'
                or (subscriptions.status = 'canceled' and excluded.status = 'canceled')`,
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
      }
      await client.query(
        `update pending_subscriptions set claimed_by = $1 where provider_order_id = $2 and claimed_by is null`,
        [profileId, row.provider_order_id],
      );
    }
    if (pending.rows.length > 0) {
      await clearPremiumSelectionsIfExpired(client, profileId);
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
  return hashClaimCode(profileId, buyerEmail, code);
}

/**
 * Registra um pedido de código de vínculo e aplica os rate limits
 * (3/user/hora, 5/e-mail/hora). Lança AppError 429 quando estourado.
 * A linha em premium_link_requests é o contador — nunca guarda o código.
 */
export async function recordPremiumLinkRequest(
  profileId: string,
  buyerEmail: string,
): Promise<void> {
  parseProfileId(profileId);
  const email = buyerEmail.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into premium_link_requests (profile_id, buyer_email) values ($1, $2)`,
      [profileId, email],
    );
    const counts = await client.query<{ user_last_hour: string; email_last_hour: string }>(
      `select
         (select count(*) from premium_link_requests
          where profile_id = $1 and created_at > now() - interval '1 hour') as user_last_hour,
         (select count(*) from premium_link_requests
          where buyer_email = $2 and created_at > now() - interval '1 hour') as email_last_hour`,
      [profileId, email],
    );
    const verdict = evaluateClaimRateLimits({
      userLastHour: Number(counts.rows[0]?.user_last_hour ?? 0),
      emailLastHour: Number(counts.rows[0]?.email_last_hour ?? 0),
    });
    if (!verdict.ok) {
      await client.query("rollback");
      throw new AppError(claimRateLimitMessage(verdict.scope), 429);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/** true quando um código foi criado há menos de 60s (cooldown de reenvio). */
export async function premiumLinkCooldownActive(profileId: string): Promise<boolean> {
  parseProfileId(profileId);
  const result = await pool.query<{ active: boolean }>(
    `select exists(
       select 1 from premium_link_challenges
       where profile_id = $1 and created_at > now() - interval '60 seconds'
     ) as active`,
    [profileId],
  );
  return result.rows[0]?.active === true;
}

/**
 * Cria/sobrescreve o desafio de vínculo (código hasheado, 10 min, 1 por
 * profile). Retorna false quando o cooldown de reenvio de 60s está ativo.
 * O desafio é criado MESMO sem compra pendente — o vínculo é mantido para
 * webhooks futuros (Pix/boleto) ativarem o Premium automaticamente.
 */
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
     values ($1, $2, $3, now() + interval '10 minutes')
     on conflict (profile_id)
     do update set buyer_email = excluded.buyer_email,
                   code_hash = excluded.code_hash,
                   attempts = 0,
                   expires_at = excluded.expires_at,
                   created_at = now()
     where premium_link_challenges.created_at < now() - interval '60 seconds'
     returning profile_id`,
    [profileId, email, codeHash],
  );
  return result.rows.length > 0;
}

export type VerifyLinkResult =
  | { ok: true; claimed: number; hasPurchase: boolean; alreadyLinked: boolean }
  | { ok: false; reason: "invalid" | "expired" | "too_many_attempts" | "linked_elsewhere" };

/**
 * Verifica o código e, em caso de sucesso:
 *  1. marca o e-mail de compra como vinculado (um e-mail → uma conta);
 *  2. reprocessa as compras pendentes daquele e-mail pelo mesmo caminho do
 *     webhook (claimPendingSubscriptions → subscriptions).
 * O código é de uso único: o desafio é apagado após a verificação.
 */
export async function verifyPremiumLinkChallenge(
  profileId: string,
  buyerEmail: string,
  code: string,
): Promise<VerifyLinkResult> {
  parseProfileId(profileId);
  const email = buyerEmail.trim().toLowerCase();
  if (!isValidClaimCodeFormat(code)) return { ok: false, reason: "invalid" };

  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await client.query<{ code_hash: string; attempts: number; expires_at: Date | string }>(
      `select code_hash, attempts, expires_at from premium_link_challenges
       where profile_id = $1 and lower(buyer_email) = $2
       for update`,
      [profileId, email],
    );
    const challenge = result.rows[0];
    if (!challenge) {
      await client.query("rollback");
      return { ok: false, reason: "expired" };
    }
    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      await client.query(`delete from premium_link_challenges where profile_id = $1`, [profileId]);
      await client.query("commit");
      return { ok: false, reason: "expired" };
    }
    if (challenge.attempts >= CLAIM_MAX_ATTEMPTS) {
      await client.query(`delete from premium_link_challenges where profile_id = $1`, [profileId]);
      await client.query("commit");
      return { ok: false, reason: "too_many_attempts" };
    }

    if (!claimCodeMatches(challenge.code_hash, profileId, email, code.trim())) {
      await client.query(
        `update premium_link_challenges set attempts = attempts + 1 where profile_id = $1`,
        [profileId],
      );
      await client.query("commit");
      return { ok: false, reason: "invalid" };
    }

    await client.query(`delete from premium_link_challenges where profile_id = $1`, [profileId]);

    // Um e-mail de compra pertence a UMA conta. Idempotente para o mesmo
    // profile; conflita quando já vinculado a outro.
    const linkInsert = await client.query<{ profile_id: string }>(
      `insert into purchase_email_links (profile_id, buyer_email)
       values ($1, $2)
       on conflict (buyer_email) do nothing
       returning profile_id`,
      [profileId, email],
    );
    let alreadyLinked = false;
    if (linkInsert.rows.length === 0) {
      const owner = await client.query<{ profile_id: string }>(
        `select profile_id from purchase_email_links where buyer_email = $1`,
        [email],
      );
      if (owner.rows[0]?.profile_id !== profileId) {
        await client.query("rollback");
        return { ok: false, reason: "linked_elsewhere" };
      }
      alreadyLinked = true;
    }
    await client.query("commit");

    // Reprocessa compras pendentes do e-mail — fora da transação do desafio,
    // pois claimPendingSubscriptions abre a sua própria. Consulta a
    // existência ANTES de reivindicar (depois claimed_by já está preenchido).
    const hasPurchase = await hasPendingPurchaseForEmail(email);
    const claimed = await claimPendingSubscriptions(profileId, email);
    return { ok: true, claimed, hasPurchase, alreadyLinked };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/** Existe compra pendente (ainda não reivindicada) para o e-mail? */
export async function hasPendingPurchaseForEmail(email: string): Promise<boolean> {
  const result = await pool.query<{ ok: boolean }>(
    `select exists(
       select 1 from pending_subscriptions
       where claimed_by is null and lower(buyer_email) = $1
     ) as ok`,
    [email.trim().toLowerCase()],
  );
  return result.rows[0]?.ok === true;
}

/** profile_id dono de um e-mail de compra já verificado, ou null. */
export async function getPurchaseEmailLinkOwner(email: string): Promise<string | null> {
  const result = await pool.query<{ profile_id: string }>(
    `select profile_id from purchase_email_links where buyer_email = $1 limit 1`,
    [email.trim().toLowerCase()],
  );
  return result.rows[0]?.profile_id ?? null;
}
