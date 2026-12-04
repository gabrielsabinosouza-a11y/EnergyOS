/**
 * GardenScene — the 3D garden island engine behind "Meu jardim".
 *
 * Pure three.js, no React: the wrapper (garden-island.tsx) lazy-imports this
 * module, feeds it garden entries and relays DOM callbacks. Interaction
 * patterns (orbit view with exponential smoothing, composed moves, pointer /
 * pinch / wheel / keyboard control, render-on-demand) are ported from the
 * "Drain Nazaré" reference page.
 *
 * The island is procedural and deterministic: a seeded heightfield drawn as a
 * block with cut sides, standing on a soft shadow with a small compass ring.
 * Its radius grows with the number of energies shown. Trees are camera-facing
 * instanced billboards (one draw call per distinct stage texture), anchored on
 * the terrain, with instanced contact shadows.
 */

import * as THREE from "three";

// ─────────────────────────────────────────────────────────────────── types ──

/** Minimal tree description the wrapper derives from a GardenEntry. */
export interface GardenTreeSpec {
  /** Stable id (the garden entry id). */
  id: number;
  /** Stable slot index (0 = centre, grows outward). Never changes for a given id. */
  slot: number;
  /** Stage-image URLs, best first; the engine falls through on load errors. */
  candidates: string[];
  /** Aura accent colour, used for the fallback disc if every URL fails. */
  tint: number;
  /** Relative size by growth stage. */
  scale: number;
  /** Dead/given-up: slightly smaller and greyed by the artwork itself. */
  dim: boolean;
}

export interface GardenSceneCallbacks {
  onHover: (id: number | null) => void;
  onSelect: (id: number) => void;
  onHomeChange: (atHome: boolean) => void;
  onContextLost: () => void;
}

export interface GardenSceneOptions {
  canvas: HTMLCanvasElement;
  /** Element the canvas is sized to. */
  container: HTMLElement;
  seed: number;
  reducedMotion: boolean;
  /** Low-effects mode: no sway, no snow, lower pixel ratio, on-demand frames only. */
  lowEffects: boolean;
  christmas: boolean;
  callbacks: GardenSceneCallbacks;
}

export interface GardenSceneApi {
  setTrees(trees: GardenTreeSpec[], radius: number): void;
  /** Empty-garden marker: a single sprout at the centre. */
  setEmptyMarker(on: boolean): void;
  flyTo(id: number): void;
  resetView(): void;
  preset(kind: "aerial" | "close"): void;
  zoom(dir: 1 | -1): void;
  setLabelElement(el: HTMLElement | null): void;
  dispose(): void;
}

// ────────────────────────────────────────────────────────── seeded noise ──

function hash2(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function hash1(n: number, seed: number): number {
  return hash2(n | 0, (n * 7919) | 0, seed);
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x: number, y: number, seed: number): number {
  // 3 octaves, result roughly 0..1
  return (
    valueNoise(x, y, seed) * 0.5 +
    valueNoise(x * 2.13 + 5.2, y * 2.13 + 1.7, seed + 101) * 0.28 +
    valueNoise(x * 4.41 + 9.1, y * 4.41 + 3.3, seed + 211) * 0.22
  );
}

function smoothstep(a: number, b: number, t: number): number {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

// ─────────────────────────────────────────────────────── island shape ──

const GRID = 104;                 // heightfield resolution (GRID+1 points per side)
const AMP = 1.8;                  // island height amplitude, world units
const MIN_RADIUS = 4.2;

/** Rounded-square distance: 0 at the centre, 1 on the block's edge. */
function edgeDist(x: number, z: number, R: number): number {
  const p = 4;
  return Math.pow(
    Math.pow(Math.abs(x) / R, p) + Math.pow(Math.abs(z) / R, p),
    1 / p,
  );
}

/**
 * Island height at a point, world units. Highest near the middle, soft beach
 * rim, gentle seeded hills. The same function builds the mesh and anchors the
 * trees, so nothing ever floats or sinks.
 */
function islandHeight(x: number, z: number, R: number, seed: number): number {
  const d = edgeDist(x, z, R);
  // grass over most of the island; the sandy beach is only a thin rim —
  // trees sit around d ≈ 0.56–0.76, so they must land on grass, not sand
  const profile = 1 - smoothstep(0.8, 1.02, d);
  const hills = fbm(x * 0.09 + 7.3, z * 0.09 + 3.1, seed) * 2 - 1;
  const h = profile * (1 + 0.34 * hills);
  return Math.max(0, h) * AMP;
}

// ─────────────────────────────────────────────────────────────── engine ──

const GOLDEN_ANGLE = 2.399963229728653;
const SLOT_BASE = 0.5;
const SLOT_SPACING = 1.18;

export function createGardenScene(opts: GardenSceneOptions): GardenSceneApi {
  const { canvas, container, seed, callbacks } = opts;
  const reduced = opts.reducedMotion;
  const lowEffects = opts.lowEffects || reduced;
  const animateIdle = !lowEffects;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (error) {
    throw new Error(`WebGL unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 500);
  const DPR_CAP = lowEffects ? 1 : 1.5;

  // ── lights: warm low sun + cool sky, so slopes read without shadow maps
  scene.add(new THREE.HemisphereLight(0xbcd4e8, 0x2c3620, 1.05));
  const sun = new THREE.DirectionalLight(0xffe3b8, 1.6);
  sun.position.set(-14, 18, 9);
  scene.add(sun);
  if (opts.christmas) {
    scene.add(new THREE.AmbientLight(0xffd9c0, 0.22)); // a warm hand on everything, cheap
  }

  // ── view state (ported from the reference: eased toward its targets)
  let radius = MIN_RADIUS;          // island radius, world units (animated)
  let radiusTarget = MIN_RADIUS;
  const home = { az: -0.7, el: 0.62, r: 30, target: new THREE.Vector3(0, 0.45, 0) };
  const view = { az: home.az, el: home.el, r: home.r, azT: home.az, elT: home.el, rT: home.r };
  const target = home.target.clone();
  const targetT = target.clone();
  const R_MIN = 7, R_MAX = 160;
  const fitR = (R: number) => clamp(R * 3.35, 12, R_MAX);

  const move = { on: false, t: 0, dur: 1, then: null as (() => void) | null, a: { az: 0, el: 0, r: 0, target: new THREE.Vector3() }, b: { az: 0, el: 0, r: 0, target: new THREE.Vector3() } };

  function moveTo(az: number, el: number, r: number, to: THREE.Vector3, dur: number, then?: () => void): void {
    move.a.az = view.az; move.a.el = view.el; move.a.r = view.r; move.a.target.copy(target);
    move.b.az = view.az + Math.atan2(Math.sin(az - view.az), Math.cos(az - view.az)); // the short way round
    move.b.el = el; move.b.r = r; move.b.target.copy(to);
    view.azT = move.b.az; view.elT = el; view.rT = r; targetT.copy(to);
    move.t = 0; move.dur = reduced ? 0.001 : dur; move.then = then || null; move.on = true;
    invalidate();
  }

  function holdView(): void {
    if (!move.on) return;
    move.on = false;
    view.azT = view.az; view.elT = view.el; view.rT = view.r; targetT.copy(target);
    const then = move.then; move.then = null;
    if (then) then();
  }

  const atHome = (): boolean =>
    !move.on &&
    Math.abs(Math.atan2(Math.sin(view.azT - home.az), Math.cos(view.azT - home.az))) < 1e-3 &&
    Math.abs(view.elT - home.el) < 1e-3 &&
    Math.abs(view.rT - home.r) < 1e-2 &&
    targetT.distanceTo(home.target) < 1e-2;

  function refreshHome(): void {
    // compare against the OLD home first: growth moves home.r, and testing
    // after the move would wrongly report the untouched view as "not home"
    const wasAtHome = atHome();
    home.r = fitR(radiusTarget);
    if (wasAtHome) view.rT = home.r;
  }

  function goHome(then?: () => void): void {
    moveTo(home.az, home.el, home.r, home.target, 0.9, then);
  }

  // ── terrain: one preallocated grid, positions updated in place on growth
  const terrainGeo = new THREE.BufferGeometry();
  {
    const n = (GRID + 1) * (GRID + 1);
    terrainGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    terrainGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const idx = new Uint32Array(GRID * GRID * 6);
    for (let j = 0, q = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1;
      // winding: +y normals (rows advance toward +z, so a,c,b / b,c,d)
      idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
    terrainGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.renderOrder = 0;
  terrain.frustumCulled = false;
  scene.add(terrain);

  const cGrassA = new THREE.Color(0x3c5a2c), cGrassB = new THREE.Color(0x557a34);
  const cDry = new THREE.Color(0x6d7a3a), cSand = new THREE.Color(0xc2ad7e);
  const tmpColor = new THREE.Color();

  function rebuildTerrain(): void {
    const R = radius;
    const pos = terrainGeo.getAttribute("position") as THREE.BufferAttribute;
    const col = terrainGeo.getAttribute("color") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array, ca = col.array as Float32Array;
    for (let j = 0; j <= GRID; j++) {
      const z = (j / GRID - 0.5) * 2 * R;
      for (let i = 0; i <= GRID; i++) {
        const x = (i / GRID - 0.5) * 2 * R;
        const o = (j * (GRID + 1) + i) * 3;
        const h = islandHeight(x, z, R, seed);
        pa[o] = x; pa[o + 1] = h; pa[o + 2] = z;
        // colour: grass with seeded variation, sand on the soft beach rim
        const n = fbm(x * 0.35 + 11, z * 0.35 + 4, seed + 77);
        tmpColor.copy(cGrassA).lerp(cGrassB, n);
        if (n > 0.72) tmpColor.lerp(cDry, (n - 0.72) / 0.28 * 0.6);
        const beach = 1 - smoothstep(0.06, 0.34, h);
        if (beach > 0) {
          tmpColor.lerp(cSand, beach * (0.55 + 0.45 * n));
        }
        // gentle shading baked into the colour: higher is a touch lighter
        const lift = 0.88 + 0.24 * (h / AMP);
        ca[o] = tmpColor.r * lift; ca[o + 1] = tmpColor.g * lift; ca[o + 2] = tmpColor.b * lift;
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    terrainGeo.computeVertexNormals();
    terrainGeo.computeBoundingSphere();
  }

  // ── cut sides: four soil walls from the terrain's edge down to the base
  const RIM_SEG = GRID;
  const rimGeo = new THREE.BufferGeometry();
  {
    const corners = 4 * (RIM_SEG + 1) * 2;
    rimGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(corners * 3), 3));
    rimGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(corners * 3), 3));
    const idx = new Uint32Array(4 * RIM_SEG * 6);
    for (let e = 0; e < 4; e++) {
      for (let i = 0; i < RIM_SEG; i++) {
        const base = e * (RIM_SEG + 1) * 2 + i * 2;
        const a = base, b = base + 1, c = base + 2, d = base + 3;
        const q = (e * RIM_SEG + i) * 6;
        idx[q] = a; idx[q + 1] = b; idx[q + 2] = c; idx[q + 3] = b; idx[q + 4] = d; idx[q + 5] = c;
      }
    }
    rimGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const rimMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.renderOrder = 0;
  rim.frustumCulled = false;
  scene.add(rim);

  const cTopsoil = new THREE.Color(0x4a3a26), cRockA = new THREE.Color(0x4d4234), cRockB = new THREE.Color(0x38302a);

  function rimBaseY(): number {
    return -(0.85 + radius * 0.045);
  }

  function rebuildRim(): void {
    const R = radius, baseY = rimBaseY();
    const pos = rimGeo.getAttribute("position") as THREE.BufferAttribute;
    const col = rimGeo.getAttribute("color") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array, ca = col.array as Float32Array;
    // the four edges, each walked so its outward face is drawn
    const edges: Array<(t: number) => [number, number]> = [
      (t) => [t, -R],
      (t) => [R, t],
      (t) => [-t, R],
      (t) => [-R, -t],
    ];
    for (let e = 0; e < 4; e++) {
      const f = edges[e];
      for (let i = 0; i <= RIM_SEG; i++) {
        const t = (i / RIM_SEG - 0.5) * 2 * R;
        const [x, z] = f(t);
        const top = islandHeight(x, z, R, seed);
        const o = (e * (RIM_SEG + 1) + i) * 6;
        pa[o] = x; pa[o + 1] = top; pa[o + 2] = z;
        pa[o + 3] = x; pa[o + 4] = baseY; pa[o + 5] = z;
        // topsoil band, then banded rock; slight noise so the beds are not ruled lines
        const band = 0.5 + 0.5 * Math.sin(baseY * 2.1 + hash1(i + e * 97, seed) * 3.1);
        const rock = tmpColor.copy(cRockA).lerp(cRockB, band);
        ca[o] = cTopsoil.r; ca[o + 1] = cTopsoil.g; ca[o + 2] = cTopsoil.b;
        ca[o + 3] = rock.r * 0.8; ca[o + 4] = rock.g * 0.8; ca[o + 5] = rock.b * 0.8;
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    rimGeo.computeVertexNormals();
    rimGeo.computeBoundingSphere();
  }

  // ── soft shadow on the table + compass ring (both CanvasTexture, scaled with the island)
  function radialTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 256): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d")!;
    draw(ctx, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const shadowTex = radialTexture((ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(0,0,0,0.42)");
    g.addColorStop(0.62, "rgba(0,0,0,0.28)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  const tableShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  tableShadow.renderOrder = -1;
  scene.add(tableShadow);

  const compassTex = radialTexture((ctx, s) => {
    const mid = s / 2, R = s * 0.44;
    ctx.strokeStyle = "rgba(210,225,235,0.5)";
    ctx.lineWidth = s * 0.004;
    ctx.beginPath();
    ctx.arc(mid, mid, R, 0, 2 * Math.PI);
    ctx.stroke();
    for (let deg = 0; deg < 360; deg += 5) {
      const long = deg % 30 === 0 ? 1 : deg % 10 === 0 ? 0.62 : 0.34;
      const a = (deg * Math.PI) / 180;
      const r0 = R, r1 = R + s * 0.028 * long;
      ctx.lineWidth = s * (deg % 30 === 0 ? 0.005 : 0.003);
      ctx.beginPath();
      ctx.moveTo(mid + Math.sin(a) * r0, mid - Math.cos(a) * r0);
      ctx.lineTo(mid + Math.sin(a) * r1, mid - Math.cos(a) * r1);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(210,225,235,0.75)";
    ctx.font = `600 ${s * 0.05}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const letters: Record<number, string> = { 0: "N", 90: "L", 180: "S", 270: "O" };
    for (const deg of [0, 90, 180, 270]) {
      const a = (deg * Math.PI) / 180;
      const r = R + s * 0.062;
      ctx.fillText(letters[deg], mid + Math.sin(a) * r, mid - Math.cos(a) * r);
    }
  }, 512);
  const compass = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: compassTex, transparent: true, depthWrite: false }),
  );
  compass.renderOrder = -1;
  scene.add(compass);

  function placeTableDecor(): void {
    const baseY = rimBaseY();
    const s = radius * 1.35;
    tableShadow.scale.set(s, 1, s);
    tableShadow.position.y = baseY - 0.02;
    const cs = radius * 1.5;
    compass.scale.set(cs, 1, cs);
    compass.position.y = baseY - 0.035;
  }

  // ── trees: one InstancedBufferGeometry per stage texture, billboarded in the shader
  const TREE_VERT = /* glsl */ `
    uniform float uTime, uSway;
    attribute vec3 iPos;
    attribute float iScale, iPhase, iTint;
    varying vec2 vUv;
    varying float vTint;
    void main() {
      vUv = uv;
      vTint = iTint;
      vec2 p = position.xy;                       // plane: x -0.5..0.5, y 0..1 (anchored at the base)
      float sway = uSway * 0.05 * p.y * p.y * sin(uTime * 1.5 + iPhase);
      vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
      mv.x += (p.x + sway) * iScale;
      mv.y += p.y * iScale;
      gl_Position = projectionMatrix * mv;
    }`;
  const TREE_FRAG = /* glsl */ `
    uniform sampler2D uMap;
    uniform float uOpacity;
    uniform float uDesat;
    varying vec2 vUv;
    varying float vTint;
    void main() {
      vec4 c = texture2D(uMap, vUv);
      if (c.a < 0.35) discard;
      float g = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      vec3 rgb = mix(c.rgb, vec3(g), uDesat);
      gl_FragColor = vec4(rgb * vTint, c.a * uOpacity);
    }`;

  interface TreeInstance {
    id: number;
    slot: number;
    x: number; y: number; z: number;
    scale: number;
    phase: number;
  }
  interface TreeGroup {
    material: THREE.ShaderMaterial;
    texture: THREE.Texture;
    geometry: THREE.InstancedBufferGeometry;
    mesh: THREE.Mesh;
    trees: TreeInstance[];
    dim: boolean;
  }
  const groups = new Map<string, TreeGroup>();
  const textureCache = new Map<string, THREE.Texture>();
  const allTrees: TreeInstance[] = [];
  const treeById = new Map<number, TreeInstance>();
  let hoveredId: number | null = null;

  function fallbackDiscTexture(tint: number): THREE.Texture {
    return radialTexture((ctx, s) => {
      const c = new THREE.Color(tint);
      const r = Math.round(c.r * 255), g = Math.round(c.g * 255), b = Math.round(c.b * 255);
      const grad = ctx.createRadialGradient(s / 2, s * 0.42, s * 0.05, s / 2, s * 0.42, s * 0.4);
      grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0.85)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(s / 2, s * 0.42, s * 0.38, s * 0.4, 0, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = `rgba(${Math.round(r * 0.6)},${Math.round(g * 0.6)},${Math.round(b * 0.6)},1)`;
      ctx.lineWidth = s * 0.03;
      ctx.beginPath();
      ctx.moveTo(s / 2, s * 0.82);
      ctx.lineTo(s / 2, s * 0.45);
      ctx.stroke();
    });
  }

  function loadTexture(urls: string[], tint: number): THREE.Texture {
    const cacheKey = urls[0] ?? `disc:${tint}`;
    const cached = textureCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const tex = new THREE.Texture();
    textureCache.set(cacheKey, tex);
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    const tryCandidate = (i: number): void => {
      if (i >= urls.length) {
        // every stage image is missing: keep the slot occupied with a tinted disc
        const disc = fallbackDiscTexture(tint);
        tex.image = disc.image;
        tex.needsUpdate = true;
        invalidate();
        return;
      }
      loader.load(
        urls[i],
        (loaded) => {
          loaded.colorSpace = THREE.SRGBColorSpace;
          tex.image = loaded.image;
          tex.needsUpdate = true;
          invalidate();
        },
        undefined,
        () => tryCandidate(i + 1),
      );
    };
    tryCandidate(0);
    return tex;
  }

  function slotPosition(slot: number, id: number, R: number): { x: number; z: number } {
    const a = slot * GOLDEN_ANGLE + (hash1(id * 31 + 7, seed) - 0.5) * 0.55;
    let r = SLOT_BASE + SLOT_SPACING * Math.sqrt(slot);
    r *= 0.94 + 0.12 * hash1(id * 57 + 3, seed);
    r = Math.min(r, R - 0.75);
    return { x: Math.sin(a) * r, z: Math.cos(a) * r };
  }

  function clearGroups(): void {
    for (const g of groups.values()) {
      scene.remove(g.mesh);
      g.geometry.dispose();
      g.material.dispose();
    }
    groups.clear();
    allTrees.length = 0;
    treeById.clear();
  }

  function rebuildTrees(trees: GardenTreeSpec[]): void {
    clearGroups();
    // crowd control: past a few hundred trees, everything shrinks a little
    const shrink = trees.length > 420 ? clamp(1 - (trees.length - 420) / 1600, 0.55, 1) : 1;

    const byUrl = new Map<string, { trees: TreeInstance[]; tint: number; dim: boolean; candidates: string[] }>();
    for (const t of trees) {
      const { x, z } = slotPosition(t.slot, t.id, radiusTarget);
      const y = islandHeight(x, z, radiusTarget, seed);
      const inst: TreeInstance = {
        id: t.id, slot: t.slot, x, y, z,
        scale: 1.25 * t.scale * shrink,
        phase: hash1(t.id * 13 + 5, seed) * Math.PI * 2,
      };
      allTrees.push(inst);
      treeById.set(t.id, inst);
      const key = t.candidates[0] ?? `disc:${t.tint}`;
      let entry = byUrl.get(key);
      if (!entry) { entry = { trees: [], tint: t.tint, dim: t.dim, candidates: t.candidates }; byUrl.set(key, entry); }
      entry.trees.push(inst);
    }

    for (const [url, entry] of byUrl) {
      const texture = loadTexture(entry.candidates, entry.tint);
      const geometry = new THREE.InstancedBufferGeometry();
      const plane = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      geometry.index = plane.index;
      geometry.setAttribute("position", plane.getAttribute("position"));
      geometry.setAttribute("uv", plane.getAttribute("uv"));
      const n = entry.trees.length;
      const iPos = new Float32Array(n * 3), iScale = new Float32Array(n), iPhase = new Float32Array(n), iTint = new Float32Array(n);
      entry.trees.forEach((t, i) => {
        iPos[i * 3] = t.x; iPos[i * 3 + 1] = t.y; iPos[i * 3 + 2] = t.z;
        iScale[i] = t.scale; iPhase[i] = t.phase; iTint[i] = 1;
      });
      geometry.setAttribute("iPos", new THREE.InstancedBufferAttribute(iPos, 3));
      geometry.setAttribute("iScale", new THREE.InstancedBufferAttribute(iScale, 1));
      geometry.setAttribute("iPhase", new THREE.InstancedBufferAttribute(iPhase, 1));
      geometry.setAttribute("iTint", new THREE.InstancedBufferAttribute(iTint, 1));
      geometry.instanceCount = n;
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: texture },
          uTime: { value: 0 },
          uSway: { value: animateIdle ? 1 : 0 },
          uOpacity: { value: entry.dim ? 0.85 : 1 },
          uDesat: { value: entry.dim ? 1 : 0 },
        },
        vertexShader: TREE_VERT,
        fragmentShader: TREE_FRAG,
        transparent: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      groups.set(url, { material, texture, geometry, mesh, trees: entry.trees, dim: entry.dim });
    }

    rebuildShadowInstances(trees, shrink);
    const currentHover = hoveredId;   // fresh instances start unhighlighted
    hoveredId = null;
    setHover(currentHover);           // re-apply the highlight to the fresh instances
    invalidate();
  }

  // ── contact shadows: one flat instanced disc per tree
  const SHADOW_VERT = /* glsl */ `
    attribute vec3 iPos;
    attribute float iScale;
    varying vec2 vUv2;
    void main() {
      vUv2 = uv;
      vec3 p = position * iScale;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(iPos + p, 1.0);
    }`;
  const SHADOW_FRAG = /* glsl */ `
    uniform sampler2D uMap;
    varying vec2 vUv2;
    void main() {
      vec4 c = texture2D(uMap, vUv2);
      gl_FragColor = vec4(0.0, 0.0, 0.0, c.a * 0.55);
    }`;
  let shadowMesh: THREE.Mesh | null = null;
  let shadowGeo: THREE.InstancedBufferGeometry | null = null;

  function rebuildShadowInstances(trees: GardenTreeSpec[], shrink: number): void {
    if (shadowMesh) {
      scene.remove(shadowMesh);
      shadowGeo?.dispose();
      (shadowMesh.material as THREE.Material).dispose();
      shadowMesh = null; shadowGeo = null;
    }
    if (!trees.length) return;
    const circle = new THREE.CircleGeometry(0.5, 18).rotateX(-Math.PI / 2);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = circle.index;
    geometry.setAttribute("position", circle.getAttribute("position"));
    const n = trees.length;
    const iPos = new Float32Array(n * 3), iScale = new Float32Array(n);
    trees.forEach((t, i) => {
      const { x, z } = slotPosition(t.slot, t.id, radiusTarget);
      const y = islandHeight(x, z, radiusTarget, seed);
      iPos[i * 3] = x; iPos[i * 3 + 1] = y + 0.015; iPos[i * 3 + 2] = z;
      iScale[i] = 0.85 * t.scale * shrink;
    });
    geometry.setAttribute("iPos", new THREE.InstancedBufferAttribute(iPos, 3));
    geometry.setAttribute("iScale", new THREE.InstancedBufferAttribute(iScale, 1));
    geometry.instanceCount = n;
    const material = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: shadowTex } },
      vertexShader: SHADOW_VERT,
      fragmentShader: SHADOW_FRAG,
      transparent: true,
      depthWrite: false,
    });
    // the shared circle geometry has uv? CircleGeometry has uv — bridge it for the fragment shader
    geometry.setAttribute("uv", circle.getAttribute("uv"));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    scene.add(mesh);
    shadowMesh = mesh; shadowGeo = geometry;
  }

  // ── empty-garden sprout marker
  const sproutTex = radialTexture((ctx, s) => {
    ctx.font = `${s * 0.62}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🌱", s / 2, s * 0.55);
  }, 128);
  let sprout: THREE.Sprite | null = null;

  function setEmptyMarker(on: boolean): void {
    if (on && !sprout) {
      const mat = new THREE.SpriteMaterial({ map: sproutTex, transparent: true });
      sprout = new THREE.Sprite(mat);
      sprout.scale.set(0.9, 0.9, 1);
      scene.add(sprout);
    } else if (!on && sprout) {
      scene.remove(sprout);
      (sprout.material as THREE.SpriteMaterial).dispose();
      sprout = null;
    }
    invalidate();
  }

  // ── snow (Christmas only, and only when effects are on)
  let snow: THREE.Points | null = null;
  if (opts.christmas && !lowEffects) {
    const N = 800;
    const span0 = radius * 1.3;
    const positions = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 2 * span0;
      positions[i * 3 + 1] = Math.random() * 8 + 0.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 2 * span0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const flake = radialTexture((ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    }, 64);
    const mat = new THREE.PointsMaterial({ size: 0.09, map: flake, transparent: true, depthWrite: false, opacity: 0.85 });
    snow = new THREE.Points(geo, mat);
    snow.frustumCulled = false;
    snow.renderOrder = 3;
    scene.add(snow);
  }

  // ── label element (positioned by the engine, filled by the wrapper)
  let labelEl: HTMLElement | null = null;

  // ── render on demand (ported from the reference)
  let ready = false, lost = false, queued = 0;
  const clock = new THREE.Clock();
  let time = 0;

  function invalidate(): void {
    if (!ready || queued || lost || document.hidden) return;
    queued = requestAnimationFrame(frame);
  }

  function resize(): void {
    if (lost) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const asked = w * h;
    const dpr = Math.min(devicePixelRatio || 1, DPR_CAP);
    renderer.setPixelRatio(asked > 1.6e6 ? dpr * Math.sqrt(1.6e6 / asked) : dpr);
    renderer.setSize(w, h, false);
    invalidate();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  const onVisible = () => invalidate();
  document.addEventListener("visibilitychange", onVisible);

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost = true;
    callbacks.onContextLost();
  });

  // ── picking: screen-space nearest tree (billboards are deformed in the shader,
  //    so a geometric raycast would not match what is on screen)
  const proj = new THREE.Vector3();
  function pickTree(clientX: number, clientY: number): TreeInstance | null {
    const r = canvas.getBoundingClientRect();
    const px = clientX - r.left, py = clientY - r.top;
    let best: TreeInstance | null = null, bestD = 26, bestZ = Infinity;
    for (const t of allTrees) {
      proj.set(t.x, t.y + t.scale * 0.55, t.z).project(camera);
      if (proj.z > 1 || proj.z < -1) continue;
      const sx = (proj.x * 0.5 + 0.5) * r.width;
      const sy = (0.5 - proj.y * 0.5) * r.height;
      const d = Math.hypot(sx - px, sy - py);
      const reach = 14 + t.scale * 10;
      if (d < reach && (d < bestD || (d === bestD && proj.z < bestZ))) {
        best = t; bestD = d; bestZ = proj.z;
      }
    }
    return best;
  }

  function setHover(id: number | null): void {
    if (id === hoveredId) return;
    const prev = hoveredId;
    hoveredId = id;
    for (const g of groups.values()) {
      const attr = g.geometry.getAttribute("iTint") as THREE.InstancedBufferAttribute | undefined;
      if (!attr) continue;
      const arr = attr.array as Float32Array;
      g.trees.forEach((t, i) => {
        if (t.id === prev) arr[i] = 1;
        if (id !== null && t.id === id) arr[i] = 1.45;
      });
      attr.needsUpdate = true;
    }
    canvas.style.cursor = id !== null ? "pointer" : "grab";
    callbacks.onHover(id);
    invalidate();
  }

  function flyTo(id: number): void {
    const t = treeById.get(id);
    if (!t) return;
    holdView();
    // close enough to read the tree, high enough to stay above the terrain
    moveTo(view.az, 0.62, clamp(home.r * 0.45, 8, 40), new THREE.Vector3(t.x, t.y + t.scale * 0.5, t.z), 0.9);
  }

  // ── pointer, wheel and keyboard control (ported from the reference)
  const down = new Map<number, { x: number; y: number }>();
  let drag: { id: number; x: number; y: number } | null = null;
  let pinch: { d: number; r: number } | null = null;
  let pressAt: { x: number; y: number; t: number } | null = null;
  let lastTap: { x: number; y: number; t: number } | null = null;
  let clickTimer: ReturnType<typeof setTimeout> | null = null;

  const spread = (): number => {
    const [a, b] = [...down.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };
  const regrip = (): void => {
    drag = null; pinch = null;
    if (down.size === 1) { const [[id, at]] = [...down.entries()]; drag = { id, x: at.x, y: at.y }; }
    else if (down.size === 2) pinch = { d: spread(), r: view.rT };
  };
  const dragging = (): boolean => down.size > 0;

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pressAt = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    regrip();
  };
  const onPointerMove = (e: PointerEvent) => {
    const at = down.get(e.pointerId);
    if (!at) {
      if (e.pointerType === "mouse" && ready) {
        const hit = pickTree(e.clientX, e.clientY);
        setHover(hit ? hit.id : null);
      }
      return;
    }
    at.x = e.clientX; at.y = e.clientY;
    if (pinch) {
      view.rT = clamp((pinch.r * pinch.d) / spread(), R_MIN, R_MAX);
      holdView();
      invalidate();
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    holdView();
    view.azT -= (e.clientX - drag.x) * 0.005;
    view.elT = clamp(view.elT + (e.clientY - drag.y) * 0.004, 0.08, 1.35);
    drag.x = e.clientX; drag.y = e.clientY;
    invalidate();
  };
  const onPointerUp = (e: PointerEvent) => {
    const wasPress = pressAt;
    if (down.delete(e.pointerId)) regrip();
    if (!wasPress) return;
    pressAt = null;
    const moved = Math.hypot(e.clientX - wasPress.x, e.clientY - wasPress.y);
    if (moved < 6 && e.timeStamp - wasPress.t < 450) {
      const hit = pickTree(e.clientX, e.clientY);
      // a beat, so a double-click can fly instead of select-then-fly
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(() => {
        clickTimer = null;
        if (hit) callbacks.onSelect(hit.id);
        else setHover(null);
      }, 260);
      // double-tap (touch): fly to the spot
      if (e.pointerType === "touch") {
        if (lastTap && e.timeStamp - lastTap.t < 400 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 32) {
          lastTap = null;
          if (hit) { if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; } flyTo(hit.id); }
        } else {
          lastTap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
        }
      }
    }
    invalidate();
  };
  const onPointerLeave = () => setHover(null);
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    holdView();
    view.rT = clamp(view.rT * Math.exp(clamp(dy * 0.0012, -0.5, 0.5)), R_MIN, R_MAX);
    invalidate();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const k = e.key;
    if (k === "ArrowLeft" || k === "ArrowRight") { holdView(); view.azT += k === "ArrowLeft" ? 0.12 : -0.12; }
    else if (k === "ArrowUp" || k === "ArrowDown") { holdView(); view.elT = clamp(view.elT + (k === "ArrowUp" ? 0.07 : -0.07), 0.08, 1.35); }
    else if (k === "+" || k === "=" || k === "-") { holdView(); view.rT = clamp(view.rT * (k === "-" ? 1.18 : 1 / 1.18), R_MIN, R_MAX); }
    else return;
    e.preventDefault();
    invalidate();
  };
  const onDblClick = (e: MouseEvent) => {
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }   // a double-click flies; it does not also select
    const hit = pickTree(e.clientX, e.clientY);
    if (hit) flyTo(hit.id);
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("dblclick", onDblClick);

  // ── frame
  let wasHome = true;
  function frame(): void {
    queued = 0;
    if (lost || document.hidden) return;
    const elapsed = Math.min(clock.getDelta(), 0.12);
    const step = Math.min(elapsed, 1 / 30);
    time += animateIdle ? elapsed : 0;
    const k = 1 - Math.exp(-step * 6);

    // composed move, or the view eases toward its targets
    if (move.on) {
      move.t = Math.min(move.dur, move.t + step);
      const u = move.dur > 0 ? move.t / move.dur : 1;
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(2 - 2 * u, 3) / 2;
      view.az = move.a.az + (move.b.az - move.a.az) * e;
      view.el = move.a.el + (move.b.el - move.a.el) * e;
      view.r = move.a.r + (move.b.r - move.a.r) * e;
      target.lerpVectors(move.a.target, move.b.target, e);
      if (u >= 1) { move.on = false; const then = move.then; move.then = null; if (then) then(); }
    } else {
      view.az += (view.azT - view.az) * k;
      view.el += (view.elT - view.el) * k;
      view.r += (view.rT - view.r) * k;
      target.lerp(targetT, k);
    }

    // island growth
    if (Math.abs(radiusTarget - radius) > 0.001) {
      radius = reduced ? radiusTarget : radius + (radiusTarget - radius) * Math.min(1, step * 3.2);
      if (Math.abs(radiusTarget - radius) < 0.005) radius = radiusTarget;
      rebuildTerrain();
      rebuildRim();
      placeTableDecor();
      reanchorTrees();
    }

    const dist = view.r;
    camera.position.set(
      target.x + dist * Math.cos(view.el) * Math.sin(view.az),
      target.y + dist * Math.sin(view.el),
      target.z + dist * Math.cos(view.el) * Math.cos(view.az),
    );
    camera.lookAt(target);

    // snow drifts and wraps
    if (snow) {
      const pos = snow.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const span = radius * 1.3;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= step * (0.35 + (i % 7) * 0.045);
        arr[i] += Math.sin(time * 0.8 + i) * step * 0.12;
        if (arr[i + 1] < -0.4) {
          arr[i + 1] = 7 + Math.random() * 2;
          arr[i] = (Math.random() - 0.5) * 2 * span;
          arr[i + 2] = (Math.random() - 0.5) * 2 * span;
        }
      }
      pos.needsUpdate = true;
    }

    for (const g of groups.values()) g.material.uniforms.uTime.value = time;

    // keep the empty marker and label anchored
    if (sprout) {
      sprout.position.set(0, islandHeight(0, 0, radius, seed) + 0.45, 0);
    }
    positionLabel();

    const nowHome = atHome();
    if (nowHome !== wasHome) { wasHome = nowHome; callbacks.onHomeChange(nowHome); }

    renderer.render(scene, camera);

    // keep drawing while anything moves; otherwise wait for the next change
    const moving =
      move.on ||
      Math.abs(view.azT - view.az) > 1e-4 ||
      Math.abs(view.elT - view.el) > 1e-4 ||
      Math.abs(view.rT - view.r) > view.r * 1e-4 ||
      target.distanceToSquared(targetT) > 1e-6 ||
      Math.abs(radiusTarget - radius) > 0.001;
    if (moving) invalidate();
    else if (animateIdle) queued = requestAnimationFrame(frame); // sway and snow never stop
  }

  function reanchorTrees(): void {
    for (const g of groups.values()) {
      const posAttr = g.geometry.getAttribute("iPos") as THREE.InstancedBufferAttribute | undefined;
      const scaleAttr = g.geometry.getAttribute("iScale") as THREE.InstancedBufferAttribute | undefined;
      if (!posAttr || !scaleAttr) continue;
      const pa = posAttr.array as Float32Array;
      g.trees.forEach((t, i) => {
        const p = slotPosition(t.slot, t.id, radius);
        t.x = p.x; t.z = p.z;
        t.y = islandHeight(t.x, t.z, radius, seed);
        pa[i * 3] = t.x; pa[i * 3 + 1] = t.y; pa[i * 3 + 2] = t.z;
      });
      posAttr.needsUpdate = true;
    }
    if (shadowMesh && shadowGeo) {
      const posAttr = shadowGeo.getAttribute("iPos") as THREE.InstancedBufferAttribute;
      const pa = posAttr.array as Float32Array;
      allTrees.forEach((t, i) => {
        pa[i * 3] = t.x; pa[i * 3 + 1] = t.y + 0.015; pa[i * 3 + 2] = t.z;
      });
      posAttr.needsUpdate = true;
    }
  }

  function positionLabel(): void {
    if (!labelEl) return;
    const id = hoveredId;
    const t = id !== null ? treeById.get(id) : null;
    if (!t || move.on || dragging()) {
      if (labelEl.style.visibility !== "hidden") labelEl.style.visibility = "hidden";
      return;
    }
    proj.set(t.x, t.y + t.scale * 1.05, t.z).project(camera);
    if (proj.z > 1) {
      labelEl.style.visibility = "hidden";
      return;
    }
    const r = canvas.getBoundingClientRect();
    const sx = (proj.x * 0.5 + 0.5) * r.width;
    const sy = (0.5 - proj.y * 0.5) * r.height;
    labelEl.style.visibility = "visible";
    labelEl.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy - 10)}px) translate(-50%, -100%)`;
  }

  // ── first build
  rebuildTerrain();
  rebuildRim();
  placeTableDecor();
  resize();
  wasHome = atHome();

  // ── api
  return {
    setTrees(trees, radiusNext) {
      radiusTarget = clamp(radiusNext, MIN_RADIUS, 60);
      refreshHome();
      rebuildTrees(trees);
      ready = true;
      invalidate();
    },
    setEmptyMarker,
    flyTo,
    resetView() { holdView(); goHome(); },
    preset(kind) {
      holdView();
      if (kind === "aerial") moveTo(view.az, 1.22, fitR(radiusTarget) * 1.05, new THREE.Vector3(0, 0.2, 0), 0.9);
      else moveTo(view.az, 0.32, Math.max(6, fitR(radiusTarget) * 0.42), new THREE.Vector3(0, 0.6, 0), 0.9);
    },
    zoom(dir) {
      holdView();
      view.rT = clamp(view.rT * (dir === 1 ? 1 / 1.3 : 1.3), R_MIN, R_MAX);
      invalidate();
    },
    setLabelElement(el) { labelEl = el; positionLabel(); },
    dispose() {
      lost = true;
      if (queued) cancelAnimationFrame(queued);
      if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("dblclick", onDblClick);
      clearGroups();
      if (shadowMesh) {
        shadowGeo?.dispose();
        (shadowMesh.material as THREE.Material).dispose();
        shadowMesh = null; shadowGeo = null;
      }
      if (sprout) { (sprout.material as THREE.SpriteMaterial).dispose(); sprout = null; }
      if (snow) {
        snow.geometry.dispose();
        const m = snow.material as THREE.PointsMaterial;
        m.map?.dispose();
        m.dispose();
        snow = null;
      }
      terrainGeo.dispose(); terrainMat.dispose();
      rimGeo.dispose(); rimMat.dispose();
      shadowTex.dispose();
      compassTex.dispose();
      sproutTex.dispose();
      for (const tex of textureCache.values()) tex.dispose();
      textureCache.clear();
      renderer.dispose();
    },
  };
}
