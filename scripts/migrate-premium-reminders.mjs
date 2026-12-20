// Premium Smart Reminders migration (idempotent).
// Run: npm run db:migrate-premium-reminders
// Mirrors migrations/2026-12-19-premium-smart-reminders.sql.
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

try {
  const sql = await readFile(
    join(here, "..", "migrations", "2026-12-19-premium-smart-reminders.sql"),
    "utf8",
  );
  await client.query(sql);
  console.log("Premium Smart Reminders schema ensured: settings columns, premium_reminder_slots, push_subscriptions, premium_reminder_events");
} finally {
  await client.end();
}
