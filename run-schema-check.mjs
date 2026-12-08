import { readFileSync } from "node:fs";
process.env.DATABASE_URL = readFileSync("/home/gabriel/Documentos/EnergyOS/.env", "utf8")
  .match(/^DATABASE_URL=(.*)$/m)[1].trim();
await import("/home/gabriel/Documentos/EnergyOS/scripts/db-schema-check.ts");
