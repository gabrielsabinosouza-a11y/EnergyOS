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

const GRID = 144;                 // heightfield resolution (GRID+1 points per side)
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
 * rim, gentle seeded hills. Domain-warped fbm gives broad landforms plus small
 * bumps, so the ground reads as weathered terrain instead of a smooth dome.
 * The same function builds the mesh and anchors the trees and props, so
 * nothing ever floats or sinks.
 */
function islandHeight(x: number, z: number, R: number, seed: number): number {
  const d = edgeDist(x, z, R);
  // grass over most of the island; the sandy beach is only a thin rim —
  // trees sit around d ≈ 0.56–0.76, so they must land on grass, not sand
  const profile = 1 - smoothstep(0.8, 1.02, d);
  // domain warp: bends the hill pattern so ridges never line up
  const wx = x + 1.6 * (fbm(x * 0.045 + 1.7, z * 0.045 + 8.2, seed + 31) - 0.5);
  const wz = z + 1.6 * (fbm(x * 0.045 + 9.4, z * 0.045 + 2.6, seed + 87) - 0.5);
  const land = fbm(wx * 0.085 + 7.3, wz * 0.085 + 3.1, seed) * 2 - 1;       // broad hills
  const bumps = fbm(x * 0.24 + 4.9, z * 0.24 + 6.4, seed + 141) * 2 - 1;    // small relief
  const h = profile * (1 + 0.30 * land + 0.10 * bumps);
  return Math.max(0, h) * AMP;
}

// ────────────────────────────────────────────── shared terrain shader bits ──

/** Value-noise / fbm helpers plus the rounded-square edge distance, in GLSL. */
const NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p) {
    return vnoise(p) * 0.5 + vnoise(p * 2.13 + 5.2) * 0.28 + vnoise(p * 4.41 + 9.1) * 0.22;
  }
  float edgeD(vec2 xz, float R) {
    vec2 q = abs(xz) / R;
    return pow(pow(q.x, 4.0) + pow(q.y, 4.0), 0.25);
  }`;

/**
 * The scene's lighting in one function: warm low sun with a soft terminator,
 * cool sky from above, greenish bounce from below, tiny warm hand at Christmas.
 * Matches the DirectionalLight/HemisphereLight the Lambert props receive.
 */
const SHADE_GLSL = /* glsl */ `
  uniform vec3 uSunDir, uSunColor, uSkyColor, uBounce, uWarmC;
  uniform float uWarm;
  vec3 shade(vec3 albedo, vec3 n, float ao) {
    float ndl = max(dot(n, uSunDir), 0.0);
    float wrap = max(0.0, (dot(n, uSunDir) + 0.4) / 1.4);
    float sky = 0.5 + 0.5 * n.y;
    vec3 light = uSunColor * (0.30 + 0.85 * ndl) * (0.80 + 0.20 * wrap)
               + uSkyColor * (sky * 0.40)
               + uBounce * max(0.0, 0.35 - 0.30 * n.y)
               + uWarmC * uWarm;
    return albedo * light * ao;
  }`;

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
  const R_MIN = 7, R_MAX = 190;
  // the boundary squircle bulges to 1.19R on the diagonals and the block has
  // height, so keep a little more air around the island than a flat disc needs
  const fitR = (R: number) => clamp(R * 3.7, 13, R_MAX);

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
    terrainGeo.setAttribute("aData", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const idx = new Uint32Array(GRID * GRID * 6);
    for (let j = 0, q = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1;
      // winding: +y normals (rows advance toward +z, so a,c,b / b,c,d)
      idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
    terrainGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  // ── environment shared by every custom-shaded surface (terrain, rim, props)
  const sunDir = sun.position.clone().normalize();
  const env = {
    uSunDir: { value: sunDir },
    uSunColor: { value: new THREE.Color(0xffe3b8).multiplyScalar(1.30) },
    uSkyColor: { value: new THREE.Color(0xbcd4e8).multiplyScalar(0.95) },
    uBounce: { value: new THREE.Color(0x4a5232).multiplyScalar(0.90) },
    uWarmC: { value: new THREE.Color(0xffc9a0).multiplyScalar(0.35) },
    uWarm: { value: opts.christmas ? 1 : 0 },
  };

  const TERRAIN_VERT = /* glsl */ `
    attribute vec3 aData;                       // x: baked AO, y: sand, z: grass
    varying vec3 vWorld, vNormal, vColor;
    varying vec3 vData;
    void main() {
      vWorld = position;
      vNormal = normal;
      vColor = color;
      vData = aData;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const TERRAIN_FRAG = /* glsl */ `
    uniform float uRadius;
    uniform vec3 uRockA, uRockB;
    varying vec3 vWorld, vNormal, vColor;
    varying vec3 vData;
    ${NOISE_GLSL}
    ${SHADE_GLSL}
    void main() {
      vec3 n = normalize(vNormal);
      float fine = fbm(vWorld.xz * 2.6);
      float micro = fbm(vWorld.xz * 11.0);
      float ao = vData.x, sand = vData.y, grass = vData.z;

      vec3 albedo = vColor * (0.90 + 0.20 * fine);
      // grass blade flecks / sand grain, only where the CPU said that material is
      float fleck = vnoise(vWorld.xz * 16.0);
      albedo *= 1.0 + (fleck - 0.5) * 0.26 * grass;
      albedo *= 1.0 + (micro - 0.5) * 0.22 * sand;
      // steep ground exposes rock and soil; so does the outer lip of the block
      float slope = 1.0 - n.y;
      float rocky = smoothstep(0.24, 0.45, slope + (fine - 0.5) * 0.16);
      rocky = max(rocky, smoothstep(0.90, 1.0, edgeD(vWorld.xz, uRadius) + (fine - 0.5) * 0.10));
      rocky *= (1.0 - sand);
      vec3 rockCol = mix(uRockA, uRockB, micro);
      albedo = mix(albedo, rockCol, rocky * 0.85);

      vec3 col = shade(albedo, n, ao);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`;

  const terrainMat = new THREE.ShaderMaterial({
    uniforms: {
      ...env,
      uRadius: { value: MIN_RADIUS },
      uRockA: { value: new THREE.Color(0x6a5f4f) },
      uRockB: { value: new THREE.Color(0x4e453a) },
    },
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    vertexColors: true,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.renderOrder = 0;
  terrain.frustumCulled = false;
  scene.add(terrain);

  const cGrassA = new THREE.Color(0x3c5a2c), cGrassB = new THREE.Color(0x557a34);
  const cDry = new THREE.Color(0x6d7a3a), cSand = new THREE.Color(0xc2ad7e);
  const cSoil = new THREE.Color(0x57432c);
  const tmpColor = new THREE.Color();

  function rebuildTerrain(): void {
    const R = radius;
    terrainMat.uniforms.uRadius.value = R;
    const pos = terrainGeo.getAttribute("position") as THREE.BufferAttribute;
    const col = terrainGeo.getAttribute("color") as THREE.BufferAttribute;
    const dat = terrainGeo.getAttribute("aData") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array, ca = col.array as Float32Array, da = dat.array as Float32Array;
    for (let j = 0; j <= GRID; j++) {
      const z = (j / GRID - 0.5) * 2 * R;
      for (let i = 0; i <= GRID; i++) {
        const x = (i / GRID - 0.5) * 2 * R;
        const o = (j * (GRID + 1) + i) * 3;
        const h = islandHeight(x, z, R, seed);
        // outside the boundary the ground folds inward and dives below the
        // block: the silhouette is the rounded island, never the square grid
        const dd = edgeDist(x, z, R);
        let px = x, pz = z, py = h;
        if (dd >= 0.999) {
          const inv = 1 / Math.max(1e-6, Math.hypot(x, z));
          const ux = x * inv, uz = z * inv;
          const s = 0.995 / Math.max(1e-6, edgeDist(ux, uz, 1));
          px = ux * s * R; pz = uz * s * R;
          // just above the wall base: below it the skirt would hang out
          // under the block and show as a seam
          py = -(0.80 + R * 0.045);
        }
        pa[o] = px; pa[o + 1] = py; pa[o + 2] = pz;
        // macro materials, all noise-driven so nothing reads as a stamped patch
        const n = fbm(x * 0.35 + 11, z * 0.35 + 4, seed + 77);
        tmpColor.copy(cGrassA).lerp(cGrassB, n);
        if (n > 0.72) tmpColor.lerp(cDry, (n - 0.72) / 0.28 * 0.6);
        // the beach line wanders with low-frequency noise: organic, not a ring
        const sandWave = (fbm(x * 0.30 + 2.2, z * 0.30 + 5.6, seed + 91) - 0.5) * 0.30;
        const beach = 1 - smoothstep(0.05, 0.40, h + sandWave);
        if (beach > 0) tmpColor.lerp(cSand, beach * (0.60 + 0.40 * n));
        // scattered exposed-earth patches inland
        const dirt = smoothstep(0.60, 0.80, fbm(x * 0.10 + 3.3, z * 0.10 + 9.4, seed + 55)) * (1 - beach);
        if (dirt > 0) tmpColor.lerp(cSoil, dirt * 0.75);
        // baked AO: broad valleys sit darker than hilltops
        const ao = 0.76 + 0.24 * clamp(h / (AMP * 1.05), 0, 1);
        const grass = (1 - beach) * (1 - dirt);
        // gentle macro shading; the sun/sky in the shader does the rest
        const lift = 0.92 + 0.16 * (h / AMP);
        ca[o] = tmpColor.r * lift; ca[o + 1] = tmpColor.g * lift; ca[o + 2] = tmpColor.b * lift;
        da[o] = ao; da[o + 1] = beach; da[o + 2] = grass;
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true; dat.needsUpdate = true;
    terrainGeo.computeVertexNormals();
    terrainGeo.computeBoundingSphere();
  }

  // ── cut sides: soil walls that follow the island's rounded boundary curve
  // (the p=4 squircle bulges past the grid square on the diagonals, so the
  // walls must trace the same curve the terrain ends on)
  const RIM_SEG = GRID;
  const rimGeo = new THREE.BufferGeometry();
  {
    const n = 4 * RIM_SEG;
    rimGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    const idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const a = i * 2, b = a + 1;               // top_i, bottom_i
      const j = ((i + 1) % n) * 2;
      const q = i * 6;
      // outward winding: T_i, T_i+1, B_i / T_i+1, B_i+1, B_i
      idx[q] = a; idx[q + 1] = j; idx[q + 2] = b;
      idx[q + 3] = j; idx[q + 4] = j + 1; idx[q + 5] = b;
    }
    rimGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const RIM_VERT = /* glsl */ `
    varying vec3 vWorld, vNormal;
    void main() {
      vWorld = position;
      vNormal = normal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const RIM_FRAG = /* glsl */ `
    uniform float uBaseY;
    uniform vec3 uTopsoil, uRockA, uRockB;
    varying vec3 vWorld, vNormal;
    ${NOISE_GLSL}
    ${SHADE_GLSL}
    void main() {
      // wavy topsoil band, then rock strata warped by noise so the beds are
      // not ruled lines; grain breaks the flat wall feel
      float along = (vWorld.x + vWorld.z) * 0.71;
      float wob = (vnoise(vec2(along * 0.9, 7.7)) - 0.5) * 0.30;
      float depth = 0.10 - vWorld.y;
      float soil = 1.0 - smoothstep(0.30 + wob, 0.52 + wob, depth);
      float strata = 0.5 + 0.5 * sin(vWorld.y * 2.3 + fbm(vec2(along * 0.35, vWorld.y * 0.5)) * 3.0);
      vec3 rock = mix(uRockA, uRockB, strata);
      rock *= 0.85 + 0.30 * vnoise(vec2(along * 2.2, vWorld.y * 1.4));
      vec3 albedo = mix(rock, uTopsoil, soil);
      // fake AO: the base of the block sits in its own shadow
      float t = clamp((vWorld.y - uBaseY) / max(0.001, 0.10 - uBaseY), 0.0, 1.0);
      vec3 col = shade(albedo, normalize(vNormal), 0.62 + 0.38 * t);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`;
  const rimMat = new THREE.ShaderMaterial({
    uniforms: {
      ...env,
      uBaseY: { value: -1.0 },
      uTopsoil: { value: new THREE.Color(0x4a3a26) },
      uRockA: { value: new THREE.Color(0x584c3c) },
      uRockB: { value: new THREE.Color(0x3a322b) },
    },
    vertexShader: RIM_VERT,
    fragmentShader: RIM_FRAG,
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.renderOrder = 0;
  rim.frustumCulled = false;
  scene.add(rim);

  function rimBaseY(): number {
    return -(0.85 + radius * 0.045);
  }

  function rebuildRim(): void {
    const R = radius, baseY = rimBaseY();
    rimMat.uniforms.uBaseY.value = baseY;
    const pos = rimGeo.getAttribute("position") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const n = 4 * RIM_SEG;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const c = Math.cos(t), s2 = Math.sin(t);
      // radius of the island boundary in this direction (the squircle bulge)
      const bulge = 1 / Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(s2), 4), 0.25);
      const x = c * bulge * R, z = s2 * bulge * R;
      const top = islandHeight(x, z, R, seed);
      const o = i * 6;
      pa[o] = x; pa[o + 1] = top; pa[o + 2] = z;
      pa[o + 3] = x; pa[o + 4] = baseY; pa[o + 5] = z;
    }
    pos.needsUpdate = true;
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

  // ── environmental props: grass tufts, boulders, pebbles, tiny flowers ──
  // Instanced with custom attributes (the same pattern as the trees), placed
  // on the terrain by the shared height function, kept clear of the tree
  // slots, and re-anchored in place while the island grows (stable polar
  // placements, so growth never makes props jump around).

  interface PropSet {
    mesh: THREE.Mesh;
    geometry: THREE.InstancedBufferGeometry;
    angles: Float32Array;
    rels: Float32Array;
    lifts: Float32Array;
  }
  const propSets: PropSet[] = [];

  const TUFT_VERT = /* glsl */ `
    uniform float uTime, uSway;
    attribute vec3 iPos;
    attribute vec4 iData;                     // scale, rotY, phase, variation
    varying vec2 vUv;
    varying float vVar;
    varying vec3 vWorld;
    void main() {
      float sc = iData.x, rot = iData.y, ph = iData.z;
      vec3 p = position * sc;
      float c = cos(rot), s = sin(rot);
      p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
      float sway = uSway * 0.10 * p.y * p.y;
      p.x += sway * sin(uTime * 1.8 + ph + rot * 3.0);
      p.z += sway * 0.6 * cos(uTime * 1.5 + ph);
      vWorld = iPos + p;
      vUv = uv;
      vVar = iData.w;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`;
  const TUFT_FRAG = /* glsl */ `
    uniform vec3 uRoot, uTip;
    varying vec2 vUv;
    varying float vVar;
    varying vec3 vWorld;
    ${NOISE_GLSL}
    ${SHADE_GLSL}
    void main() {
      vec3 albedo = mix(uRoot, uTip, vUv.y) * (0.85 + 0.30 * vVar);
      albedo *= 0.90 + 0.20 * vnoise(vWorld.xz * 7.0);
      // blades catch the sun, roots sit in their own shade
      vec3 n = normalize(vec3(uSunDir.x, 0.55 + 0.45 * uSunDir.y, uSunDir.z));
      vec3 col = shade(albedo, n, mix(0.62, 1.05, vUv.y));
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`;

  const ROCK_VERT = /* glsl */ `
    attribute vec3 iPos;
    attribute vec4 iData;                     // scale, rotY, unused, variation
    varying vec3 vWorld;
    varying float vVar;
    void main() {
      float sc = iData.x, rot = iData.y;
      vec3 p = position * sc;
      float c = cos(rot), s = sin(rot);
      p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
      vWorld = iPos + p;
      vVar = iData.w;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`;
  const ROCK_FRAG = /* glsl */ `
    uniform vec3 uRockA, uRockB;
    varying vec3 vWorld;
    varying float vVar;
    ${NOISE_GLSL}
    ${SHADE_GLSL}
    void main() {
      // faceted normals straight from the screen-space derivatives
      vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      float g = vnoise(vWorld.xz * 3.0 + vVar * 17.0);
      vec3 albedo = mix(uRockA, uRockB, clamp(vVar + (g - 0.5) * 0.6, 0.0, 1.0));
      albedo *= 0.88 + 0.24 * vnoise(vWorld.xz * 9.0);
      vec3 col = shade(albedo, n, 1.0);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`;

  const FLOWER_VERT = /* glsl */ `
    attribute vec3 iPos;
    attribute vec4 iData;                     // scale, rotY, unused, variation
    varying vec2 vUv;
    varying float vVar;
    void main() {
      float sc = iData.x, rot = iData.y;
      vec3 p = position * sc;
      float c = cos(rot), s = sin(rot);
      p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
      vUv = uv;
      vVar = iData.w;
      gl_Position = projectionMatrix * viewMatrix * vec4(iPos + p, 1.0);
    }`;
  const FLOWER_FRAG = /* glsl */ `
    uniform sampler2D uMap;
    varying vec2 vUv;
    varying float vVar;
    ${SHADE_GLSL}
    void main() {
      vec4 c = texture2D(uMap, vUv);
      if (c.a < 0.5) discard;
      vec3 tint = mix(vec3(1.0), vec3(1.0, 0.88, 0.55), step(0.5, vVar));
      vec3 col = shade(c.rgb * tint, vec3(0.0, 1.0, 0.0), 1.0);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`;

  const tuftBase = (() => {
    // one tuft = five tapered blades fanned around the root
    const pos: number[] = [], uv: number[] = [];
    for (let b = 0; b < 5; b++) {
      const a = (b / 5) * Math.PI * 2 + hash1(b + 3, seed) * 1.4;
      const dx = Math.sin(a), dz = Math.cos(a);
      const hgt = 0.34 + hash1(b + 41, seed) * 0.30;
      const lean = 0.10 + hash1(b + 83, seed) * 0.18;
      const w = 0.055;
      pos.push(-dz * w, 0, dx * w, dz * w, 0, -dx * w, dx * lean, hgt, dz * lean);
      uv.push(0, 0, 1, 0, 0.5, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    return g;
  })();
  const rockBase = (() => {
    // boulder: displaced icosahedron; hashing by position keeps corners welded
    const g = new THREE.IcosahedronGeometry(0.5, 1);
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    const arr = p.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const n = fbm(arr[i] * 2.4 + 3.1, (arr[i + 1] + arr[i + 2]) * 2.4 + 8.7, seed + 301);
      const f = 0.72 + 0.55 * n;
      arr[i] *= f; arr[i + 1] *= f * 0.8; arr[i + 2] *= f;
    }
    g.computeVertexNormals();
    return g;
  })();
  const pebbleBase = (() => {
    const g = new THREE.IcosahedronGeometry(0.5, 0);
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    const arr = p.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const n = fbm(arr[i] * 3.1 + 1.4, (arr[i + 1] + arr[i + 2]) * 3.1 + 5.2, seed + 331);
      const f = 0.80 + 0.40 * n;
      arr[i] *= f; arr[i + 1] *= f * 0.6; arr[i + 2] *= f;
    }
    g.computeVertexNormals();
    return g;
  })();
  const flowerBase = new THREE.PlaneGeometry(0.16, 0.16).rotateX(-Math.PI / 2);

  const tuftMat = new THREE.ShaderMaterial({
    uniforms: {
      ...env,
      uTime: { value: 0 },
      uSway: { value: animateIdle ? 1 : 0 },
      uRoot: { value: new THREE.Color(0x2c481c) },
      uTip: { value: new THREE.Color(0x5e8a30) },
    },
    vertexShader: TUFT_VERT,
    fragmentShader: TUFT_FRAG,
    side: THREE.DoubleSide,
  });
  const rockMat = new THREE.ShaderMaterial({
    uniforms: { ...env, uRockA: { value: new THREE.Color(0x6a5f4f) }, uRockB: { value: new THREE.Color(0x453d33) } },
    vertexShader: ROCK_VERT,
    fragmentShader: ROCK_FRAG,
  });
  const pebbleMat = new THREE.ShaderMaterial({
    uniforms: { ...env, uRockA: { value: new THREE.Color(0x9a9082) }, uRockB: { value: new THREE.Color(0x6f665a) } },
    vertexShader: ROCK_VERT,
    fragmentShader: ROCK_FRAG,
  });
  const flowerTex = radialTexture((ctx, s) => {
    const mid = s / 2;
    ctx.fillStyle = "rgba(255,255,255,0.96)";
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(mid + Math.sin(a) * s * 0.26, mid - Math.cos(a) * s * 0.26, s * 0.17, s * 0.22, a, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(240,200,80,1)";
    ctx.beginPath();
    ctx.arc(mid, mid, s * 0.14, 0, 2 * Math.PI);
    ctx.fill();
  }, 64);
  const flowerMat = new THREE.ShaderMaterial({
    uniforms: { ...env, uMap: { value: flowerTex } },
    vertexShader: FLOWER_VERT,
    fragmentShader: FLOWER_FRAG,
    side: THREE.DoubleSide,
  });

  function buildPropSet(
    base: THREE.BufferGeometry,
    material: THREE.Material,
    pts: Array<{ x: number; z: number; y: number; scale: number; rot: number; phase: number; varn: number }>,
    renderOrder: number,
  ): void {
    if (!pts.length) return;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = base.index;
    geometry.setAttribute("position", base.getAttribute("position"));
    const uvAttr = base.getAttribute("uv");
    if (uvAttr) geometry.setAttribute("uv", uvAttr);
    const n = pts.length;
    const iPos = new Float32Array(n * 3), iData = new Float32Array(n * 4);
    const angles = new Float32Array(n), rels = new Float32Array(n), lifts = new Float32Array(n);
    pts.forEach((p, i) => {
      iPos[i * 3] = p.x; iPos[i * 3 + 1] = p.y; iPos[i * 3 + 2] = p.z;
      iData[i * 4] = p.scale; iData[i * 4 + 1] = p.rot; iData[i * 4 + 2] = p.phase; iData[i * 4 + 3] = p.varn;
      angles[i] = Math.atan2(p.x, p.z);
      rels[i] = Math.hypot(p.x, p.z) / radiusTarget;
      lifts[i] = p.y - islandHeight(p.x, p.z, radiusTarget, seed);
    });
    geometry.setAttribute("iPos", new THREE.InstancedBufferAttribute(iPos, 3));
    geometry.setAttribute("iData", new THREE.InstancedBufferAttribute(iData, 4));
    geometry.instanceCount = n;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    scene.add(mesh);
    propSets.push({ mesh, geometry, angles, rels, lifts });
  }

  function clearProps(): void {
    for (const ps of propSets) {
      scene.remove(ps.mesh);
      ps.geometry.dispose();
    }
    propSets.length = 0;
  }

  function rebuildProps(): void {
    clearProps();
    const R = radiusTarget;
    const mult = lowEffects ? 0.5 : 1;

    // tree positions in a coarse grid, so placement can keep its distance
    const K = 2.0;
    const buckets = new Map<string, Array<[number, number]>>();
    for (const t of allTrees) {
      const k = `${Math.floor(t.x / K)},${Math.floor(t.z / K)}`;
      const b = buckets.get(k);
      if (b) b.push([t.x, t.z]);
      else buckets.set(k, [[t.x, t.z]]);
    }
    const nearTree = (x: number, z: number, minD: number): boolean => {
      const cx = Math.floor(x / K), cz = Math.floor(z / K);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const b = buckets.get(`${cx + i},${cz + j}`);
        if (!b) continue;
        for (const p of b) {
          const dx = p[0] - x, dz = p[1] - z;
          if (dx * dx + dz * dz < minD * minD) return true;
        }
      }
      return false;
    };

    const place = (
      count: number,
      typeOffset: number,
      ok: (x: number, z: number, h: number, d: number, s: number) => boolean,
    ): Array<{ x: number; z: number; h: number }> => {
      const out: Array<{ x: number; z: number; h: number }> = [];
      const attempts = count * 10;
      for (let a = 0; a < attempts && out.length < count; a++) {
        const ang = hash1(a * 7 + typeOffset, seed + 601) * Math.PI * 2;
        const rel = 0.05 + 0.90 * Math.sqrt(hash1(a * 7 + typeOffset + 1, seed + 601));
        const x = Math.sin(ang) * rel * R, z = Math.cos(ang) * rel * R;
        const h = islandHeight(x, z, R, seed);
        const d = edgeDist(x, z, R);
        const e = 0.35;
        const s = Math.max(
          Math.abs(islandHeight(x + e, z, R, seed) - h),
          Math.abs(islandHeight(x - e, z, R, seed) - h),
          Math.abs(islandHeight(x, z + e, R, seed) - h),
          Math.abs(islandHeight(x, z - e, R, seed) - h),
        ) / e;
        if (ok(x, z, h, d, s)) out.push({ x, z, h });
      }
      return out;
    };
    const vary = (a: number): number => hash1(a, seed + 701);
    // props are absolute-size; on a starter island full-size tufts would look
    // giant, so vegetation scale follows the island (gently clamped)
    const propScale = clamp(R / 14, 0.55, 1.6);

    // grass tufts: flat, grassy ground away from the beach and the trees
    const tuftPts = place(Math.min(1500, Math.floor(R * R * 2.6 * mult)), 11, (x, z, h, d, s) =>
      d < 0.88 && h > 0.26 && s < 0.32 && !nearTree(x, z, 0.95));
    // boulders: favour slopes and the rougher inland spots
    const rockPts = place(Math.min(220, Math.floor(R * R * 0.30 * mult)), 53, (x, z, h, d, s) =>
      d < 0.94 && h > 0.12 && (s > 0.15 || vary(Math.floor(x * 13 + z * 7)) < 0.45) && !nearTree(x, z, 1.15));
    // pebbles: everywhere, beach included
    const pebblePts = place(Math.min(520, Math.floor(R * R * 0.75 * mult)), 97, (x, z, h, d) =>
      d < 1.0 && !nearTree(x, z, 0.70));
    // tiny flowers: a sparse accent on calm grass
    const flowerPts = place(Math.min(110, Math.floor(R * R * 0.14 * mult)), 131, (x, z, h, d, s) =>
      d < 0.85 && h > 0.30 && s < 0.20 && !nearTree(x, z, 0.85));

    buildPropSet(tuftBase, tuftMat, tuftPts.map((p, i) => ({
      x: p.x, z: p.z, y: p.h - 0.04,
      scale: (0.75 + vary(i * 3 + 1) * 0.85) * propScale,
      rot: vary(i * 3 + 2) * Math.PI * 2,
      phase: vary(i * 3 + 3) * Math.PI * 2,
      varn: vary(i * 5 + 4),
    })), 1);
    buildPropSet(rockBase, rockMat, rockPts.map((p, i) => {
      const sc = (0.28 + vary(i * 3 + 5) * 0.55) * propScale;
      return { x: p.x, z: p.z, y: p.h - sc * 0.22, scale: sc, rot: vary(i * 3 + 6) * Math.PI * 2, phase: 0, varn: vary(i * 3 + 7) };
    }), 1);
    buildPropSet(pebbleBase, pebbleMat, pebblePts.map((p, i) => {
      const sc = 0.07 + vary(i * 3 + 8) * 0.10;
      return { x: p.x, z: p.z, y: p.h - sc * 0.35, scale: sc, rot: vary(i * 3 + 9) * Math.PI * 2, phase: 0, varn: vary(i * 3 + 10) };
    }), 1);
    buildPropSet(flowerBase, flowerMat, flowerPts.map((p, i) => ({
      x: p.x, z: p.z, y: p.h + 0.015,
      scale: (0.8 + vary(i * 3 + 11) * 0.6) * propScale,
      rot: vary(i * 3 + 12) * Math.PI * 2,
      phase: 0,
      varn: vary(i * 3 + 13),
    })), 2);
    invalidate();
  }

  function reanchorProps(): void {
    const R = radius;
    for (const ps of propSets) {
      const attr = ps.geometry.getAttribute("iPos") as THREE.InstancedBufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < ps.angles.length; i++) {
        const x = Math.sin(ps.angles[i]) * ps.rels[i] * R;
        const z = Math.cos(ps.angles[i]) * ps.rels[i] * R;
        arr[i * 3] = x;
        arr[i * 3 + 1] = islandHeight(x, z, R, seed) + ps.lifts[i];
        arr[i * 3 + 2] = z;
      }
      attr.needsUpdate = true;
    }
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
    rebuildProps();                   // props keep clear of the new tree slots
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
  let lastFrameT = 0;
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
    const nowT = performance.now() / 1000;
    const elapsed = lastFrameT > 0 ? Math.min(nowT - lastFrameT, 0.12) : 0.016;
    lastFrameT = nowT;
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
      reanchorProps();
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
    if (animateIdle) tuftMat.uniforms.uTime.value = time;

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
  rebuildProps();
  resize();
  wasHome = atHome();

  // ── api
  return {
    setTrees(trees, radiusNext) {
      radiusTarget = clamp(radiusNext, MIN_RADIUS, 60);
      refreshHome();
      // snow spawned inside the starter island's span; re-scatter flakes that
      // would now fall inside a bigger island's footprint
      if (snow) {
        const span = radiusTarget * 1.3;
        const pos = snow.geometry.getAttribute("position") as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          if (Math.abs(arr[i]) > span || Math.abs(arr[i + 2]) > span) {
            arr[i] = (Math.random() - 0.5) * 2 * span;
            arr[i + 2] = (Math.random() - 0.5) * 2 * span;
          }
        }
        pos.needsUpdate = true;
      }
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
      tableShadow.geometry.dispose();
      compass.geometry.dispose();
      shadowTex.dispose();
      compassTex.dispose();
      sproutTex.dispose();
      clearProps();
      tuftBase.dispose(); rockBase.dispose(); pebbleBase.dispose(); flowerBase.dispose();
      tuftMat.dispose(); rockMat.dispose(); pebbleMat.dispose(); flowerMat.dispose();
      flowerTex.dispose();
      for (const tex of textureCache.values()) tex.dispose();
      textureCache.clear();
      renderer.dispose();
    },
  };
}
