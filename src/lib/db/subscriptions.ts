import pool from "../db";
import { parseProfileId, ValidationError } from "./validation";
import { ACCESS_GRANTING_STATUSES, type PremiumPlan, type SubscriptionStatus } from "@/config/premium";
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
}

/** Fragmento SQL canônico: a assinatura concede acesso AGORA. */
const ACTIVE_SQL = `status = any($1::text[]) and access_until > now()`;

function mapSubscription(row: SubscriptionRow): SubscriptionInfo {
  return {
    plan: row.plan,
    status: row.status,
    accessUntil: new Date(row.access_until).toISOString(),
    provider: row.provider,
  };
}

/** Assinatura que ainda concede acesso (melhor linha ativa do usuário). */
async function getActiveSubscription(profileId: string): Promise<SubscriptionInfo | null> {
  const result = await pool.query<SubscriptionRow>(
    `select profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
            plan, status, access_until
     from subscriptions
     where profile_id = $2 and ${ACTIVE_SQL}
     order by access_until desc
     limit 1`,
    [[...ACCESS_GRANTING_STATUSES], profileId],
  );
  const row = result.rows[0];
  return row ? mapSubscription(row) : null;
}

/** Status Premium completo para a API /api/premium. */
export async function getPremiumStatus(profileId: string): Promise<PremiumStatus> {
  parseProfileId(profileId);
  const subscription = await getActiveSubscription(profileId);
  const isPremium = subscription !== null;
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
  status: SubscriptionStatus;
  accessUntil: Date;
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

    // Upsert da assinatura quando temos um id de assinatura do provedor.
    if (event.subscriptionId && event.profileId) {
      await client.query(
        `insert into subscriptions
           (profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
            plan, status, access_until, raw)
         values ($1, 'kiwify', $2, $3, $4, $5, $6, $7, $8)
         on conflict (provider, provider_subscription_id)
         do update set
           provider_order_id = excluded.provider_order_id,
           buyer_email = coalesce(excluded.buyer_email, subscriptions.buyer_email),
           plan = excluded.plan,
           status = excluded.status,
           access_until = excluded.access_until,
           raw = excluded.raw,
           updated_at = now()`,
        [
          event.profileId,
          event.subscriptionId,
          event.orderId ?? null,
          event.buyerEmail ?? null,
          event.plan,
          event.status,
          event.accessUntil,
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
     on conflict (provider, provider_subscription_id)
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
  await pool.query(
    `insert into pending_subscriptions
       (provider, provider_subscription_id, provider_order_id, buyer_email,
        plan, status, access_until, raw)
     values ('kiwify', $1, $2, $3, $4, $5, $6, $7)
     on conflict (provider, provider_order_id)
     do update set
       provider_subscription_id = excluded.provider_subscription_id,
       status = excluded.status,
       access_until = excluded.access_until,
       raw = excluded.raw`,
    [
      event.subscriptionId ?? null,
      event.orderId ?? "",
      event.buyerEmail.toLowerCase(),
      event.plan,
      event.status,
      event.accessUntil,
      event.raw ? JSON.stringify(event.raw) : null,
    ],
  );
}

/**
 * Vincula compras pendentes ao profile cuja linha em `profiles` tem o mesmo
 * e-mail. Retorna quantas foram reivindicadas. Chamada no signup/claim.
 */
export async function claimPendingSubscriptions(profileId: string): Promise<number> {
  parseProfileId(profileId);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const profile = await client.query<{ email: string | null }>(
      `select email from profiles where id = $1`,
      [profileId],
    );
    const email = profile.rows[0]?.email?.toLowerCase();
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
              plan, status, access_until, raw)
           values ($1, 'kiwify', $2, $3, $4, $5, $6, $7, $8)
           on conflict (provider, provider_subscription_id)
           do update set
             provider_order_id = excluded.provider_order_id,
             buyer_email = coalesce(excluded.buyer_email, subscriptions.buyer_email),
             plan = excluded.plan,
             status = excluded.status,
             access_until = excluded.access_until,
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
