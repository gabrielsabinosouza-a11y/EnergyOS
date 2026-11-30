-- Persistência de rank (single source of truth em src/lib/ranks.ts).
-- Duas colunas pequenas, NOT NULL, default 1 (Explorador):
--   max_rank_tier: o rank mais alto que o usuário já ALCANÇOU. O rank exibido
--                  nunca cai abaixo desse valor ("nunca desce").
--   seen_rank_tier: o último rank pelo qual o usuário já foi CELEBRADO.
--                   A celebração de rank-up dispara quando o tier calculado
--                   excede esse valor; após exibir, atualiza-se para o novo tier
--                   (evita repetição em refresh ou múltiplas abas).
-- Ambas são backfilladas para o tier atual de cada usuário existente (script
-- scripts/backfill-rank-tiers.mjs), então ninguém recebe celebração surpresa
-- no deploy. Aditivo e provider-neutral (Neon / Supabase).

alter table profiles
  add column if not exists max_rank_tier integer not null default 1;

alter table profiles
  add column if not exists seen_rank_tier integer not null default 1;

create index if not exists profiles_max_rank_tier_idx on profiles(max_rank_tier);
create index if not exists profiles_seen_rank_tier_idx on profiles(seen_rank_tier);

comment on column profiles.max_rank_tier is 'Rank mais alto já alcançado (1-4). Nunca diminui.';
comment on column profiles.seen_rank_tier is 'Último rank já celebrado (1-4). Usado para rank-up one-time.';
