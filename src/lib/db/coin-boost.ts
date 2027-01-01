import type { Pool, PoolClient } from "pg";
import pool from "../db";
import {
  COIN_BOOST_ITEM_TYPE,
  COIN_BOOST_COST,
  COIN_BOOST_DURATION_MS,
  COIN_BOOST_MULTIPLIER,
  coinBoostMaxSlots,
  resolveCoinMultiplier,
} from "@/lib/coin-boost";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { parseProfileId } from "./validation";
import { getEntitlements } from "./subscriptions";
import { SEASONS, getActiveSeason, getSeasonOverride, isSeasonPurchasableNow, type SeasonDef } from "@/config/seasons";
import { ACCESS_GRANTING_STATUSES } from "@/config/premium";

export interface UserCoinPotionInventory {
  userId: string;
  itemType: string;
  quantity: number;
}

export interface ActiveCoinBoost {
  userId: string;
  activatedAt: string;
  expiresAt: string;
  multiplier: number;
  isActive: boolean;
}

async function getPotionQuantity(profileId: string, itemType: string): Promise<number> {
  const result = await pool.query<{ quantity: number }>(
    `select quantity from user_potions where profile_id = $1 and item_type = $2`,
    [profileId, itemType],
  );
  return result.rows[0]?.quantity ?? 0;
}

/** Current unused coin potion inventory for the user. */
export async function getUserCoinPotionInventory(profileId: string): Promise<UserCoinPotionInventory | null> {
  parseProfileId(profileId);
  const quantity = await getPotionQuantity(profileId, COIN_BOOST_ITEM_TYPE);
  if (quantity <= 0) return null;
  return { userId: profileId, itemType: COIN_BOOST_ITEM_TYPE, quantity };
}

function seasonEnv() {
  return {
    NODE_ENV: process.env.NODE_ENV,
    SEASON_OVERRIDE: process.env.SEASON_OVERRIDE,
    NEXT_PUBLIC_FORCE_SEASON: process.env.NEXT_PUBLIC_FORCE_SEASON,
  };
}

/** The limited event (season) that currently gates potion sales, if any. */
export function getActiveEventSeason(now: Date = new Date()): SeasonDef | null {
  return getActiveSeason(now, getSeasonOverride(seasonEnv()));
}

/**
 * The season whose sale window covers `now` for this tier, if any.
 * Free users: only while the event is active. Premium users: from 72h before
 * the event starts until it ends (isSeasonPurchasableNow implements both).
 */
export function getCoinBoostSaleSeason(isPremium: boolean, now: Date = new Date()): SeasonDef | null {
  const env = seasonEnv();
  return SEASONS.find((season) => isSeasonPurchasableNow(season.id, now, env, isPremium)) ?? null;
}

/**
 * Purchase gate for the coin potion. Free users may only buy while a limited
 * event is active (server clock); Premium users may buy from 72h before the
 * event starts until it ends. Premium keeps permanent 2x coins — the potion
 * stacks on top for up to 4x — so Premium is no longer blocked.
 * Returns the caller's Premium flag for slot-cap resolution.
 */
export async function assertCoinBoostPurchasable(profileId: string): Promise<boolean> {
  const entitlements = await getEntitlements(profileId);
  if (!getCoinBoostSaleSeason(entitlements.isPremium)) {
    throw new ForbiddenError(
      entitlements.isPremium
        ? "A Poção de Moedas em Dobro só está à venda durante eventos sazonais (a partir de 72h antes para o Premium)."
        : "A Poção de Moedas em Dobro só está à venda durante eventos sazonais.",
    );
  }
  return entitlements.isPremium;
}

export async function purchaseCoinBoost(
  profileId: string,
  quantity: number,
  idempotencyKey: string,
): Promise<{ balance: number; quantity: number }> {
  parseProfileId(profileId);
  const isPremium = await assertCoinBoostPurchasable(profileId);
  const maxSlots = coinBoostMaxSlots(isPremium);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxSlots) {
    throw new BadRequestError("Quantidade de poções inválida.");
  }
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)
  ) {
    throw new BadRequestError("Chave de compra inválida.");
  }

  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("begin");
    transactionStarted = true;

    const settings = await client.query<{ coins: number }>(
      `select coins from user_settings where profile_id = $1 for update`,
      [profileId],
    );
    if (!settings.rows[0]) throw new NotFoundError("Configurações do usuário não encontradas.");

    const previousPurchase = await client.query<{
      requested_quantity: number;
      balance: number;
      potion_quantity: number;
    }>(
      `select requested_quantity, balance, potion_quantity
       from coin_boost_purchase_requests
       where profile_id = $1 and idempotency_key = $2`,
      [profileId, idempotencyKey],
    );
    const previous = previousPurchase.rows[0];
    if (previous) {
      if (previous.requested_quantity !== quantity) {
        throw new BadRequestError("Chave de compra já utilizada para outra quantidade.");
      }
      await client.query("commit");
      transactionStarted = false;
      return { balance: previous.balance, quantity: previous.potion_quantity };
    }

    const inventory = await client.query<{ quantity: number }>(
      `select quantity from user_potions
       where profile_id = $1 and item_type = $2
       for update`,
      [profileId, COIN_BOOST_ITEM_TYPE],
    );
    const currentQuantity = inventory.rows[0]?.quantity ?? 0;

    if (currentQuantity >= maxSlots || currentQuantity + quantity > maxSlots) {
      throw new ConflictError("Você já possui o máximo de poções.");
    }

    const totalPrice = COIN_BOOST_COST * quantity;
    if (settings.rows[0].coins < totalPrice) {
      throw new BadRequestError("Moedas insuficientes.");
    }

    // Guarded deduction: the WHERE clause makes the balance check atomic with
    // the write, so concurrent purchases can never overdraw or double-charge.
    const deduct = await client.query<{ coins: number }>(
      `update user_settings set coins = coins - $1 where profile_id = $2 and coins >= $1 returning coins`,
      [totalPrice, profileId],
    );
    const balance = deduct.rows[0]?.coins;
    if (balance === undefined) throw new BadRequestError("Moedas insuficientes.");

    const targetQuantity = currentQuantity + quantity;
    const upserted = await client.query<{ quantity: number }>(
      `insert into user_potions (profile_id, item_type, quantity, updated_at)
       values ($1, $2, $3, now())
       on conflict (profile_id, item_type)
       do update set quantity = $3, updated_at = now()
       returning quantity`,
      [profileId, COIN_BOOST_ITEM_TYPE, targetQuantity],
    );
    if (!upserted.rows[0]) throw new ConflictError("Não foi possível atualizar o inventário de poções.");

    await client.query(
      `insert into coin_boost_purchase_requests
       (profile_id, idempotency_key, requested_quantity, balance, potion_quantity)
       values ($1, $2, $3, $4, $5)`,
      [profileId, idempotencyKey, quantity, balance, upserted.rows[0].quantity],
    );
    await client.query("commit");
    transactionStarted = false;

    return { balance, quantity: upserted.rows[0].quantity };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch (rollbackError) {
        console.error("[coin-boost] Failed to rollback purchase transaction:", rollbackError);
      }
    }
    const pgError = error as { code?: string; constraint?: string };
    if (pgError?.code === "23514" && pgError?.constraint === "user_potions_quantity_check") {
      throw new ConflictError("Você já possui o máximo de poções.");
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function getActiveCoinBoost(profileId: string): Promise<ActiveCoinBoost | null> {
  parseProfileId(profileId);
  const result = await pool.query<{
    multiplier: number;
    activated_at: Date | string;
    expires_at: Date | string;
  }>(
    `select multiplier, activated_at, expires_at from active_coin_boost
     where profile_id = $1 and expires_at > now()`,
    [profileId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    userId: profileId,
    multiplier: row.multiplier,
    activatedAt: typeof row.activated_at === "string" ? row.activated_at : row.activated_at.toISOString(),
    expiresAt: typeof row.expires_at === "string" ? row.expires_at : row.expires_at.toISOString(),
    isActive: true,
  };
}

/**
 * Activate one coin potion. Decrements inventory by 1 and starts a single
 * COIN_BOOST_DURATION_MS boost. The duration is fixed at activation — a
 * potion bought during an event keeps its full hour even if the event ends.
 * Activating while a boost is already running is rejected.
 */
export async function activateCoinBoost(profileId: string): Promise<{
  boost: ActiveCoinBoost;
  quantity: number;
}> {
  parseProfileId(profileId);

  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("begin");
    transactionStarted = true;

    const potionRes = await client.query<{ quantity: number }>(
      `select quantity from user_potions
       where profile_id = $1 and item_type = $2
       for update`,
      [profileId, COIN_BOOST_ITEM_TYPE],
    );
    const quantity = potionRes.rows[0]?.quantity ?? 0;
    if (quantity <= 0) {
      throw new ConflictError("Você não possui poções de moedas para usar");
    }

    const existing = await client.query<{ expires_at: Date | string }>(
      `select expires_at from active_coin_boost where profile_id = $1 for update`,
      [profileId],
    );
    const existingExpiry = existing.rows[0]?.expires_at
      ? new Date(existing.rows[0].expires_at as string | Date)
      : null;
    if (existingExpiry && existingExpiry.getTime() > Date.now()) {
      throw new ConflictError("Poção já ativa");
    }

    await client.query(
      `update user_potions set quantity = quantity - 1, updated_at = now()
       where profile_id = $1 and item_type = $2 and quantity > 0`,
      [profileId, COIN_BOOST_ITEM_TYPE],
    );

    const newExpires = new Date(Date.now() + COIN_BOOST_DURATION_MS);
    await client.query(
      `insert into active_coin_boost (profile_id, multiplier, activated_at, expires_at)
       values ($1, $2, now(), $3)
       on conflict (profile_id) do update set
         multiplier = excluded.multiplier,
         activated_at = now(),
         expires_at = excluded.expires_at`,
      [profileId, COIN_BOOST_MULTIPLIER, newExpires],
    );

    await client.query("commit");
    transactionStarted = false;

    return {
      boost: {
        userId: profileId,
        multiplier: COIN_BOOST_MULTIPLIER,
        activatedAt: new Date().toISOString(),
        expiresAt: newExpires.toISOString(),
        isActive: true,
      },
      quantity: quantity - 1,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch (rollbackError) {
        console.error("[coin-boost] Failed to rollback activate transaction:", rollbackError);
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Effective coin multiplier for reward paths: Premium permanent 2x multiplies
 * with an active coin potion 2x, capped at MAX_COIN_MULTIPLIER (4x).
 * Accepts a transaction client so it can run inside the caller's reward
 * transaction; defaults to the shared pool.
 */
export async function coinMultiplierFor(
  profileId: string,
  db: Pool | PoolClient = pool,
): Promise<number> {
  parseProfileId(profileId);
  const result = await db.query<{ is_premium: boolean; has_boost: boolean }>(
    `select
       exists(
         select 1 from subscriptions
         where profile_id = $1 and status = any($2::text[]) and access_until > now()
       ) as is_premium,
       exists(
         select 1 from active_coin_boost
         where profile_id = $1 and expires_at > now()
       ) as has_boost`,
    [profileId, [...ACCESS_GRANTING_STATUSES]],
  );
  const row = result.rows[0];
  return resolveCoinMultiplier(row?.is_premium === true, row?.has_boost === true);
}

/** Store-panel payload: inventory, active boost, Premium state and event gate. */
export async function getCoinBoostStoreStatus(profileId: string) {
  parseProfileId(profileId);
  const [inventory, boost, entitlements] = await Promise.all([
    getUserCoinPotionInventory(profileId),
    getActiveCoinBoost(profileId),
    getEntitlements(profileId),
  ]);
  const multiplier = resolveCoinMultiplier(entitlements.isPremium, boost !== null);
  const saleSeason = getCoinBoostSaleSeason(entitlements.isPremium);
  return {
    quantity: inventory?.quantity ?? 0,
    itemType: COIN_BOOST_ITEM_TYPE,
    boost,
    multiplier,
    isPremium: entitlements.isPremium,
    /** Premium's permanent 2x — shown as a badge, potion stacks to 4x. */
    permanentBoost: entitlements.isPremium,
    maxHeld: coinBoostMaxSlots(entitlements.isPremium),
    event: saleSeason
      ? { id: saleSeason.id, name: saleSeason.name, accent: saleSeason.accent }
      : null,
    purchasable: saleSeason !== null,
  };
}

