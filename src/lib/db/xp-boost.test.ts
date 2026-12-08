import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import pool from "../db";
import { AppError } from "../errors";
import { purchaseXpBoost } from "./xp-boost";
import { XP_BOOST_SLOTS_FREE, XP_BOOST_SLOTS_PREMIUM } from "@/config/premium";

const PROFILE_ID = "0e719da0-f486-469c-b27f-9b3b5612fb50";
const FIRST_KEY = "12c0c318-66e7-4f70-9364-756d0c461713";
const SECOND_KEY = "bfcf21b8-3ec4-4d05-a528-9707b1fab431";
const THIRD_KEY = "f64f9772-7df8-4a10-8624-c82ee238f9bd";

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
  premiumUser = false;
});

function usePurchaseState(state: PurchaseState) {
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const statement = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (statement === "begin") {
        state.transactionOpen = true;
        return { rows: [] };
      }
      if (statement === "commit") {
        state.transactionOpen = false;
        return { rows: [] };
      }
      if (statement === "rollback") {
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
      if (statement.startsWith("insert into xp_boost_purchase_requests")) {
        state.purchases.set(String(params[1]), {
          requested_quantity: Number(params[2]),
          balance: Number(params[3]),
          potion_quantity: Number(params[4]),
        });
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL in purchase test: ${statement}`);
    },
    release() {},
  };

  originalConnect = Object.getOwnPropertyDescriptor(pool, "connect");
  Object.defineProperty(pool, "connect", {
    configurable: true,
    value: async () => client as unknown as PoolClient,
  });

  // purchaseXpBoost resolves the plan's potion cap via getEntitlements, which
  // reads through pool.query (outside the mocked transaction client).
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

describe("purchaseXpBoost", () => {
  it("compra uma poção por 250 moedas e devolve o saldo e inventário atualizados", async () => {
    const db = state(1000);
    usePurchaseState(db);

    const result = await purchaseXpBoost(PROFILE_ID, 1, FIRST_KEY);

    assert.deepEqual(result, { balance: 750, quantity: 1 });
    assert.equal(db.coins, 750);
    assert.equal(db.potionQuantity, 1);
  });

  it("permite a segunda poção por mais 250 moedas, mas rejeita a terceira sem alterar o saldo", async () => {
    const db = state(1000);
    usePurchaseState(db);

    assert.deepEqual(await purchaseXpBoost(PROFILE_ID, 1, FIRST_KEY), { balance: 750, quantity: 1 });
    assert.deepEqual(await purchaseXpBoost(PROFILE_ID, 1, SECOND_KEY), { balance: 500, quantity: 2 });
    await assert.rejects(
      purchaseXpBoost(PROFILE_ID, 1, THIRD_KEY),
      (error: unknown) => error instanceof AppError
        && error.status === 409
        && error.message === "Você já possui o máximo de poções.",
    );

    assert.equal(db.coins, 500);
    assert.equal(db.potionQuantity, 2);
    assert.equal(db.transactionOpen, false);
  });

  it("rejeita saldo insuficiente sem debitar moedas nem conceder poção", async () => {
    const db = state(249);
    usePurchaseState(db);

    await assert.rejects(
      purchaseXpBoost(PROFILE_ID, 1, FIRST_KEY),
      (error: unknown) => error instanceof AppError
        && error.status === 400
        && error.message === "Moedas insuficientes.",
    );

    assert.equal(db.coins, 249);
    assert.equal(db.potionQuantity, 0);
    assert.equal(db.transactionOpen, false);
  });

  it("rejeita compra que ultrapassaria o limite sem alterar saldo nem inventário", async () => {
    const db = state(1000, 1);
    usePurchaseState(db);

    await assert.rejects(
      purchaseXpBoost(PROFILE_ID, 2, FIRST_KEY),
      (error: unknown) => error instanceof AppError
        && error.status === 409
        && error.message === "Você já possui o máximo de poções.",
    );

    assert.equal(db.coins, 1000);
    assert.equal(db.potionQuantity, 1);
    assert.equal(db.transactionOpen, false);
  });

  it("não cobra nem concede novamente quando a mesma compra é reenviada", async () => {
    const db = state(500);
    usePurchaseState(db);

    const first = await purchaseXpBoost(PROFILE_ID, 1, FIRST_KEY);
    const retry = await purchaseXpBoost(PROFILE_ID, 1, FIRST_KEY);

    assert.deepEqual(retry, first);
    assert.equal(db.coins, 250);
    assert.equal(db.potionQuantity, 1);
  });

  it(`usuário grátis não pode comprar acima de ${XP_BOOST_SLOTS_FREE} poções de uma vez`, async () => {
    const db = state(5000);
    usePurchaseState(db);

    await assert.rejects(
      purchaseXpBoost(PROFILE_ID, XP_BOOST_SLOTS_FREE + 1, FIRST_KEY),
      (error: unknown) => error instanceof AppError && error.status === 400,
    );

    assert.equal(db.coins, 5000);
    assert.equal(db.potionQuantity, 0);
  });

  it(`usuário Premium guarda até ${XP_BOOST_SLOTS_PREMIUM} poções (free + 1)`, async () => {
    const db = state(2000);
    premiumUser = true;
    usePurchaseState(db);

    assert.deepEqual(await purchaseXpBoost(PROFILE_ID, 1, FIRST_KEY), { balance: 1750, quantity: 1 });
    assert.deepEqual(await purchaseXpBoost(PROFILE_ID, 1, SECOND_KEY), { balance: 1500, quantity: 2 });
    assert.deepEqual(await purchaseXpBoost(PROFILE_ID, 1, THIRD_KEY), { balance: 1250, quantity: 3 });

    assert.equal(db.potionQuantity, XP_BOOST_SLOTS_PREMIUM);

    await assert.rejects(
      purchaseXpBoost(PROFILE_ID, 1, "a1b2c3d4-66e7-4f70-9364-756d0c461713"),
      (error: unknown) => error instanceof AppError
        && error.status === 409
        && error.message === "Você já possui o máximo de poções.",
    );
    assert.equal(db.potionQuantity, XP_BOOST_SLOTS_PREMIUM);
  });

  it("downgrade: quem perdeu o Premium mantém as poções extras, mas não compra mais", async () => {
    const db = state(1000, XP_BOOST_SLOTS_PREMIUM);
    usePurchaseState(db);

    await assert.rejects(
      purchaseXpBoost(PROFILE_ID, 1, FIRST_KEY),
      (error: unknown) => error instanceof AppError
        && error.status === 409
        && error.message === "Você já possui o máximo de poções.",
    );

    assert.equal(db.coins, 1000);
    assert.equal(db.potionQuantity, XP_BOOST_SLOTS_PREMIUM);
  });
});
