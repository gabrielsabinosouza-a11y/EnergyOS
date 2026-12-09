// Premium Smart Reminders migration (idempotent).
// Run: npm run db:migrate-premium-reminders
// Mirrors migrations/2026-12-12-premium-smart-reminders.sql.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));

async function resolveDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  for (const envFile of [".env.local", ".env"]) {
    try {
      const contents = await readFile(join(here, "..", envFile), "utf8");
      const match = contents.match(/^DATABASE_URL=(.*)$/m);
      if (match?.[1]) return match[1].trim();
    } catch {
      // arquivo opcional
    }
  }
  return undefined;
}

const connectionString = await resolveDatabaseUrl();

if (!connectionString) {
  console.error("DATABASE_URL não definida. Use: DATABASE_URL=... npm run db:migrate-premium-reminders");
  process.exit(1);
}

const isNeon = /neon\.tech/.test(connectionString);
const sslStrict = process.env.NODE_ENV === "production" || process.env.DATABASE_SSL_STRICT === "true";

const client = new pg.Client({
  connectionString,
  ssl: isNeon ? (sslStrict ? { rejectUnauthorized: true } : { rejectUnauthorized: false }) : undefined,
});

await client.connect();

const statements = [
  `alter table user_settings add column if not exists premium_reminders_enabled boolean not null default false`,
  `alter table user_settings add column if not exists reminder_quiet_start time not null default '22:30'`,
  `alter table user_settings add column if not exists reminder_quiet_end time not null default '05:00'`,
  `alter table user_settings add column if not exists reminder_daily_cap int not null default 8`,
  `alter table user_settings add column if not exists vacation_mode boolean not null default false`,
  `do $$ begin
     if not exists (select 1 from pg_constraint c where c.conrelid = 'user_settings'::regclass and c.conname = 'user_settings_reminder_daily_cap_range') then
       alter table user_settings add constraint user_settings_reminder_daily_cap_range check (reminder_daily_cap between 4 and 12);
     end if;
   end $$`,
  `create table if not exists premium_reminder_slots (
     id bigserial primary key,
     profile_id text not null references profiles(id) on delete cascade,
     reminder_type text not null,
     slot_index int not null check (slot_index in (1, 2)),
     enabled boolean not null default true,
     slot_time time not null,
     ignored_streak int not null default 0,
     acted_within_10m_count int not null default 0,
     suggested_time time,
     suggested_at timestamptz,
     updated_at timestamptz not null default now(),
     unique (profile_id, reminder_type, slot_index)
   )`,
  `create index if not exists premium_reminder_slots_profile_idx on premium_reminder_slots(profile_id)`,
  `create table if not exists push_subscriptions (
     id bigserial primary key,
     profile_id text not null references profiles(id) on delete cascade,
     endpoint text not null unique,
     p256dh text not null,
     auth text not null,
     user_agent text,
     created_at timestamptz not null default now(),
     last_used_at timestamptz,
     failure_count int not null default 0,
     disabled_at timestamptz
   )`,
  `create index if not exists push_subscriptions_profile_idx on push_subscriptions(profile_id) where disabled_at is null`,
  `create table if not exists premium_reminder_events (
     id bigserial primary key,
     profile_id text not null references profiles(id) on delete cascade,
     reminder_type text not null,
     slot_index int not null,
     event_date date not null,
     slot_time time not null,
     delivery_key text not null unique,
     channel text not null check (channel in ('push', 'local', 'in_app')),
     title text not null,
     body text not null,
     url text,
     scheduled_for timestamptz not null,
     sent_at timestamptz not null default now(),
     opened_at timestamptz,
     clicked_at timestamptz,
     dismissed_at timestamptz,
     acted_at timestamptz
   )`,
  `create index if not exists premium_reminder_events_profile_date_idx on premium_reminder_events(profile_id, event_date desc)`,
  `create index if not exists premium_reminder_events_slot_idx on premium_reminder_events(profile_id, reminder_type, slot_index, sent_at desc)`,
];

try {
  for (const sql of statements) {
    await client.query(sql);
  }
  console.log("Premium Smart Reminders schema ensured: settings columns, premium_reminder_slots, push_subscriptions, premium_reminder_events");
} finally {
  await client.end();
}
