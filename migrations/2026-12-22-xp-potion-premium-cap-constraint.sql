-- Migration: align the XP potion DB cap with the Premium extra slot.
--
-- The 2026-11-07 constraint hard-coded `quantity <= 2`, which is the free-plan
-- cap. Premium users are entitled to 3 slots (XP_BOOST_SLOTS_PREMIUM), so
-- buying their 3rd potion violated `user_potions_quantity_check` and surfaced
-- as a generic 500 ("Erro interno.") in the store.
--
-- Recreate the constraint with the maximum plan cap (Premium). The stricter
-- per-plan cap (free = 2, premium = 3) remains enforced in purchaseXpBoost
-- from the user's entitlements.

alter table user_potions drop constraint if exists user_potions_quantity_check;

alter table user_potions
  add constraint user_potions_quantity_check
  check (quantity >= 0 and quantity <= 3) not valid;

alter table user_potions validate constraint user_potions_quantity_check;
