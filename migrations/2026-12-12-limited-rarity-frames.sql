-- Store: "Edição Limitada" rarity tier + new permanent profile frames.
-- Idempotent; safe to run more than once.
--
-- Seasonal frames (season_id IS NOT NULL) move from 'legendary' to the new
-- 'limited' rarity — a pure label change: ownership (user_decorations),
-- equipped decorations and prices are untouched, and purchased seasonal
-- items remain visible/equippable forever via KEEP_OWNED_SEASONAL_VISIBLE.

alter table avatar_decorations drop constraint if exists avatar_decorations_rarity_check;
alter table avatar_decorations
  add constraint avatar_decorations_rarity_check
  check (rarity = any (array['common'::text, 'rare'::text, 'epic'::text, 'legendary'::text, 'limited'::text]));

update avatar_decorations
set rarity = 'limited'
where season_id is not null
  and rarity <> 'limited';

-- ── New permanent frames ──────────────────────────────────────────────────

insert into avatar_decorations (id, name, description, image_url, price, rarity, sort_order, season_id) values
  ('frame_luna',     'Lua Serena',  'Anel prateado com luas crescentes e estrelas',        '/decorations/frame_luna.svg',     650,  'common',    9,  null),
  ('frame_prisma',   'Prisma',      'Anel arco-íris de refração com brilhos nos nós',     '/decorations/frame_prisma.svg',   950,  'rare',      10, null),
  ('frame_eclipse',  'Eclipse',     'Corola de eclipse dourada sobre um anel escuro',     '/decorations/frame_eclipse.svg',  2200, 'legendary', 11, null)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  image_url = excluded.image_url,
  price = excluded.price,
  rarity = excluded.rarity,
  sort_order = excluded.sort_order,
  season_id = excluded.season_id;
