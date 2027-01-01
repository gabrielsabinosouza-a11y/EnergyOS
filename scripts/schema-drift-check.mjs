#!/usr/bin/env node
/**
 * Schema drift check — fails when the objects declared by src/db-schema.sql
 * and migrations/*.sql do not exist in the target database.
 *
 * This is the guard that would have caught the 2026-12-31 production outage:
 * code selected profiles.bio / user_settings.language / vacation_periods while
 * the corresponding migrations had never been applied (42703 / 42P01 -> 500s).
 *
 * Usage: node scripts/schema-drift-check.mjs
 * Env:   DATABASE_URL (or PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE)
 *
 * Read-only: only SELECTs from information_schema / pg_indexes.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const ROOT = process.cwd();
const MIGRATIONS_DIR = join(ROOT, "migrations");

/* ── Parse expected objects from schema.sql + migrations ────────────────── */

const expectedTables = new Set();
const expectedColumns = new Map(); // table -> Set<column>
const expectedIndexes = new Set(); // "table|index"

function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
}

function addColumn(table, column) {
  if (!expectedColumns.has(table)) expectedColumns.set(table, new Set());
  expectedColumns.get(table).add(column);
}

function parseCreateTable(sql) {
  const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?([a-zA-Z_][\w.]*)\s*\(/gi;
  let m;
  while ((m = re.exec(sql))) {
    const table = m[1].split(".").pop();
    expectedTables.add(table);
    // Column definitions run until the closing ");" at the start of a line.
    const rest = sql.slice(m.index + m[0].length);
    const end = rest.search(/\n\s*\)/);
    const body = end === -1 ? rest : rest.slice(0, end);
    for (const rawLine of body.split("\n")) {
      const line = rawLine.trim().replace(/,$/, "").trim();
      if (!line) continue;
      const first = line.split(/\s+/)[0].replace(/"/g, "");
      if (
        /^(primary|unique|foreign|check|constraint|exclude|like|--)/i.test(first) ||
        ["on", "references"].includes(first.toLowerCase())
      ) {
        continue;
      }
      if (/^[a-zA-Z_][\w]*$/.test(first)) addColumn(table, first);
    }
  }
}

function parseAltersAndIndexes(sql) {
  // alter table X add column [if not exists] col ...
  const colRe = /alter\s+table\s+(?:if\s+exists\s+)?([a-zA-Z_][\w.]*)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?([a-zA-Z_][\w]*)/gi;
  let m;
  while ((m = colRe.exec(sql))) {
    const table = m[1].split(".").pop();
    expectedTables.add(table);
    addColumn(table, m[2]);
  }
  // alter table X drop column [if exists] col — later files may drop columns
  // declared by earlier create-table blocks (e.g. goals.category).
  const dropRe = /alter\s+table\s+(?:if\s+exists\s+)?([a-zA-Z_][\w.]*)\s+drop\s+column\s+(?:if\s+exists\s+)?([a-zA-Z_][\w"]+)/gi;
  while ((m = dropRe.exec(sql))) {
    const table = m[1].split(".").pop();
    expectedColumns.get(table)?.delete(m[2].replace(/"/g, ""));
  }
  // create [unique] index [if not exists] name on table
  const idxRe = /create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?([a-zA-Z_][\w]*)\s+on\s+(?:only\s+)?([a-zA-Z_][\w.]*)/gi;
  while ((m = idxRe.exec(sql))) {
    const table = m[2].split(".").pop();
    expectedTables.add(table);
    expectedIndexes.add(`${table}|${m[1]}`);
  }
}

const schemaSql = stripComments(readFileSync(join(ROOT, "src/db-schema.sql"), "utf8"));
parseCreateTable(schemaSql);
parseAltersAndIndexes(schemaSql);

const migrationFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
for (const file of migrationFiles) {
  const sql = stripComments(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
  parseCreateTable(sql);
  parseAltersAndIndexes(sql);
}

console.log(
  `Parsed ${expectedTables.size} tables, ` +
    `${[...expectedColumns.values()].reduce((n, s) => n + s.size, 0)} columns, ` +
    `${expectedIndexes.size} indexes from db-schema.sql + ${migrationFiles.length} migrations.`
);

/* ── Introspect the target database ─────────────────────────────────────── */

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || undefined,
  host: process.env.PGHOST || undefined,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  user: process.env.PGUSER || undefined,
  password: process.env.PGPASSWORD || undefined,
  database: process.env.PGDATABASE || undefined,
});

const problems = [];

try {
  const { rows: tableRows } = await pool.query(
    `select table_name from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE'`
  );
  const actualTables = new Set(tableRows.map((r) => r.table_name));

  const { rows: columnRows } = await pool.query(
    `select table_name, column_name from information_schema.columns
     where table_schema = 'public'`
  );
  const actualColumns = new Map();
  for (const r of columnRows) {
    if (!actualColumns.has(r.table_name)) actualColumns.set(r.table_name, new Set());
    actualColumns.get(r.table_name).add(r.column_name);
  }

  const { rows: indexRows } = await pool.query(
    `select tablename, indexname from pg_indexes where schemaname = 'public'`
  );
  const actualIndexes = new Set(indexRows.map((r) => `${r.tablename}|${r.indexname}`));

  for (const table of [...expectedTables].sort()) {
    if (!actualTables.has(table)) {
      problems.push(`MISSING TABLE: ${table}`);
      continue;
    }
    for (const column of [...(expectedColumns.get(table) ?? [])].sort()) {
      if (!actualColumns.get(table)?.has(column)) {
        problems.push(`MISSING COLUMN: ${table}.${column}`);
      }
    }
  }
  for (const key of [...expectedIndexes].sort()) {
    if (!actualIndexes.has(key)) {
      problems.push(`MISSING INDEX: ${key.replace("|", ".")}`);
    }
  }
} finally {
  await pool.end();
}

if (problems.length > 0) {
  console.error(`\nSchema drift detected — ${problems.length} problem(s):\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(
    "\nApply the pending files in migrations/ (npm run db:migrate) or add the missing objects to src/db-schema.sql."
  );
  process.exit(1);
}

console.log("\nOK: database schema contains every object declared by db-schema.sql + migrations.");
