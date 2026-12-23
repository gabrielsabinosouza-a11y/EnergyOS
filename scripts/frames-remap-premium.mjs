/**
 * Radially remap the premium PNG avatar frames (synthwave/hotel, palms,
 * sunset) onto the Christmas-frame geometry:
 *
 *   - transparent hole radius 436px (diameter ~85.4% of the 1024 canvas),
 *   - ring outer edge at 512px (touching the canvas),
 *   - everything the artwork shows inside the old, larger hole is compressed
 *     into the ring band instead of covering the face or being cropped,
 *   - faint haze / stray pixels are dropped (alpha threshold + cleanup).
 *
 * The source radial range [artInner, artOuter] is mapped linearly onto the
 * target band [436, 512] with bilinear sampling. artInner is detected as the
 * radius where visible content starts; artOuter is the outermost visible
 * pixel radius.
 *
 * Originals are backed up to PREMIUM/_originals/ before overwriting.
 *
 * Usage: node scripts/frames-remap-premium.mjs [--only sun,...] [--dry-run]
 */
import sharp from "sharp";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";

const DIR = "public/decorations/EVENTs/PREMIUM";
const BACKUP_DIR = join(DIR, "_originals");
const FRAMES = ["hote_synthwave.png", "palm_tree.png", "sun.png"];

const CANVAS = 1024;
const C = CANVAS / 2;
const TARGET_INNER = 437; // hole radius -> hole diameter 874px (~85.4%)
const TARGET_OUTER = 512; // outer radius -> diameter 1024px (100%)
const ALPHA_TOL = 12;

function argValue(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : null;
}

/** Detect the radius where visible content starts (annulus coverage scan). */
function detectArtInner(data, W) {
  const STEP = 2, WIDTH = 4;
  let run = 0;
  for (let r = 8; r < C; r += STEP) {
    let vis = 0, tot = 0;
    const r0 = r, r1 = r + WIDTH;
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - C, y - C);
        if (d >= r0 && d < r1) {
          tot++;
          if (data[(y * W + x) * 4 + 3] > ALPHA_TOL) vis++;
        }
      }
    }
    const cov = tot ? vis / tot : 0;
    run = cov > 0.004 ? run + 1 : 0;
    if (run >= 3) return Math.max(8, r - STEP * 2);
  }
  return 220;
}

/** Outermost radius with solid pixels (alpha>160) — ignora o fade da borda. */
function detectArtOuter(data, W) {
  let outer = 0;
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 160) {
        const r = Math.hypot(x - C, y - C);
        if (r > outer) outer = r;
      }
    }
  }
  return outer;
}

/** Bilinear sample of src at fractional (x, y); returns false if fully outside. */
function sample(src, W, x, y, out) {
  if (x < 0 || y < 0 || x > W - 1 || y > W - 1) return false;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(W - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4;
  const i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4;
  for (let c = 0; c < 4; c++) {
    const top = src[i00 + c] * (1 - fx) + src[i10 + c] * fx;
    const bot = src[i01 + c] * (1 - fx) + src[i11 + c] * fx;
    out[c] = top * (1 - fy) + bot * fy;
  }
  return true;
}

async function remapFrame(file) {
  const srcPath = join(DIR, file);
  mkdirSync(BACKUP_DIR, { recursive: true });
  const backupPath = join(BACKUP_DIR, file);
  if (!existsSync(backupPath)) copyFileSync(srcPath, backupPath);

  // Normalize to the 1024 display canvas first (source is 1254x1254).
  const { data: src, info } = await sharp(srcPath)
    .resize(CANVAS, CANVAS, { kernel: "lanczos3" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const W = info.width;

  const artInner = detectArtInner(src, W);
  const artOuter = Math.min(C - 0.5, detectArtOuter(src, W));
  const tgtSpan = TARGET_OUTER - TARGET_INNER;
  // Comece a amostrar um pouco dentro do conteúdo: a borda do artwork é
  // anti-aliased/suave e amostrar exatamente em artInner geraria uma faixa
  // interna transparente, aumentando o "hole" medido além do alvo.
  const SOFT_INSET = 24;
  const sampleInner = Math.min(artInner + SOFT_INSET, artOuter - tgtSpan);
  const span = artOuter - sampleInner;

  const out = new Uint8ClampedArray(CANVAS * CANVAS * 4);
  const px = [0, 0, 0, 0];
  for (let y = 0; y < CANVAS; y++) {
    for (let x = 0; x < CANVAS; x++) {
      const dx = x - C, dy = y - C;
      const r = Math.hypot(dx, dy);
      const j = (y * CANVAS + x) * 4;
      if (r < TARGET_INNER || r > TARGET_OUTER) continue; // hole + outside stay transparent
      // Clamp na borda externa: estica a cor da última linha sólida até a
      // borda do canvas, garantindo outer ≈ 100% sem fade.
      const rSrc = Math.min(sampleInner + ((r - TARGET_INNER) / tgtSpan) * span, artOuter);
      const sx = C + rSrc * (dx / r);
      const sy = C + rSrc * (dy / r);
      if (!sample(src, W, sx, sy, px)) continue;
      // Dehaze: kill faint alpha and zero RGB where fully transparent.
      if (px[3] < 24) continue;
      out[j] = px[0]; out[j + 1] = px[1]; out[j + 2] = px[2]; out[j + 3] = px[3];
    }
  }

  // Gap fill: the compressed interior scene has transparent gaps (sky between
  // palms, etc.). Fill nearly-transparent band pixels with the color of the
  // nearest solid pixel further out along the same ray, so the ring reads as
  // one bold band and the measured hole matches the target exactly.
  for (let y = 0; y < CANVAS; y++) {
    for (let x = 0; x < CANVAS; x++) {
      const j = (y * CANVAS + x) * 4;
      if (out[j + 3] >= 24) continue;
      const dx = x - C, dy = y - C;
      const r = Math.hypot(dx, dy);
      if (r < TARGET_INNER || r > TARGET_OUTER - 1) continue;
      const ux = dx / r, uy = dy / r;
      let filled = false;
      for (let rr = r + 1; rr <= TARGET_OUTER; rr++) {
        const fx = Math.round(C + rr * ux), fy = Math.round(C + rr * uy);
        if (fx < 0 || fx >= CANVAS || fy < 0 || fy >= CANVAS) break;
        const k = (fy * CANVAS + fx) * 4;
        if (out[k + 3] > 200) {
          out[j] = out[k]; out[j + 1] = out[k + 1]; out[j + 2] = out[k + 2]; out[j + 3] = out[k + 3];
          filled = true;
          break;
        }
      }
      // Sem sólido para fora (borda externa ou cantos de arte oval):
      // estica a cor do pixel sólido mais próximo para dentro.
      if (!filled) {
        for (let rr = r - 1; rr >= TARGET_INNER; rr--) {
          const fx = Math.round(C + rr * ux), fy = Math.round(C + rr * uy);
          if (fx < 0 || fx >= CANVAS || fy < 0 || fy >= CANVAS) break;
          const k = (fy * CANVAS + fx) * 4;
          if (out[k + 3] > 200) {
            out[j] = out[k]; out[j + 1] = out[k + 1]; out[j + 2] = out[k + 2]; out[j + 3] = out[k + 3];
            break;
          }
        }
      }
    }
  }

  await sharp(Buffer.from(out.buffer), {
    raw: { width: CANVAS, height: CANVAS, channels: 4 },
  }).png({ compressionLevel: 9 }).toFile(srcPath);

  return { artInner: +artInner.toFixed(1), artOuter: +artOuter.toFixed(1) };
}

async function main() {
  const only = argValue("--only")?.split(",").map((s) => s.trim());
  const dry = process.argv.includes("--dry-run");
  for (const file of FRAMES) {
    if (only && !only.includes(basename(file, ".png")) && !only.includes(file)) continue;
    if (dry) { console.log(`[dry] ${file}`); continue; }
    const r = await remapFrame(file);
    console.log(`${file}: artInner=${r.artInner} artOuter=${r.artOuter} -> band [${TARGET_INNER},${TARGET_OUTER}]`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
