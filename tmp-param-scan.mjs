// Static scan (read-only): find query() calls whose SQL references $N
// parameters beyond the number of values in the params array — same bug
// class as the daily-focus "$4 with 3 params" 500.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve("src");

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test)\./.test(e.name)) yield p;
  }
}

function lineOf(src, idx) {
  return src.slice(0, idx).split("\n").length;
}
function firstLine(sql) {
  return sql.trim().split("\n").slice(0, 2).join(" ").slice(0, 110);
}

function scanFile(file) {
  const src = fs.readFileSync(file, "utf8");
  const issues = [];
  const re = /`([^`]*)`/gs;
  let m;
  while ((m = re.exec(src)) !== null) {
    const sql = m[1];
    if (!/\$1\b/.test(sql)) continue;
    if (!/\b(select|insert|update|delete)\b/i.test(sql)) continue;
    let maxN = 0;
    for (const pm of sql.matchAll(/\$(\d+)/g)) maxN = Math.max(maxN, Number(pm[1]));
    const after = src.slice(m.index + m[0].length, m.index + m[0].length + 3000);
    const bracketIdx = after.indexOf("[");
    if (bracketIdx === -1) {
      if (maxN > 1) issues.push({ line: lineOf(src, m.index), maxN, params: "NONE", sql: firstLine(sql) });
      continue;
    }
    let depth = 0, end = bracketIdx;
    for (let i = bracketIdx; i < after.length; i++) {
      if (after[i] === "[") depth++;
      else if (after[i] === "]") { depth--; if (depth === 0) { end = i; break; } }
    }
    const arrText = after.slice(bracketIdx, end + 1);
    let commas = 0, d = 0, inStr = null;
    for (let i = 0; i < arrText.length; i++) {
      const c = arrText[i];
      if (inStr) { if (c === inStr && arrText[i-1] !== "\\") inStr = null; continue; }
      if (c === "'" || c === '"' || c === "`") { inStr = c; continue; }
      if (c === "[" || c === "(" || c === "{") d++;
      else if (c === "]" || c === ")" || c === "}") d--;
      else if (c === "," && d === 1) commas++;
    }
    const count = arrText.trim() === "[]" ? 0 : commas + 1;
    if (maxN > count) {
      issues.push({ line: lineOf(src, m.index), maxN, params: count, sql: firstLine(sql) });
    }
  }
  return issues;
}

const all = [];
for (const f of walk(ROOT)) {
  for (const i of scanFile(f)) all.push({ file: f.replace(ROOT + "/", ""), ...i });
}
for (const i of all) console.log(`${i.file}:${i.line} max$${i.maxN} params=${i.params}  ${i.sql}`);
console.log(`total issues: ${all.length}`);
