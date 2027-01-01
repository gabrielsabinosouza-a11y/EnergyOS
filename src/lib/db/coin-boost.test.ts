import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import pool from "../db";
import { AppError } from "../errors";
import {
  activateCoinBoost,
  coinMultiplierFor,
  purchaseCoinBoost,
} from "./coin-boost";
import {
  COIN_BOOST_COST,
  COIN_BOOST_MAX_HELD,
  COIN_BOOST_MULTIPLIER,
  isCoinBoostActive,
  resolveCoinMultiplier,
} from "@/lib/coin-boost";

const PROFILE_ID = "0e719da0-f486-469c-b27f-9b3b5612fb50";
const FIRST_KEY = "12c0c318-66e7-4f70-9364-756d0c461713";
const SECOND_KEY = "bfcf21b8-3ec4-4d05-a528-9707b1fab431";

/** When true, the stubbed entitlements query reports an active Premium subscription. */
let premiumUser = false;

interface PurchaseState {
  coins: number;
  potionQuantity: number;
  purchases: Map<string, { requested_quantity: number; balance: number; potion_quantity: number }>;
  transactionOpen: boolean;
}

let originalConnect: PropertyDescriptor | undefined;
let originalQuery: PropertyDescriptor | undefined;
const ENV_KEYS = ["SEASON_OVERRIDE", "NEXT_PUBLIC_FORCE_SEASON"] as const;
let originalEnv: Record<string, string | undefined> = {};

function setEnvSeason(seasonId: string | null) {
  for (const key of ENV_KEYS) {
    if (seasonId === null) delete process.env[key];
    else process.env[key] = seasonId;
  }
}

function snapshotEnv() {
  originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
}

afterEach(() => {
  if (originalConnect) {
    Object.defineProperty(pool, "connect", originalConnect);
  } else {
    Reflect.deleteProperty(pool, "connect");
  }
  originalConnect = undefined;
  if (originalQuery) {
    Object.defineProperty(pool, "query", originalQuery);
  } else {
    Reflect.deleteProperty(pool, "query");
  }
  originalQuery = undefined;
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
  originalEnv = {};
  premiumUser = false;
  mock.timers.reset();
});

function usePurchaseState(state: PurchaseState) {
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const statement = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (statement === "begin") {
        state.transactionOpen = true;
        return { rows: [] };
      }
      if (statement === "commit" || statement === "rollback") {
        state.transactionOpen = false;
        return { rows: [] };
      }
      if (statement.startsWith("select coins from user_settings")) {
        return { rows: [{ coins: state.coins }] };
      }
      if (statement.startsWith("select requested_quantity, balance, potion_quantity")) {
        const purchase = state.purchases.get(String(params[1]));
        return { rows: purchase ? [purchase] : [] };
      }
      if (statement.startsWith("select quantity from user_potions")) {
        return { rows: state.potionQuantity > 0 ? [{ quantity: state.potionQuantity }] : [] };
      }
      if (statement.startsWith("update user_settings set coins = coins -")) {
        state.coins -= Number(params[0]);
        return { rows: [{ coins: state.coins }] };
      }
      if (statement.startsWith("insert into user_potions")) {
        state.potionQuantity = Number(params[2]);
        return { rows: [{ quantity: state.potionQuantity }] };
      }
      if (statement.startsWith("insert into coin_boost_purchase_requests")) {
        state.purchases.set(String(params[1]), {
          requested_quantity: Number(params[2]),
          balance: Number(params[3]),
          potion_quantity: Number(params[4]),
        });
        return { rows: [] };
      }
      if (statement.startsWith("select expires_at from active_coin_boost")) {
        return { rows: [] };
      }
      if (statement.startsWith("update user_potions set quantity = quantity - 1")) {
        state.potionQuantity = Math.max(0, state.potionQuantity - 1);
        return { rows: [] };
      }
      if (statement.startsWith("insert into active_coin_boost")) {
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL in coin-boost test: ${statement}`);
    },
    release() {},
  };

  originalConnect = Object.getOwnPropertyDescriptor(pool, "connect");
  Object.defineProperty(pool, "connect", {
    configurable: true,
    value: async () => client as unknown as PoolClient,
  });

  // Entitlements + premium badge resolve through pool.query (outside the
  // mocked transaction client).
  originalQuery = Object.getOwnPropertyDescriptor(pool, "query");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const originalQueryFn = (originalQuery?.value as any)?.bind(pool);
  Object.defineProperty(pool, "query", {
    configurable: true,
    value: (sql: string, params: unknown[] = []) => {
      const statement = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (statement.includes("from subscriptions")) {
        const row = premiumUser
          ? {
              profile_id: PROFILE_ID,
              provider: "dev",
              provider_subscription_id: "sub-test",
              provider_order_id: null,
              buyer_email: null,
              plan: "monthly",
              status: "active",
              access_until: new Date(Date.now() + 86_400_000),
              started_at: null,
              next_billing_at: null,
              payment_status: null,
            }
          : null;
        return Promise.resolve({ rows: row ? [row] : [] });
      }
      if (statement.includes("show_premium_badge")) {
        return Promise.resolve({ rows: [{ show_premium_badge: true }] });
      }
      return originalQueryFn(sql, params);
    },
  });
}

function state(coins: number, potionQuantity = 0): PurchaseState {
  return { coins, potionQuantity, purchases: new Map(), transactionOpen: false };
}

function withActiveEvent() {
  if (Object.keys(originalEnv).length === 0) snapshotEnv();
  setEnvSeason("christmas");
}

describe("resolveCoinMultiplier / isCoinBoostActive", () => {
  it("never stacks past 2x", () => {
    assert.equal(resolveCoinMultiplier(false, false), 1);
    assert.equal(resolveCoinMultiplier(true, false), 2);
    assert.equal(resolveCoinMultiplier(false, true), 2);
    assert.equal(resolveCoinMultiplier(true, true), 2);
  });

  it("potion boost is active only before expiresAt", () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    assert.equal(isCoinBoostActive({ expiresAt: future }), true);
    assert.equal(isCoinBoostActive({ expiresAt: past }), false);
    assert.equal(isCoinBoostActive(null), false);
    assert.equal(isCoinBoostActive(undefined), false);
  });
});

describe("coinMultiplierFor", () => {
  function fakeDb(isPremium: boolean, hasBoost: boolean) {
    return {
      query: async () => ({ rows: [{ is_premium: isPremium, has_boost: hasBoost }] }),
    };
  }

  it("returns 1 for free users without a boost", async () => {
    assert.equal(await coinMultiplierFor(PROFILE_ID, fakeDb(false, false) as never), 1);
  });

  it("returns 2 for Premium (permanent) and for an active potion", async () => {
    assert.equal(await coinMultiplierFor(PROFILE_ID, fakeDb(true, false) as never), 2);
    assert.equal(await coinMultiplierFor(PROFILE_ID, fakeDb(false, true) as never), 2);
  });

  it("caps at 2 when Premium and potion are both active (no stacking)", async () => {
    assert.equal(await coinMultiplierFor(PROFILE_ID, fakeDb(true, true) as never), 2);
  });
});

describe("purchaseCoinBoost", () => {
  it("compra uma poção por 250 moedas durante um evento ativo", async () => {
    withActiveEvent();
    const db = state(1000);
    usePurchaseState(db);

    const result = await purchaseCoinBoost(PROFILE_ID, 1, FIRST_KEY);

    assert.deepEqual(result, { balance: 750, quantity: 1 });
    assert.equal(db.coins, 750);
    assert.equal(db.potionQuantity, 1);
    assert.equal(COIN_BOOST_COST, 250);
  });

  it("rejeita Premium — o dobro de moedas já é permanente", async () => {
    withActiveEvent();
    premiumUser = true;
    const db = state(1000);
    usePurchaseState(db);

    await assert.rejects(
      purchaseCoinBoost(PROFILE_ID, 1, FIRST_KEY),
      (error: unknown) => error instanceof AppError && error.status === 403,
    );
    assert.equal(db.coins, 1000);
    assert.equal(db.potionQuantity, 0);
  });

  it("rejeita usuário free fora de evento (data no gap entre temporadas)", async () => {
    // 15/jun/2027 não pertence a nenhuma temporada.
    mock.timers.enable({ apis: ["Date"], now: new Date("2027-06-15T15:00:00Z") });
    if (Object.keys(originalEnv).length === 0) snapshotEnv();
    setEnvSeason(null);
    const db = state(1000);
    usePurchaseState(db);

    await assert.rejects(
      purchaseCoinBoost(PROFILE_ID, 1, FIRST_KEY),
      (error: unknown) => error instanceof AppError
        && error.status === 403
        && /eventos sazonais/.test(error.message),
    );
    assert.equal(db.coins, 1000);
    assert.equal(db.potionQuantity, 0);
  });

  it("rejeita quando o inventário atinge o limite sem alterar saldo", async () => {
    withActiveEvent();
    const db = state(1000, COIN_BOOST_MAX_HELD);
    usePurchaseState(db);

    await assert.rejects(
      purchaseCoinBoost(PROFILE_ID, 1, FIRST_KEY),
      (error: unknown) => error instanceof AppError && error.status === 409,
    );
    assert.equal(db.coins, 1000);
  });

  it("não cobra nem concede novamente no replay da mesma chave", async () => {
    withActiveEvent();
    const db = state(500);
    usePurchaseState(db);

    const first = await purchaseCoinBoost(PROFILE_ID, 1, FIRST_KEY);
    const replay = await purchaseCoinBoost(PROFILE_ID, 1, FIRST_KEY);

    assert.deepEqual(first, { balance: 250, quantity: 1 });
    assert.deepEqual(replay, first);
    assert.equal(db.coins, 250);
    assert.equal(db.potionQuantity, 1);
  });

  it("rejeita saldo insuficiente sem débito nem poção", async () => {
    withActiveEvent();
    const db = state(COIN_BOOST_COST - 1);
    usePurchaseState(db);

    await assert.rejects(
      purchaseCoinBoost(PROFILE_ID, 1, FIRST_KEY),
      (error: unknown) => error instanceof AppError
        && error.status === 400
        && error.message === "Moedas insuficientes.",
    );
    assert.equal(db.potionQuantity, 0);
    assert.equal(db.transactionOpen, false);
  });
});

describe("activateCoinBoost", () => {
  it("consome 1 poção e ativa boost de 1 hora", async () => {
    const db = state(0, 1);
    usePurchaseState(db);

    const result = await activateCoinBoost(PROFILE_ID);

    assert.equal(result.quantity, 0);
    assert.equal(result.boost.multiplier, COIN_BOOST_MULTIPLIER);
    const durationMs = new Date(result.boost.expiresAt).getTime() - Date.now();
    assert.ok(durationMs > 59 * 60 * 1000 && durationMs <= 60 * 60 * 1000);
    assert.equal(db.potionQuantity, 0);
  });

  it("rejeita ativação sem poções", async () => {
    const db = state(0, 0);
    usePurchaseState(db);

    await assert.rejects(
      activateCoinBoost(PROFILE_ID),
      (error: unknown) => error instanceof AppError && error.status === 409,
    );
  });
});
