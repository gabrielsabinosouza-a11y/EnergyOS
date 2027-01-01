-- Profile bio (Premium feature).
--
-- Safe and idempotent: adds the column only when missing and never deletes or
-- modifies existing profile data. The CHECK constraint is added defensively
-- (definition already matches src/db-schema.sql); NOT VALID avoids failing on
-- legacy rows while still enforcing the 100-character limit on every new
-- insert/update.

alter table profiles add column if not exists bio text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'profiles'::regclass
      and conname = 'profiles_bio_check'
  ) then
    alter table profiles
      add constraint profiles_bio_check check (bio is null or char_length(bio) <= 100) not valid;
  end if;
end $$;
