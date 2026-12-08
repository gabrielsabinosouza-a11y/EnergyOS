#!/usr/bin/env node
/**
 * Backfill de max_rank_tier / seen_rank_tier para todos os usuários existentes.
 *
 * Para cada perfil, calcula o tier atual com a mesma lógica de
 * src/lib/ranks.ts (getRank) usando dados reais do banco:
 *   - nível de XP: user_xp.level
 *   - conquistas desbloqueadas: count de user_achievement_progress com unlocked_tier > 0
 *   - total de conquistas: count de achievements
 *
 * Define AMBAS as colunas (max_rank_tier e seen_rank_tier) nesse tier, então
 * nenhum usuário recebe celebração surpresa no deploy. Idempotente: seguro
 * executar quantas vezes quiser.
 *
 * Uso: DATABASE_URL=... node scripts/backfill-rank-tiers.mjs
 */

import { Pool } from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("ERROR: DATABASE_URL não definido.");
  process.exit(1);
}

const pool = new Pool({ connectionString: DATABASE_URL });

// Cópias locais das funções puras de src/lib/ranks.ts (não importamos TS aqui
// para manter o script .mjs puro e rodável diretamente pelo Node).
const RANK_ACHIEVEMENT_THRESHOLDS_PCT = { 1: 0, 2: 15, 3: 40, 4: 75 };

function rankForLevel(level) {
  const n = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  if (n >= 4) return 4;
  if (n >= 3) return 3;
  if (n >= 2) return 2;
  return 1;
}

function rankForAchievements(unlocked, total) {
  const u = Math.max(0, Math.floor(Number.isFinite(unlocked) ? unlocked : 0));
  const t = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0));
  const pct = t === 0 ? 0 : Math.ceil((u / t) * 100);
  if (pct >= 75) return 4;
  if (pct >= 40) return 3;
  if (pct >= 15) return 2;
  return 1;
}

function getRank({ level, unlockedAchievements, totalAchievements }) {
  const xpTier = rankForLevel(level);
  const achievementTier = rankForAchievements(unlockedAchievements, totalAchievements);
  return Math.min(xpTier, achievementTier);
}

async function main() {
  const client = await pool.connect();
  try {
    // Garante que as colunas existam (defensiva: roda mesmo sem a migration).
    await client.query(`
      alter table profiles add column if not exists max_rank_tier integer not null default 1;
      alter table profiles add column if not exists seen_rank_tier integer not null default 1;
    `);

    // Total de conquistas disponíveis.
    const { rows: totalRows } = await client.query(
      "select count(*)::int as total from achievements",
    );
    const totalAchievements = totalRows[0]?.total ?? 0;
    console.log(`Total de conquistas disponíveis: ${totalAchievements}`);

    // Busca todos os perfis com nível de XP e conquistas desbloqueadas.
    const { rows: profiles } = await client.query(`
      select p.id as profile_id,
             coalesce(xp.level, 1) as level,
             coalesce(ach.unlocked, 0) as unlocked_achievements
      from profiles p
      left join user_xp xp on xp.profile_id = p.id
      left join (
        select profile_id, count(*)::int as unlocked
        from user_achievement_progress
        where unlocked_tier > 0
        group by profile_id
      ) ach on ach.profile_id = p.id
    `);

    let updated = 0;
    for (const row of profiles) {
      const tier = getRank({
        level: row.level,
        unlockedAchievements: row.unlocked_achievements,
        totalAchievements,
      });
      await client.query(
        `update profiles
          set max_rank_tier = $2, seen_rank_tier = $2
          where id = $1`,
        [row.profile_id, tier],
      );
      updated++;
    }

    console.log(`Backfill concluído: ${updated} perfis atualizados.`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Erro no backfill:", err);
  process.exit(1);
});
