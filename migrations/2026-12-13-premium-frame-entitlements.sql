insert into avatar_decorations (id, name, description, image_url, price, rarity, sort_order, season_id, is_active) values
  ('frame_hotel', 'Hotel Synthwave', 'Moldura neon inspirada no Hotel Synthwave', '/decorations/EVENTs/PREMIUM/hote_synthwave.png', 0, 'legendary', 9, null, true),
  ('frame_palm', 'Coqueiro Synthwave', 'Moldura neon com coqueiros tropicais', '/decorations/EVENTs/PREMIUM/palm_tree.png', 0, 'legendary', 10, null, true),
  ('frame_sunset', 'Sol Synthwave', 'Moldura neon com um sol de synthwave', '/decorations/EVENTs/PREMIUM/sun.png', 0, 'legendary', 11, null, true)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  image_url = excluded.image_url,
  price = excluded.price,
  rarity = excluded.rarity,
  sort_order = excluded.sort_order,
  season_id = null,
  is_active = true;
