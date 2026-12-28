"use client";

/**
 * Focus Room 3D — isometric living room where each participant is a ball
 * wearing their profile picture with eyes.
 *
 * Visual layer only: renders `participants`, never touches room logic,
 * timer sync, rewards or presence.
 *
 * Adapted from the "Isometric Living Room" + "ball" references (three.js).
 * Credit: original authors of the reference scenes; EnergyOS changes:
 * container-sized canvas, scoped styles, dispose lifecycle, reduced-motion,
 * avatar spheres with photo textures, overlay fullscreen, day-default.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";
import { api } from "@/lib/api-client";
import { useTheme } from "@/lib/theme-provider";

export interface FocusRoom3DParticipant {
  id: string | number;
  profileId: string;
  displayName: string | null;
  photoUrl: string | null;
  sessionStatus: string;
  selectedEnergyType?: string | null;
}

interface Props {
  roomId: number;
  participants: FocusRoom3DParticipant[];
  onUnavailable?: () => void;
}

interface MemberProfileDetail {
  displayName: string;
  username: string | null;
  photoUrl: string | null;
}

const MAX_USERS = 8;
/* Avatar diameter in world units — ~25% smaller than the old Ø1.0 ball. */
const AVATAR_SIZE = 0.75;
/* Discrete zoom levels: camera.zoom per level (1/4 … 4/4). */
const ZOOM_LEVELS = [1.0, 1.4, 1.8, 2.3] as const;

interface AvatarSpot { x: number; y: number; z: number }
/* 8 fixed spots — y = surface the character stands/sits on.
 * Sofa ×3 (seat top ≈0.85), rug floor, desk chair, desk side floor ×3. */
const SPOTS: AvatarSpot[] = [
  { x: -2.4, y: 0.85, z: 2.6 }, { x: -0.9, y: 0.85, z: 2.75 }, { x: 0.7, y: 0.85, z: 2.6 },
  { x: -0.9, y: 0.07, z: 1.0 },
  { x: 3.35, y: 0.85, z: -2.85 },
  { x: 1.7, y: 0.07, z: -3.3 }, { x: 2.7, y: 0.07, z: -3.4 }, { x: 3.7, y: 0.07, z: -3.2 },
];

const C = {
  wallCream: "#f3ede4",
  wallOuter: "#faf7f2",
  floorOak: "#e5cfa8",
  oakLight: "#e0c294",
  oakMid: "#d2b184",
  cream: "#f2ead9",
  offWhite: "#f7f3ec",
  linen: "#ece4d3",
  sage: "#a8b394",
  leaf: "#5d7a52",
  leafDark: "#47603f",
  charcoal: "#2b2b2b",
  black: "#171717",
  terracotta: "#cf9b6a",
  pot: "#e9e2d4",
  potGrey: "#d8d3c8",
};

const BALL_COLORS = ["#8b5cf6", "#3b82f6", "#22d3ee", "#a78bfa", "#f472b6", "#34d399", "#fbbf24", "#fb7185"];
const hashColor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return BALL_COLORS[h % BALL_COLORS.length];
};
const energyColor = (t?: string | null): string =>
  ({ flame: "#f97316", water: "#38bdf8", leaf: "#4ade80", star: "#facc15", bolt: "#a78bfa", moon: "#818cf8" } as Record<string, string>)[t ?? ""] ?? "#22d3ee";

/* ---------- avatar sprite canvases ----------
 * Each participant is a camera-facing THREE.Sprite (perfect circle).
 * The body texture bakes: cover-cropped photo (object-fit: cover), thin
 * black outline, top-left highlight, lower-edge shading — the "3D" feel.
 * Eyes are a second sprite using /focus-room/eyes.png so they can blink. */
const AVATAR_TEX = 256;
const avatarCanvasCache = new Map<string, Promise<HTMLCanvasElement>>();
let eyesCanvasPromise: Promise<HTMLCanvasElement | null> | null = null;

function initialsOf(name: string | null) {
  return (name ?? "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
}

/** Loads /focus-room/eyes.png, keys out a white background if needed, and
 * returns the trimmed eye shapes on transparency. */
function loadEyesCanvas(): Promise<HTMLCanvasElement | null> {
  if (!eyesCanvasPromise) {
    eyesCanvasPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const cv = document.createElement("canvas");
          cv.width = img.naturalWidth; cv.height = img.naturalHeight;
          const g = cv.getContext("2d", { willReadFrequently: true })!;
          g.drawImage(img, 0, 0);
          const { data, width, height } = g.getImageData(0, 0, cv.width, cv.height);
          // Fully opaque source → probably a white-background PNG: flood-fill
          // white-ish pixels connected to the border to transparency, keeping
          // enclosed white interiors (the eyes themselves) untouched.
          let allOpaque = true;
          for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { allOpaque = false; break; }
          if (allOpaque) {
            const isWhite = (i: number) => data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235;
            const seen = new Uint8Array(width * height);
            const queue: number[] = [];
            const push = (x: number, y: number) => { const idx = y * width + x; if (!seen[idx] && isWhite(idx * 4)) { seen[idx] = 1; queue.push(idx); } };
            for (let x = 0; x < width; x++) { push(x, 0); push(x, height - 1); }
            for (let y = 0; y < height; y++) { push(0, y); push(width - 1, y); }
            while (queue.length) {
              const idx = queue.pop()!;
              data[idx * 4 + 3] = 0;
              const x = idx % width, y = (idx / width) | 0;
              if (x > 0) push(x - 1, y); if (x < width - 1) push(x + 1, y);
              if (y > 0) push(x, y - 1); if (y < height - 1) push(x, y + 1);
            }
            g.putImageData(new ImageData(data, width, height), 0, 0);
          }
          // Re-read (post keying) and trim transparent padding.
          const d2 = g.getImageData(0, 0, cv.width, cv.height);
          const dd = d2.data;
          let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (dd[(y * width + x) * 4 + 3] > 8) {
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX < 0) { resolve(null); return; }
          const pad = 6;
          minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
          maxX = Math.min(cv.width, maxX + pad); maxY = Math.min(cv.height, maxY + pad);
          const out = document.createElement("canvas");
          out.width = maxX - minX; out.height = maxY - minY;
          out.getContext("2d")!.drawImage(cv, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
          resolve(out);
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = "/focus-room/eyes.png";
    });
  }
  return eyesCanvasPromise;
}

/** Composites the trimmed eyes into a square atlas matching the avatar
 * texture layout: ~65% of the circle width, centred horizontally, sitting
 * in the upper half — ready to be used as a same-size sprite overlay. */
function eyesAtlasCanvas(eyes: HTMLCanvasElement): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = AVATAR_TEX; cv.height = AVATAR_TEX;
  const g = cv.getContext("2d")!;
  const targetW = AVATAR_TEX * 0.65;
  const scale = targetW / eyes.width;
  const w = eyes.width * scale, h = eyes.height * scale;
  g.drawImage(eyes, (AVATAR_TEX - w) / 2, AVATAR_TEX * 0.30 - h / 2, w, h);
  return cv;
}

/** Paints photo/initials + shading + outline into a 256² canvas. */
function paintAvatarCanvas(cv: HTMLCanvasElement, img: HTMLImageElement | null, initials: string, bg: string) {
  const g = cv.getContext("2d")!;
  const R = AVATAR_TEX / 2;
  g.save();
  g.beginPath(); g.arc(R, R, R - 4, 0, Math.PI * 2); g.clip();
  if (img) {
    // object-fit: cover — center-crop to square, never stretch
    const s = Math.max(AVATAR_TEX / img.width, AVATAR_TEX / img.height);
    const sw = AVATAR_TEX / s, sh = AVATAR_TEX / s;
    g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, AVATAR_TEX, AVATAR_TEX);
  } else {
    g.fillStyle = bg; g.fillRect(0, 0, AVATAR_TEX, AVATAR_TEX);
    const grad = g.createRadialGradient(R * 0.7, R * 0.65, 10, R, R, R * 1.4);
    grad.addColorStop(0, "rgba(255,255,255,0.20)"); grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, AVATAR_TEX, AVATAR_TEX);
    g.fillStyle = "#ffffff";
    g.font = `bold ${AVATAR_TEX * 0.4}px system-ui, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = 10;
    g.fillText(initials.slice(0, 2).toUpperCase() || "?", R, R + AVATAR_TEX * 0.02);
  }
  // lower-edge shading (fake sphere depth)
  const shade = g.createLinearGradient(0, AVATAR_TEX * 0.45, 0, AVATAR_TEX);
  shade.addColorStop(0, "rgba(8,6,18,0)");
  shade.addColorStop(1, "rgba(8,6,18,0.30)");
  g.fillStyle = shade; g.fillRect(0, 0, AVATAR_TEX, AVATAR_TEX);
  // top-left highlight
  const hi = g.createRadialGradient(R * 0.62, R * 0.4, 8, R * 0.62, R * 0.4, R * 1.1);
  hi.addColorStop(0, "rgba(255,255,255,0.38)"); hi.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = hi; g.fillRect(0, 0, AVATAR_TEX, AVATAR_TEX);
  g.restore();
  // thin dark outline
  g.beginPath(); g.arc(R, R, R - 5, 0, Math.PI * 2);
  g.lineWidth = 7; g.strokeStyle = "rgba(15,12,25,0.95)"; g.stroke();
}

function makeAvatarCanvas(url: string | null, initials: string, bg: string): Promise<HTMLCanvasElement> {
  const key = `${url ?? ""}|${initials}|${bg}`;
  const hit = avatarCanvasCache.get(key);
  if (hit) return hit;
  const p = new Promise<HTMLCanvasElement>((resolve) => {
    const cv = document.createElement("canvas");
    cv.width = AVATAR_TEX; cv.height = AVATAR_TEX;
    const finish = (img: HTMLImageElement | null) => {
      try { paintAvatarCanvas(cv, img, initials, bg); } catch { paintAvatarCanvas(cv, null, initials, bg); }
      resolve(cv);
    };
    if (!url) { finish(null); return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
  avatarCanvasCache.set(key, p);
  return p;
}

function labelCanvas(name: string): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 56;
  const g = cv.getContext("2d")!;
  g.font = "600 26px system-ui, sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = "rgba(0,0,0,.65)"; g.shadowBlur = 8;
  g.fillStyle = "#ffffff";
  g.fillText(name.slice(0, 16), 128, 30);
  return cv;
}

export function FocusRoom3D({ roomId, participants, onUnavailable }: Props) {
  const { theme } = useTheme();
  const [systemTheme, setSystemTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  );
  const globalNight = (theme === "system" ? systemTheme : theme) === "dark";
  const lightingSource = `${theme}:${globalNight ? "night" : "day"}`;
  const hostRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const fsLayerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [lightingSelection, setLightingSelection] = useState({ source: lightingSource, night: globalNight });
  if (lightingSelection.source !== lightingSource) {
    setLightingSelection({ source: lightingSource, night: globalNight });
  }
  const night = lightingSelection.night;
  const [accent, setAccent] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [balloonId, setBalloonId] = useState<string | null>(null);
  const [memberDetails, setMemberDetails] = useState<Record<string, MemberProfileDetail>>({});
  const balloonRef = useRef<HTMLDivElement>(null);
  const balloonBodyRef = useRef<HTMLDivElement>(null);
  const balloonSizeRef = useRef({ w: 0, h: 0 });
  const balloonIdRef = useRef<string | null>(null);
  const apiRef = useRef<{
    setNight(v: boolean): void; setAccent(v: boolean): void;
    setAutoRotate(v: boolean): void; setLevel(n: number): void; zoomBy(d: number): void;
    resetView(): void;
  } | null>(null);
  const participantsRef = useRef(participants);
  const nightRef = useRef(night);
  const accentRef = useRef(accent);
  const autoRef = useRef(autoRotate);
  const reducedRef = useRef(false);

  useEffect(() => {
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemTheme(media.matches ? "dark" : "light");
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [theme]);

  useEffect(() => {
    participantsRef.current = participants;
    nightRef.current = night;
    accentRef.current = accent;
    autoRef.current = autoRotate;
  }, [participants, night, accent, autoRotate]);

  useEffect(() => {
    reducedRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  // Exit overlay-fullscreen on Esc
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFullscreen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  // Move the host node (canvas + WebGL context survive) into the body-level
  // fullscreen layer. Plain DOM move — React keeps managing its children.
  useEffect(() => {
    if (!fullscreen) return;
    const host = hostRef.current;
    const layer = fsLayerRef.current;
    const card = cardRef.current;
    if (!host || !layer || !card) return;
    layer.appendChild(host);
    return () => {
      if (host.parentElement !== card) card.appendChild(host);
    };
  }, [fullscreen]);

  useEffect(() => {
    balloonIdRef.current = balloonId;
  }, [balloonId]);

  // Close balloon on Esc
  useEffect(() => {
    if (!balloonId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setBalloonId(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [balloonId]);

  // Fetch member profile detail when the balloon opens (cached per profile).
  useEffect(() => {
    if (!balloonId || memberDetails[balloonId]) return;
    let cancelled = false;
    api.getFocusRoomMemberProfile(roomId, balloonId)
      .then((res) => { if (!cancelled) setMemberDetails((m) => ({ ...m, [balloonId]: res.profile })); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [balloonId, memberDetails, roomId]);

  // Close the balloon if that participant leaves or disappears.
  useEffect(() => {
    if (!balloonId) return;
    const p = participants.find((x) => x.profileId === balloonId);
    if (!p || p.sessionStatus === "left") queueMicrotask(() => setBalloonId(null));
  }, [participants, balloonId]);

  // Measure the balloon box (content size varies) for tail-tip positioning.
  useEffect(() => {
    if (!balloonId) return;
    const measure = () => {
      const body = balloonBodyRef.current;
      if (!body || !hostRef.current) return;
      body.style.width = `${Math.min(200, hostRef.current.clientWidth - 16)}px`;
      balloonSizeRef.current = { w: body.offsetWidth, h: body.offsetHeight };
    };
    measure();
    const t1 = setTimeout(measure, 80);
    const t2 = setTimeout(measure, 400); // after banner image loads
    window.addEventListener("resize", measure);
    return () => { clearTimeout(t1); clearTimeout(t2); window.removeEventListener("resize", measure); };
  }, [balloonId, memberDetails]);

  // Lock page scroll while the room is fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [fullscreen]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || failed) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    } catch {
      queueMicrotask(() => { setFailed(true); onUnavailable?.(); });
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#fdfcfa");

    const FRUSTUM = 10;
    let aspect = 1;
    const camera = new THREE.OrthographicCamera(-FRUSTUM, FRUSTUM, FRUSTUM, -FRUSTUM, 0.1, 100);
    camera.position.set(14, 11.5, 14);
    camera.lookAt(0, 1.4, 0);

    const room = new THREE.Group();
    scene.add(room);

    /* ---------- materials (faithful to the reference palette) ---------- */
    const disposables: Array<{ dispose(): void }> = [];
    const track = <T extends { dispose(): void }>(d: T): T => { disposables.push(d); return d; };
    const M = (color: string, roughness = 0.85, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      track(new THREE.MeshStandardMaterial({ color, roughness, ...extra }));
    const matWall = M(C.wallCream, 0.95);
    const matFloor = M(C.floorOak, 0.62);
    const matWood = M(C.oakLight, 0.6);
    const matWoodMid = M(C.oakMid, 0.62);
    const matWhite = M(C.offWhite, 0.8);
    const matLinen = M(C.linen, 1.0);
    const matSage = M(C.sage, 0.95);
    const matLeaf = M(C.leaf, 0.9, { side: THREE.DoubleSide });
    const matLeafDark = M(C.leafDark, 0.9, { side: THREE.DoubleSide });
    const matBlack = M(C.black, 0.55);
    const matCharcoal = M(C.charcoal, 0.5);
    const matPot = M(C.pot, 0.9);
    const matPotGrey = M(C.potGrey, 0.9);
    const matSofa = M("#efe7d6", 0.98);
    const matSofaPad = M("#f4ecdc", 1);

    function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
      const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
      return m;
    }
    function cyl(rt: number, rb: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 24) {
      const m = new THREE.Mesh(track(new THREE.CylinderGeometry(rt, rb, h, seg)), mat);
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
      return m;
    }
    function rbox(w: number, h: number, d: number, _r: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
      const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
      void _r;
      return m;
    }
    function leafGeo(len: number, wid: number) {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.quadraticCurveTo(wid, len * 0.35, 0, len);
      s.quadraticCurveTo(-wid, len * 0.35, 0, 0);
      return track(new THREE.ShapeGeometry(s, 8));
    }
    function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      draw(cv.getContext("2d")!, w, h);
      const t = track(new THREE.CanvasTexture(cv));
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }
    function smallPlant(scale = 1, potMat: THREE.Material = matPot) {
      const g = new THREE.Group();
      g.add(cyl(0.11 * scale, 0.085 * scale, 0.16 * scale, potMat, 0, 0.08 * scale, 0));
      for (let i = 0; i < 5; i++) {
        const leaf = new THREE.Mesh(leafGeo(0.22 * scale, 0.055 * scale), i % 2 ? matLeaf : matLeafDark);
        const a = i * 1.256;
        leaf.position.set(Math.cos(a) * 0.03, 0.15 * scale, Math.sin(a) * 0.03);
        leaf.rotation.set(Math.sin(a) * 0.5, -a, -Math.cos(a) * 0.5);
        g.add(leaf);
      }
      return g;
    }
    /* ---------- palm tree (left floor, beside the sofa) ---------- */
    function frondGeo(len: number, wid: number) {
      // Bent, tapered plane: rises from the crown then arches outward and down.
      const g = track(new THREE.PlaneGeometry(wid, len, 4, 12));
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i) + len / 2) / len; // 0 base → 1 tip
        pos.setX(i, pos.getX(i) * (1 - t * 0.88));
        pos.setY(i, -len / 2 + len * (t - 0.78 * t * t));
        pos.setZ(i, len * 0.7 * t * t + Math.abs(pos.getX(i)) * 0.4);
      }
      g.computeVertexNormals();
      return g;
    }
    function palmTree() {
      const p = new THREE.Group();
      p.add(cyl(0.4, 0.33, 0.6, matPotGrey, 0, 0.3, 0));
      p.add(cyl(0.36, 0.36, 0.05, M("#4a3d2f", 1), 0, 0.58, 0));
      // Slightly curved trunk: stacked low-poly segments along a quadratic curve.
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0.6, 0),
        new THREE.Vector3(0.24, 1.6, 0.08),
        new THREE.Vector3(0.1, 2.35, -0.12),
      );
      const trunkMat = M("#8a6b4d", 0.9);
      const up = new THREE.Vector3(0, 1, 0);
      const SEGS = 7;
      for (let i = 0; i < SEGS; i++) {
        const a = curve.getPoint(i / SEGS), b = curve.getPoint((i + 1) / SEGS);
        const seg = cyl(0.055 - i * 0.004, 0.065 - i * 0.004, a.distanceTo(b) * 1.12, trunkMat, 0, 0, 0, 7);
        seg.position.copy(a).lerp(b, 0.5);
        seg.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
        p.add(seg);
      }
      const crown = curve.getPoint(1);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + 0.35;
        const frond = new THREE.Mesh(frondGeo(1.15 + (i % 3) * 0.12, 0.36), i % 2 ? matLeaf : matLeafDark);
        frond.position.copy(crown);
        frond.rotation.order = "YXZ";
        frond.rotation.y = ang;
        frond.rotation.x = -0.18 - (i % 3) * 0.1; // gentle upward bias before the droop
        p.add(frond);
      }
      return p;
    }

    /* ---------- shell ---------- */
    const HALF = 5, WALL_H = 6, WALL_T = 0.26, FLOOR_Y = 0.07;
    room.add(box(10.7, 0.55, 10.7, M(C.wallOuter, 0.9), 0, -0.275, 0));

    const contact = new THREE.Mesh(
      track(new THREE.PlaneGeometry(19, 19)),
      track(new THREE.MeshBasicMaterial({
        map: canvasTex(512, 512, (g, w, h) => {
          const rad = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w / 2);
          rad.addColorStop(0, "rgba(60,52,40,0.20)");
          rad.addColorStop(0.6, "rgba(60,52,40,0.07)");
          rad.addColorStop(1, "rgba(60,52,40,0)");
          g.fillStyle = rad; g.fillRect(0, 0, w, h);
        }),
        transparent: true, depthWrite: false,
      }))
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = -0.56;
    scene.add(contact);

    const floorTex = canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = C.floorOak; g.fillRect(0, 0, w, h);
      const plank = w / 8;
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? "rgba(160,120,70,0.06)" : "rgba(255,255,255,0.05)";
        g.fillRect(i * plank, 0, plank, h);
        g.fillStyle = "rgba(120,90,55,0.20)";
        g.fillRect(i * plank, 0, 2, h);
        for (let j = 0; j < 3; j++) g.fillRect(i * plank, (i * 137 + j * 353) % h, plank, 2);
      }
    });
    matFloor.map = floorTex;
    room.add(box(10, 0.14, 10, matFloor, 0, 0, 0));

    room.add(box(10 + WALL_T * 2, WALL_H, WALL_T, matWall, 0, WALL_H / 2, -HALF - WALL_T / 2));
    const LX = -HALF - WALL_T / 2;
    room.add(box(WALL_T, 1.0, 10 + WALL_T * 2, matWall, LX, 0.5, 0));
    room.add(box(WALL_T, WALL_H - 4.9, 10 + WALL_T * 2, matWall, LX, (WALL_H + 4.9) / 2, 0));
    room.add(box(WALL_T, 3.9, (10 + WALL_T * 2) / 2 - 3.6, matWall, LX, 2.95, (-HALF - WALL_T - 3.6) / 2));
    room.add(box(WALL_T, 3.9, HALF + WALL_T - 0.2, matWall, LX, 2.95, (0.2 + HALF + WALL_T) / 2));
    const BZ = -HALF + 0.001;

    /* ---------- window ---------- */
    const WZ0 = -3.6, WZ1 = 0.2, WY0 = 1.0, WY1 = 4.9;
    const wW = WZ1 - WZ0, wH = WY1 - WY0, wcz = (WZ0 + WZ1) / 2, wcy = (WY0 + WY1) / 2, FR = 0.09;
    const win = new THREE.Group();
    win.add(box(0.12, wH, FR, matBlack, -HALF + 0.02, wcy, WZ0 + FR / 2));
    win.add(box(0.12, wH, FR, matBlack, -HALF + 0.02, wcy, WZ1 - FR / 2));
    win.add(box(0.12, FR, wW, matBlack, -HALF + 0.02, WY0 + FR / 2, wcz));
    win.add(box(0.12, FR, wW, matBlack, -HALF + 0.02, WY1 - FR / 2, wcz));
    win.add(box(0.1, wH - FR * 2, 0.06, matBlack, -HALF + 0.02, wcy, wcz));
    win.add(box(0.1, 0.06, wW - FR * 2, matBlack, -HALF + 0.02, wcy, wcz));
    const glassMat = track(new THREE.MeshStandardMaterial({ color: "#dfe9e4", roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.14 }));
    const glass = new THREE.Mesh(track(new THREE.PlaneGeometry(wW - 0.1, wH - 0.1)), glassMat);
    glass.rotation.y = Math.PI / 2;
    glass.position.set(-HALF + 0.02, wcy, wcz);
    win.add(glass);
    const viewTex = canvasTex(512, 512, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#f4f7ef"); sky.addColorStop(1, "#e2ecda");
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) {
        const x = Math.random() * w, y = h * 0.25 + Math.random() * h * 0.75;
        const r = 25 + Math.random() * 55;
        g.fillStyle = `rgba(${(110 + Math.random() * 40) | 0},${(140 + Math.random() * 40) | 0},${(95 + Math.random() * 30) | 0},0.28)`;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    });
    const backdropMat = track(new THREE.MeshBasicMaterial({ map: viewTex, side: THREE.DoubleSide }));
    const backdrop = new THREE.Mesh(track(new THREE.PlaneGeometry(wW + 0.7, wH + 0.7)), backdropMat);
    backdrop.rotation.y = Math.PI / 2;
    backdrop.position.set(-HALF - WALL_T - 0.25, wcy, wcz);
    win.add(backdrop);
    room.add(win);
    const rod = cyl(0.035, 0.035, wW + 1.5, matBlack, -HALF + 0.28, WY1 + 0.35, wcz);
    rod.rotation.x = Math.PI / 2; room.add(rod);
    const curtainMat = track(new THREE.MeshStandardMaterial({ color: "#fbf9f4", roughness: 1, side: THREE.DoubleSide }));
    function curtain(zPos: number) {
      const g = track(new THREE.PlaneGeometry(1.0, 4.15, 26, 1));
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 12) * 0.09);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, curtainMat);
      m.rotation.y = Math.PI / 2;
      m.position.set(-HALF + 0.3, WY1 + 0.3 - 4.15 / 2, zPos);
      return m;
    }
    room.add(curtain(WZ0 - 0.35), curtain(WZ1 + 0.35));

    /* ---------- palm tree (left floor) ---------- */
    const palm = palmTree(); palm.position.set(-3.85, FLOOR_Y, 2.4); room.add(palm);

    /* ---------- TV wall ---------- */
    const tv = new THREE.Group();
    tv.add(rbox(2.7, 1.55, 0.09, 0.03, matBlack, 0, 0, 0));
    const tvTexture = track(new THREE.TextureLoader().load("/banners/1.png"));
    tvTexture.colorSpace = THREE.SRGBColorSpace;
    tvTexture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const tvScreenMaterial = track(new THREE.MeshBasicMaterial({ map: tvTexture, toneMapped: false }));
    const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(2.55, 2.55 / (1672 / 941))), tvScreenMaterial);
    screen.position.z = 0.055; tv.add(screen);
    tv.position.set(-0.9, 3.05, BZ + 0.08); room.add(tv);
    // A single non-shadow-casting point light gives the emissive screen a
    // physically plausible, distance-falloff contribution in the room.
    const tvLight = new THREE.PointLight("#d9eaff", 0, 5.8, 2);
    tvLight.position.set(-0.9, 3.05, BZ + 0.42);
    room.add(tvLight);

    const cab = new THREE.Group();
    cab.add(rbox(4.5, 0.6, 0.85, 0.04, matWhite, 0, 0, 0));
    for (let i = 0; i < 3; i++) cab.add(box(1.38, 0.5, 0.03, matWood, -1.48 + i * 1.48, 0, 0.435));
    const ledMat1 = track(new THREE.MeshBasicMaterial({ color: "#ffd9a0" }));
    cab.add(box(4.2, 0.03, 0.05, ledMat1, 0, -0.315, 0.3));
    const ledLight1 = new THREE.PointLight("#ffc37a", 1.6, 3.2, 2);
    ledLight1.position.set(0, -0.5, 0.5); cab.add(ledLight1);
    cab.position.set(-0.9, 1.0, BZ + 0.45); room.add(cab);
    room.add(rbox(1.5, 0.11, 0.14, 0.05, matCharcoal, -0.9, 1.37, BZ + 0.5));
    const cabPlant = smallPlant(1.4); cabPlant.position.set(0.9, 1.31, BZ + 0.45); room.add(cabPlant);

    /* ---------- shelf ---------- */
    const artTex = canvasTex(256, 320, (g, w, h) => {
      g.fillStyle = "#f6efe2"; g.fillRect(0, 0, w, h);
      g.fillStyle = C.terracotta;
      g.beginPath(); g.arc(w * 0.62, h * 0.3, 34, 0, Math.PI * 2); g.fill();
      g.strokeStyle = C.leaf; g.lineWidth = 6; g.lineCap = "round";
      g.beginPath(); g.moveTo(w * 0.45, h * 0.85); g.quadraticCurveTo(w * 0.5, h * 0.5, w * 0.42, h * 0.3); g.stroke();
      g.fillStyle = C.leaf;
      for (let i = 0; i < 5; i++) {
        const t = 0.35 + i * 0.1, x = w * (0.46 - i * 0.004), y = h * t, s = i % 2 ? 1 : -1;
        g.save(); g.translate(x, y); g.rotate(s * 0.9);
        g.beginPath(); g.ellipse(0, -16, 8, 20, 0, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    });
    const shelf = new THREE.Group();
    shelf.add(box(2.7, 0.07, 0.42, matWood, 0, 0, 0));
    const bookCols = ["#c9b99a", "#a8b394", "#e3d6bd", "#8f9f83", "#d9c6a5"];
    for (let i = 0; i < 5; i++) {
      const b = box(0.055, 0.42 - (i % 3) * 0.04, 0.3, M(bookCols[i], 0.9), 0.62 + i * 0.075, 0.24, 0);
      if (i === 4) b.rotation.z = -0.22;
      shelf.add(b);
    }
    shelf.add(cyl(0.05, 0.075, 0.24, matPot, 0.1, 0.155, 0));
    const sprig = new THREE.Mesh(leafGeo(0.2, 0.045), matLeaf);
    sprig.position.set(0.1, 0.27, 0); shelf.add(sprig);
    shelf.add(box(0.34, 0.42, 0.05, matWoodMid, -0.45, 0.245, 0));
    const tfArt = new THREE.Mesh(track(new THREE.PlaneGeometry(0.26, 0.34)), track(new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.95 })));
    tfArt.position.set(-0.45, 0.245, 0.03); shelf.add(tfArt);
    const hang = new THREE.Group();
    hang.add(cyl(0.1, 0.075, 0.15, matPot, 0, 0.075, 0));
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05;
      const vl = 0.45 + (i % 3) * 0.2;
      const vine = cyl(0.012, 0.012, vl, M("#5d7a52", 0.9), 0, 0, 0, 6);
      vine.position.set(Math.cos(a) * 0.09, 0.08 - vl / 2, Math.sin(a) * 0.06 + 0.03);
      vine.rotation.z = Math.cos(a) * 0.35;
      hang.add(vine);
      const l = new THREE.Mesh(leafGeo(0.14, 0.05), i % 2 ? matLeaf : matLeafDark);
      l.position.set(Math.cos(a) * 0.16, 0.08 - vl, Math.sin(a) * 0.06 + 0.03);
      l.rotation.set(0.4, a, Math.PI); hang.add(l);
    }
    hang.position.set(-1.05, 0.035, 0); shelf.add(hang);
    shelf.position.set(-1.0, 4.5, BZ + 0.24); room.add(shelf);

    /* ---------- slats + lamp ---------- */
    for (let i = 0; i < 7; i++) room.add(box(0.085, 5.3, 0.07, matWoodMid, 1.5 + i * 0.115, 2.72, BZ + 0.045));
    const lamp = new THREE.Group();
    lamp.add(cyl(0.16, 0.18, 0.03, matBlack, 0, 0.015, 0));
    lamp.add(cyl(0.02, 0.02, 3.1, matBlack, 0, 1.57, 0, 10));
    const shadeMat = track(new THREE.MeshStandardMaterial({ color: "#f6ead2", roughness: 0.9, emissive: "#ffcf8f", emissiveIntensity: 0.55, side: THREE.DoubleSide }));
    lamp.add(cyl(0.24, 0.28, 0.5, shadeMat, 0, 3.3, 0));
    const lampLight = new THREE.PointLight("#ffc98a", 3.2, 6.5, 2);
    lampLight.position.set(0, 3.15, 0); lamp.add(lampLight);
    lamp.position.set(1.85, FLOOR_Y, -3.75); room.add(lamp);

    /* ---------- desk ---------- */
    const desk = new THREE.Group();
    desk.add(rbox(2.6, 0.08, 1.0, 0.025, matWood, 0, 1.36, 0));
    desk.add(box(0.06, 1.32, 0.9, matWhite, -1.24, 0.66, 0));
    const du = new THREE.Group();
    du.add(rbox(0.62, 1.24, 0.88, 0.03, matWhite, 0, 0.62, 0));
    for (let i = 0; i < 3; i++) {
      du.add(box(0.5, 0.015, 0.03, matPotGrey, 0, 0.32 + i * 0.36, 0.45));
      du.add(box(0.56, 0.008, 0.02, M("#e2dccf", 1), 0, 0.14 + i * 0.36, 0.445));
    }
    du.position.set(0.95, 0, 0); desk.add(du);
    const ledMat2 = track(new THREE.MeshBasicMaterial({ color: "#ffd9a0" }));
    desk.add(box(2.3, 0.03, 0.05, ledMat2, -0.1, 1.3, 0.42));
    const ledLight2 = new THREE.PointLight("#ffc37a", 1.2, 2.8, 2);
    ledLight2.position.set(-0.1, 1.15, 0.55); desk.add(ledLight2);
    const wallTexScreen = canvasTex(512, 300, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#e9efe4"); sky.addColorStop(1, "#cfdcc6");
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      g.fillStyle = "#a9bd9c";
      g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.62);
      g.quadraticCurveTo(w * 0.3, h * 0.3, w * 0.55, h * 0.66);
      g.quadraticCurveTo(w * 0.75, h * 0.92, w, h * 0.6); g.lineTo(w, h); g.fill();
      g.fillStyle = "#8ba37c";
      g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.82);
      g.quadraticCurveTo(w * 0.4, h * 0.55, w, h * 0.85); g.lineTo(w, h); g.fill();
    });
    const mon = new THREE.Group();
    mon.add(cyl(0.16, 0.2, 0.03, matCharcoal, 0, 0.015, 0));
    mon.add(box(0.05, 0.34, 0.05, matCharcoal, 0, 0.2, -0.02));
    mon.add(rbox(1.5, 0.86, 0.05, 0.02, matCharcoal, 0, 0.78, 0));
    const monScreen = new THREE.Mesh(
      track(new THREE.PlaneGeometry(1.42, 0.78)),
      track(new THREE.MeshStandardMaterial({ map: wallTexScreen, roughness: 0.4, emissive: "#cdd8c3", emissiveMap: wallTexScreen, emissiveIntensity: 0.35 }))
    );
    monScreen.position.set(0, 0.78, 0.032); mon.add(monScreen);
    mon.position.set(-0.1, 1.4, -0.18); desk.add(mon);
    desk.add(rbox(0.72, 0.035, 0.24, 0.012, matWhite, -0.2, 1.42, 0.22));
    desk.add(rbox(0.09, 0.035, 0.14, 0.03, matWhite, 0.42, 1.42, 0.24));
    desk.add(cyl(0.055, 0.045, 0.11, M(C.terracotta, 0.8), 0.72, 1.46, 0.1));
    const deskPlant = smallPlant(1.0); deskPlant.position.set(-1.0, 1.4, -0.1); desk.add(deskPlant);
    desk.position.set(3.5, FLOOR_Y, -4.42); room.add(desk);
    const mini = new THREE.Group();
    mini.add(box(1.1, 0.05, 0.28, matWoodMid, 0, 0, 0));
    const mp1 = smallPlant(0.9); mp1.position.set(-0.3, 0.025, 0); mini.add(mp1);
    const mp2 = smallPlant(0.75, matPotGrey); mp2.position.set(0.25, 0.025, 0); mini.add(mp2);
    mini.position.set(2.9, 3.35, BZ + 0.16); room.add(mini);

    /* ---------- neon logo star ---------- */
    // Four-point star traced from the EnergyOS logo (image y is down → flipped).
    // Inner corners at indices 1 and 5 get a slight fillet like the original.
    const starShape = (() => {
      const pts: Array<[number, number]> = [
        [760, 155], [681, 440], [957, 491], [715, 541],
        [493, 831], [579, 548], [294, 498], [556, 441],
      ];
      const cx = 625.5, cy = 493, s = 1 / 663; // ~1.0 unit wide, centered
      const P = pts.map(([x, y]) => new THREE.Vector2((x - cx) * s, -(y - cy) * s));
      const at = (i: number) => P[(i + P.length) % P.length];
      const shape = new THREE.Shape();
      const R = 14 * s;
      for (let i = 0; i < P.length; i++) {
        const v = P[i];
        if (i === 0) { shape.moveTo(v.x, v.y); continue; }
        if (i === 1 || i === 5) {
          const prev = at(i - 1), next = at(i + 1);
          const dIn = v.clone().sub(prev).normalize();
          const dOut = next.clone().sub(v).normalize();
          shape.lineTo(v.x - dIn.x * R, v.y - dIn.y * R);
          shape.quadraticCurveTo(v.x, v.y, v.x + dOut.x * R, v.y + dOut.y * R);
        } else {
          shape.lineTo(v.x, v.y);
        }
      }
      shape.closePath();
      return shape;
    })();
    function neonStarTexture(top: string, bottom: string) {
      const cv = document.createElement("canvas");
      cv.width = 4; cv.height = 256;
      const g = cv.getContext("2d")!;
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, top); grad.addColorStop(1, bottom);
      g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
      const tex = track(new THREE.CanvasTexture(cv));
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.offset.set(0.5, 0.5); // shape UVs span ±0.5 → map to 0..1
      return tex;
    }
    const starGeo = track(new THREE.ExtrudeGeometry(starShape, { depth: 0.04, bevelEnabled: false }));
    const starMat = track(new THREE.MeshBasicMaterial({ map: neonStarTexture("#7dd3fc", "#2563eb"), color: "#ffffff" }));
    const starMesh = new THREE.Mesh(starGeo, starMat);
    starMesh.position.set(4.35, 3.55, BZ + 0.02);
    room.add(starMesh);
    const starGlow = new THREE.PointLight("#7dd3fc", 0.45, 2.4, 2);
    starGlow.position.set(4.35, 3.55, BZ + 0.3); room.add(starGlow);

    /* ---------- purple star on the left wall (replaces the rose painting) ---------- */
    const purpleMat = track(new THREE.MeshBasicMaterial({ map: neonStarTexture("#c084fc", "#7c3aed"), color: "#ffffff" }));
    const purpleStar = new THREE.Mesh(starGeo, purpleMat);
    purpleStar.rotation.y = Math.PI / 2; // extrude depth faces +x, into the room
    purpleStar.position.set(-HALF + 0.06, 3.35, 3.1);
    room.add(purpleStar);
    const purpleGlow = new THREE.PointLight("#a855f7", 0.45, 2.4, 2);
    purpleGlow.position.set(-HALF + 0.45, 3.35, 3.1); room.add(purpleGlow);

    /* ---------- chair ---------- */
    const chair = new THREE.Group();
    chair.add(rbox(0.62, 0.13, 0.58, 0.05, matSage, 0, 0.78, 0));
    const backRest = rbox(0.58, 0.78, 0.1, 0.05, matWhite, 0, 1.3, -0.3);
    backRest.rotation.x = -0.1; chair.add(backRest);
    const backPad = rbox(0.46, 0.55, 0.05, 0.04, matSage, 0, 1.32, -0.255);
    backPad.rotation.x = -0.1; chair.add(backPad);
    for (const s of [-1, 1]) {
      chair.add(box(0.05, 0.24, 0.05, matWhite, s * 0.33, 0.9, 0.02));
      chair.add(rbox(0.09, 0.04, 0.34, 0.018, matWhite, s * 0.33, 1.04, 0));
    }
    chair.add(cyl(0.035, 0.035, 0.5, matCharcoal, 0, 0.5, 0));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, armL = 0.34;
      const arm = box(armL, 0.045, 0.07, matWhite, (Math.cos(a) * armL) / 2, 0.13, (Math.sin(a) * armL) / 2);
      arm.rotation.y = -a; chair.add(arm);
      const cst = new THREE.Mesh(track(new THREE.SphereGeometry(0.05, 10, 10)), matCharcoal);
      cst.position.set(Math.cos(a) * armL, 0.06, Math.sin(a) * armL); chair.add(cst);
    }
    chair.position.set(3.35, FLOOR_Y, -2.85);
    chair.rotation.y = Math.PI + 0.35; room.add(chair);

    /* ---------- lounge ---------- */
    const rug = new THREE.Mesh(track(new THREE.CylinderGeometry(2.8, 2.8, 0.06, 28)), matLinen);
    rug.scale.z = 0.72; rug.position.set(-0.9, FLOOR_Y + 0.03, 0.9); rug.receiveShadow = true; room.add(rug);
    const sofa = new THREE.Group();
    sofa.add(rbox(3.3, 0.55, 1.5, 0.1, matSofa, 0, 0.34, 0));
    sofa.add(rbox(3.3, 0.72, 0.34, 0.12, matSofa, 0, 0.8, 0.62));
    for (const s of [-1, 1]) sofa.add(rbox(0.34, 0.62, 1.5, 0.11, matSofa, s * 1.52, 0.72, 0));
    for (const s of [-1, 1]) {
      sofa.add(rbox(1.34, 0.24, 1.1, 0.09, matSofaPad, s * 0.7, 0.68, -0.06));
      const bk = rbox(1.3, 0.62, 0.24, 0.1, matSofaPad, s * 0.7, 1.12, 0.5);
      bk.rotation.x = 0.09; sofa.add(bk);
    }
    const pil1 = rbox(0.5, 0.5, 0.16, 0.1, matSage, -1.15, 1.02, 0.38); pil1.rotation.z = 0.12; sofa.add(pil1);
    const pil2 = rbox(0.48, 0.48, 0.16, 0.1, M(C.terracotta, 0.95), 1.1, 1.0, 0.38); pil2.rotation.z = -0.15; sofa.add(pil2);
    sofa.position.set(-0.9, FLOOR_Y, 2.65); room.add(sofa);
    const table = new THREE.Group();
    table.add(rbox(1.9, 0.09, 0.95, 0.04, matWood, 0, 0.52, 0));
    table.add(box(0.08, 0.5, 0.8, matWood, -0.78, 0.25, 0));
    table.add(box(0.08, 0.5, 0.8, matWood, 0.78, 0.25, 0));
    const tPlant = smallPlant(1.5); tPlant.position.set(-0.35, 0.565, 0); table.add(tPlant);
    table.add(rbox(0.5, 0.05, 0.36, 0.015, matWhite, 0.42, 0.59, 0.08));
    table.add(rbox(0.44, 0.045, 0.32, 0.015, M("#d9cdb2", 0.95), 0.44, 0.635, 0.06));
    table.add(cyl(0.07, 0.05, 0.06, matPotGrey, 0.44, 0.69, 0.05));
    table.position.set(-0.9, FLOOR_Y, 0.15); room.add(table);

    /* ---------- lights ---------- */
    const hemi = new THREE.HemisphereLight("#fff8ee", "#e6dccd", 0.85); scene.add(hemi);
    const amb = new THREE.AmbientLight("#ffffff", 0.32); scene.add(amb);
    const sun = new THREE.DirectionalLight("#fff1de", 2.4);
    sun.position.set(-9, 11, 5); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -10; sun.shadow.camera.right = 10;
    sun.shadow.camera.top = 12; sun.shadow.camera.bottom = -6;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 40;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025;
    room.add(sun); room.add(sun.target);

    room.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    [glass, backdrop, screen, monScreen, contact].forEach((o) => { o.castShadow = false; });

    /* ---------- avatars ---------- */
    const avatarsGroup = new THREE.Group();
    room.add(avatarsGroup);
    /* ---------- avatars: camera-facing sprites (countryball style) ---------- */
    interface AvatarRig {
      group: THREE.Group;
      profileId: string;
      body: THREE.Sprite;
      bodyMat: THREE.SpriteMaterial;
      eyesMat: THREE.SpriteMaterial;
      labelMat: THREE.SpriteMaterial;
      eyes: THREE.Sprite;
      key: string;
      spot: number;
      popK: number;
      popTarget: number;
      nextBlink: number;
      blinkStart: number;
      blinking: boolean;
    }
    const rigs = new Map<string, AvatarRig>();
    const pickSprites: THREE.Sprite[] = [];
    const spotOwner = new Map<number, string>();
    // Camera up in world space: sprites are camera-facing, so offsets along
    // this axis keep each circle's bottom edge glued to its seat surface.
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    const centerOffset = camUp.clone().multiplyScalar(AVATAR_SIZE / 2);
    const labelOffset = camUp.clone().multiplyScalar(AVATAR_SIZE / 2 + 0.26);

    // Shared soft contact shadow under each character.
    const shadowTex = track(canvasTex(128, 128, (g, w, h) => {
      const rad = g.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2);
      rad.addColorStop(0, "rgba(15,10,25,0.30)");
      rad.addColorStop(0.7, "rgba(15,10,25,0.12)");
      rad.addColorStop(1, "rgba(15,10,25,0)");
      g.fillStyle = rad; g.fillRect(0, 0, w, h);
    }));
    const shadowGeo = track(new THREE.CircleGeometry(0.38, 24));
    const shadowMat = track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));

    // Shared countryball eyes texture (public/focus-room/eyes.png, trimmed).
    let eyesTex: THREE.CanvasTexture | null = null;
    void loadEyesCanvas().then((cv) => {
      if (!cv) return;
      eyesTex = track(new THREE.CanvasTexture(eyesAtlasCanvas(cv)));
      eyesTex.colorSpace = THREE.SRGBColorSpace;
      rigs.forEach((rig) => {
        if (!rig.eyesMat.map) { rig.eyesMat.map = eyesTex; rig.eyesMat.needsUpdate = true; }
      });
    });

    const ringGeo = track(new THREE.RingGeometry(0.30, 0.35, 40));
    const spriteBase = { transparent: true, depthTest: false, depthWrite: false } as const;

    function buildAvatar(p: FocusRoom3DParticipant, spotIdx: number): AvatarRig {
      const spot = SPOTS[spotIdx];
      const group = new THREE.Group();
      group.position.set(spot.x, spot.y, spot.z);

      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.02;
      shadow.renderOrder = 5;
      group.add(shadow);

      const ring = new THREE.Mesh(
        ringGeo,
        track(new THREE.MeshBasicMaterial({ color: energyColor(p.selectedEnergyType), ...spriteBase }))
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      ring.renderOrder = 18;
      group.add(ring);

      const color = hashColor(p.profileId);
      const bodyMat = track(new THREE.SpriteMaterial({ color, ...spriteBase }));
      const body = new THREE.Sprite(bodyMat);
      body.userData.profileId = p.profileId;
      body.scale.set(AVATAR_SIZE, AVATAR_SIZE, 1);
      body.position.copy(centerOffset);
      body.renderOrder = 20;
      group.add(body);
      pickSprites.push(body);

      const eyesMat = track(new THREE.SpriteMaterial({ ...spriteBase }));
      if (eyesTex) eyesMat.map = eyesTex;
      const eyes = new THREE.Sprite(eyesMat);
      eyes.scale.set(AVATAR_SIZE, AVATAR_SIZE, 1);
      eyes.position.copy(centerOffset);
      eyes.renderOrder = 21;
      group.add(eyes);

      const labelTex = track(new THREE.CanvasTexture(labelCanvas(p.displayName || "Anônimo")));
      labelTex.colorSpace = THREE.SRGBColorSpace;
      const labelMat = track(new THREE.SpriteMaterial({ map: labelTex, ...spriteBase }));
      const label = new THREE.Sprite(labelMat);
      label.scale.set(1.05, 0.24, 1);
      label.position.copy(labelOffset).addScaledVector(camUp, (spotIdx % 2) * 0.1);
      label.renderOrder = 22;
      group.add(label);

      avatarsGroup.add(group);
      const rig: AvatarRig = {
        group, profileId: p.profileId, body, bodyMat, eyesMat, labelMat, eyes,
        key: "", spot: spotIdx,
        popK: 1, popTarget: 1,
        nextBlink: performance.now() + 1500 + Math.random() * 3000,
        blinkStart: 0, blinking: false,
      };
      rig.key = `${p.photoUrl ?? ""}|${p.displayName ?? ""}|${color}|${p.sessionStatus}|${p.selectedEnergyType ?? ""}`;
      void makeAvatarCanvas(p.photoUrl, initialsOf(p.displayName), color).then((cv) => {
        if (!rigs.has(p.profileId)) return; // rig was removed meanwhile
        const tex = track(new THREE.CanvasTexture(cv));
        tex.colorSpace = THREE.SRGBColorSpace;
        bodyMat.map = tex;
        bodyMat.color.set("#ffffff");
        bodyMat.needsUpdate = true;
      });
      return rig;
    }

    const SHARED_MATS = new Set<THREE.Material>([shadowMat]);
    const SHARED_GEOS = new Set<THREE.BufferGeometry>([shadowGeo, ringGeo]);
    function disposeRig(rig: AvatarRig) {
      rig.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          if (mesh.geometry && !SHARED_GEOS.has(mesh.geometry)) mesh.geometry.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            if (SHARED_MATS.has(m)) return;
            (m as THREE.Material).dispose();
          });
        }
        if ((o as THREE.Sprite).isSprite) {
          const sp = o as THREE.Sprite;
          const pidx = pickSprites.indexOf(sp);
          if (pidx >= 0) pickSprites.splice(pidx, 1);
          const mat = sp.material as THREE.SpriteMaterial;
          if (mat.map && mat.map !== eyesTex) mat.map.dispose();
          mat.dispose();
        }
      });
    }

    function applyAvatarStatus(rig: AvatarRig, p: FocusRoom3DParticipant) {
      const left = p.sessionStatus === "left";
      const done = p.sessionStatus === "completed";
      const dim = left ? 0.45 : done ? 0.75 : 1;
      const gray = left || done;
      rig.bodyMat.color.set(gray ? "#8d86a0" : "#ffffff");
      rig.bodyMat.opacity = dim;
      rig.eyesMat.opacity = dim;
      rig.labelMat.opacity = left ? 0.4 : 1;
    }

    function syncAvatars() {
      const ps = participantsRef.current.slice(0, MAX_USERS);
      const present = new Set(ps.map((p) => p.profileId));
      for (const [spot, pid] of [...spotOwner.entries()]) {
        if (!present.has(pid)) spotOwner.delete(spot);
      }
      for (const p of ps) {
        let rig = rigs.get(p.profileId);
        const desiredKey = `${p.photoUrl ?? ""}|${p.displayName ?? ""}|${hashColor(p.profileId)}|${p.sessionStatus}|${p.selectedEnergyType ?? ""}`;
        if (!rig || rig.key !== desiredKey) {
          if (rig) {
            avatarsGroup.remove(rig.group);
            disposeRig(rig);
            rigs.delete(p.profileId);
            for (const [spot, owner] of [...spotOwner.entries()]) if (owner === p.profileId) spotOwner.delete(spot);
          }
          let spot = -1;
          for (let i = 0; i < MAX_USERS; i++) if (!spotOwner.has(i)) { spot = i; break; }
          if (spot === -1) continue;
          spotOwner.set(spot, p.profileId);
          rig = buildAvatar(p, spot);
          rigs.set(p.profileId, rig);
        }
        applyAvatarStatus(rig, p);
      }
      for (const [pid, rig] of [...rigs.entries()]) {
        if (!present.has(pid)) {
          avatarsGroup.remove(rig.group);
          disposeRig(rig);
          rigs.delete(pid);
          for (const [spot, owner] of [...spotOwner.entries()]) if (owner === pid) spotOwner.delete(spot);
        }
      }
    }
    syncAvatars();

    /* ---------- environment (day default; night optional) ---------- */
    const COL = {
      bgDay: new THREE.Color("#fdfcfa"), bgNight: new THREE.Color("#131217"),
      sunDay: new THREE.Color("#fff1de"), sunNight: new THREE.Color("#9fb0e8"),
      viewDay: new THREE.Color("#ffffff"), viewNight: new THREE.Color("#3a4463"),
      ledOn: new THREE.Color("#ffd9a0"), ledOff: new THREE.Color("#7a715f"),
      starOn: new THREE.Color("#ffffff"), starOff: new THREE.Color("#5b6478"),
    };
    const env = { t: nightRef.current ? 1 : 0, target: nightRef.current ? 1 : 0, accent: accentRef.current ? 1 : 0, accentTarget: accentRef.current ? 1 : 0 };
    const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
    function applyEnvironment() {
      const t = env.t, a = env.accent;
      (scene.background as THREE.Color).lerpColors(COL.bgDay, COL.bgNight, t);
      sun.color.lerpColors(COL.sunDay, COL.sunNight, t);
      sun.intensity = lerp(2.4, 0.22, t);
      hemi.intensity = lerp(0.85, 0.12, t);
      amb.intensity = lerp(0.32, 0.09, t);
      backdropMat.color.lerpColors(COL.viewDay, COL.viewNight, t);
      contact.material.opacity = 1 - t * 0.85;
      lampLight.intensity = lerp(3.2, 5.2, t) * a;
      shadeMat.emissiveIntensity = lerp(0.55, 1.3, t) * a;
      ledLight1.intensity = lerp(1.6, 2.9, t) * a;
      ledLight2.intensity = lerp(1.2, 2.4, t) * a;
      starGlow.intensity = lerp(0.45, 1.5, t) * a;
      purpleGlow.intensity = lerp(0.45, 1.5, t) * a;
      tvLight.intensity = lerp(0.32, 1.55, t);
      ledMat1.color.lerpColors(COL.ledOff, COL.ledOn, a);
      ledMat2.color.lerpColors(COL.ledOff, COL.ledOn, a);
      starMat.color.lerpColors(COL.starOff, COL.starOn, a);
      purpleMat.color.lerpColors(COL.starOff, COL.starOn, a);
      monScreen.material.emissiveIntensity = lerp(0.35, 0.85, t);
    }

    /* ---------- interaction ---------- */
    const state = {
      rot: 0, targetRot: 0, vel: 0, zoom: ZOOM_LEVELS[0] as number, targetZoom: ZOOM_LEVELS[0] as number,
      level: 1, wheelAcc: 0, pinchAcc: 0,
      dragging: false, lastX: 0, lastT: 0,
      pointers: new Map<number, { x: number; y: number }>(),
      pinchDist: 0,
      downX: 0, downY: 0, downT: 0, moved: false,
    };
    /* Jump to a zoom level (1–4); camera.zoom lerps smoothly toward it in tick. */
    function applyLevel(lvl: number) {
      const l = Math.min(ZOOM_LEVELS.length, Math.max(1, Math.round(lvl)));
      state.level = l;
      state.targetZoom = ZOOM_LEVELS[l - 1];
      setZoomLevel(l);
    }
    let raf = 0;
    let running = true;
    const reduced = () => reducedRef.current;

    /* ---------- avatar picking (click balloon / hover) ---------- */
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const pickAt = (clientX: number, clientY: number): string | null => {
      const rect = canvas.getBoundingClientRect();
      ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(pickSprites, false);
      return hits.length ? (hits[0].object.userData.profileId as string) : null;
    };
    let lastHoverPick = 0;
    let hoverId: string | null = null;

    const onPointerDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (state.pointers.size === 1) {
        state.dragging = true; state.lastX = e.clientX; state.lastT = performance.now(); state.vel = 0;
        state.downX = e.clientX; state.downY = e.clientY; state.downT = performance.now(); state.moved = false;
        canvas.classList.add("fr3d-dragging");
      } else if (state.pointers.size === 2) {
        const [a, b] = [...state.pointers.values()];
        state.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        state.dragging = false;
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!state.pointers.has(e.pointerId)) {
        // No buttons pressed → hover pick only.
        if (state.pointers.size === 0 && e.pointerType !== "touch") {
          const now = performance.now();
          if (now - lastHoverPick > 90) {
            lastHoverPick = now;
            const id = pickAt(e.clientX, e.clientY);
            if (id !== hoverId) {
              hoverId = id;
              canvas.style.cursor = id ? "pointer" : "grab";
            }
          }
        }
        return;
      }
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (state.pointers.size === 2) {
        const [a, b] = [...state.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (state.pinchDist > 0) {
          // One zoom level per ~20% cumulative pinch.
          state.pinchAcc += Math.log(d / state.pinchDist);
          if (state.pinchAcc > 0.2) { applyLevel(state.level + 1); state.pinchAcc = 0; }
          else if (state.pinchAcc < -0.2) { applyLevel(state.level - 1); state.pinchAcc = 0; }
        }
        state.pinchDist = d;
        return;
      }
      if (state.dragging) {
        const dx = e.clientX - state.lastX;
        if (Math.abs(e.clientX - state.downX) + Math.abs(e.clientY - state.downY) > 6) state.moved = true;
        const now = performance.now();
        const dt = Math.max(now - state.lastT, 1);
        state.targetRot += dx * 0.006;
        state.vel = ((dx * 0.006) / dt) * 16;
        state.lastX = e.clientX; state.lastT = now;
        return;
      }
      // Hover pick (throttled) — pointer cursor + pop on characters.
      const now = performance.now();
      if (now - lastHoverPick > 90) {
        lastHoverPick = now;
        const id = pickAt(e.clientX, e.clientY);
        if (id !== hoverId) {
          hoverId = id;
          canvas.style.cursor = id ? "pointer" : "grab";
        }
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      state.pointers.delete(e.pointerId);
      if (state.pointers.size < 2) { state.pinchDist = 0; state.pinchAcc = 0; }
      if (state.pointers.size === 0) {
        state.dragging = false;
        canvas.classList.remove("fr3d-dragging");
        // Click (not drag) → toggle the profile balloon; empty space closes.
        const wasClick = !state.moved && performance.now() - state.downT < 600;
        if (wasClick) {
          const id = pickAt(e.clientX, e.clientY);
          setBalloonId((prev) => (id ? (prev === id ? null : id) : null));
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return; // page scroll preserved
      e.preventDefault();
      // One level per ~60px (or ~2 notches in line mode) of accumulated delta.
      state.wheelAcc += e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      while (state.wheelAcc <= -60 && state.level < ZOOM_LEVELS.length) {
        applyLevel(state.level + 1); state.wheelAcc += 60;
      }
      while (state.wheelAcc >= 60 && state.level > 1) {
        applyLevel(state.level - 1); state.wheelAcc -= 60;
      }
      state.wheelAcc = Math.min(120, Math.max(-120, state.wheelAcc));
    };
    const resetView = () => {
      state.targetRot = Math.round(state.rot / (Math.PI * 2)) * Math.PI * 2;
      state.vel = 0;
      applyLevel(1);
    };
    const onDblClick = resetView;
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDblClick);

    /* ---------- resize ---------- */
    const ro = new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      aspect = w / h;
      camera.left = -FRUSTUM * aspect; camera.right = FRUSTUM * aspect;
      camera.updateProjectionMatrix();
    });
    ro.observe(host);
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    aspect = host.clientWidth / host.clientHeight;
    camera.left = -FRUSTUM * aspect; camera.right = FRUSTUM * aspect;
    camera.updateProjectionMatrix();

    /* ---------- api ---------- */
    apiRef.current = {
      setNight: (v) => { env.target = v ? 1 : 0; },
      setAccent: (v) => { env.accentTarget = v ? 1 : 0; },
      setAutoRotate: (v) => { autoRef.current = v; },
      setLevel: (n) => { applyLevel(n); },
      zoomBy: (d) => { applyLevel(state.level + d); },
      resetView,
    };

    /* ---------- visibility + context loss ---------- */
    const onVis = () => {
      running = !document.hidden;
      if (running) raf = requestAnimationFrame(tick);
    };
    const onCtxLost = (e: Event) => { e.preventDefault(); setFailed(true); onUnavailable?.(); };
    document.addEventListener("visibilitychange", onVis);
    canvas.addEventListener("webglcontextlost", onCtxLost);

    /* ---------- balloon positioning ----------
     * balloon.png tail tip sits at ~(140,212) of the 260×220 artwork.
     * px/py = screen position of the TOP of the character's circle; the tail
     * tip lands 8px above it. Preferred: above the head (pan to fit); flip
     * below only when there is genuinely no room above. */
    const TIP_X = 140 / 260, TIP_Y = 212 / 220;
    const positionBalloon = (px: number, py: number) => {
      const outer = balloonRef.current;
      const body = balloonBodyRef.current;
      if (!outer || !body) return;
      const { w, h } = balloonSizeRef.current;
      if (!w || !h) return;
      const hostW = host.clientWidth, hostH = host.clientHeight;
      const tipX = w * TIP_X, tipY = h * TIP_Y;
      let left = px - tipX;
      let top = py - 8 - tipY;
      let flip = false;
      if (top < 6) {
        // Last resort: flip below the character when it fits there.
        const flipTop = py + 8 - (h - tipY);
        if (flipTop + h <= hostH - 6) {
          flip = true;
          top = flipTop;
        } else {
          top = 6; // pan: stay above, clamp to the top edge
        }
      }
      if (!flip && top + h > hostH - 6) top = Math.max(6, hostH - 6 - h);
      left = Math.min(Math.max(left, 6), Math.max(6, hostW - 6 - w));
      outer.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      outer.style.visibility = "visible";
      body.classList.toggle("fr3d-balloon-flip", flip);
    };

    /* ---------- loop ---------- */
    const clock = { last: performance.now() };
    function tick() {
      raf = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min(now - clock.last, 100); clock.last = now;
      const k = reduced() ? 1 : 1;

      syncAvatars();

      if (autoRef.current && !state.dragging && !reduced()) state.targetRot += 0.0022 * (dt / 16.7);
      env.t += (env.target - env.t) * (reduced() ? 1 : 0.05);
      env.accent += (env.accentTarget - env.accent) * (reduced() ? 1 : 0.09);
      applyEnvironment();

      if (!state.dragging && Math.abs(state.vel) > 0.00005 && !reduced()) {
        state.targetRot += state.vel;
        state.vel *= 0.94;
      }
      state.rot += (state.targetRot - state.rot) * (reduced() ? 1 : 0.09) * k;
      state.zoom += (state.targetZoom - state.zoom) * (reduced() ? 1 : 0.11) * k;

      room.rotation.y = state.rot;
      // Sprites self-billboard — per-frame work: hover pop + blink + balloon.
      rigs.forEach((rig) => {
        rig.popTarget = rig.profileId === hoverId ? 1.14 : 1;
        rig.popK += (rig.popTarget - rig.popK) * 0.18;
        const s = AVATAR_SIZE * rig.popK;
        rig.body.scale.set(s, s, 1);
        rig.eyes.scale.x = s;
        let blinkY = 1;
        if (!reduced()) {
          if (!rig.blinking && now >= rig.nextBlink) {
            rig.blinking = true; rig.blinkStart = now;
            rig.nextBlink = now + 2400 + Math.random() * 3200;
          }
          if (rig.blinking) {
            const t = (now - rig.blinkStart) / 120; // ~120ms blink
            if (t >= 1) { rig.blinking = false; }
            else blinkY = 1 - 0.85 * Math.sin(Math.PI * t);
          }
        } else if (rig.blinking) { rig.blinking = false; }
        rig.eyes.scale.y = s * blinkY;
      });
      // Keep the open balloon glued to its character (rotates/zooms with it).
      const bid = balloonIdRef.current;
      if (bid) {
        const rig = rigs.get(bid);
        const outer = balloonRef.current;
        const body = balloonBodyRef.current;
        if (rig && outer && body) {
          camera.updateMatrixWorld();
          // Top edge of the character's circle, in world space.
          const v = rig.group.position.clone().addScaledVector(camUp, AVATAR_SIZE);
          v.project(camera);
          const px = (v.x * 0.5 + 0.5) * host!.clientWidth;
          const py = (1 - (v.y * 0.5 + 0.5)) * host!.clientHeight;
          positionBalloon(px, py);
        }
      }
      camera.zoom = state.zoom;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(tick);

    /* ---------- cleanup ---------- */
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("webglcontextlost", onCtxLost);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDblClick);
      apiRef.current = null;
      rigs.forEach(disposeRig);
      rigs.clear(); spotOwner.clear();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose?.();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => { (m as THREE.Material).dispose(); });
        }
      });
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  useEffect(() => {
    apiRef.current?.setNight(night);
    apiRef.current?.setAccent(accent);
    apiRef.current?.setAutoRotate(autoRotate);
  }, [night, accent, autoRotate]);

  if (failed) return null;

  const card = (
    <div ref={cardRef} className={`fr3d-card${fullscreen ? " fr3d-card--fs-open" : ""}`}>
      <div ref={hostRef} className="fr3d-host">
        <canvas ref={canvasRef} className="fr3d-canvas" />
        <div className="fr3d-hint">Arraste para girar · Ctrl+scroll para zoom</div>
        <div className="fr3d-controls">
          <button type="button" aria-label="Diminuir zoom" disabled={zoomLevel <= 1} onClick={() => apiRef.current?.zoomBy(-1)}>−</button>
          <button type="button" className="fr3d-zoom-level" aria-label={`Zoom level ${zoomLevel} of 4`} onClick={() => apiRef.current?.setLevel(1)}>{zoomLevel}/4</button>
          <button type="button" aria-label="Aumentar zoom" disabled={zoomLevel >= ZOOM_LEVELS.length} onClick={() => apiRef.current?.zoomBy(1)}>+</button>
          <button type="button" aria-label="Resetar visão" onClick={() => apiRef.current?.resetView()}>⟲</button>
          <button
            type="button"
            aria-label={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
            onClick={() => setFullscreen((v) => !v)}
          >
            {fullscreen ? "⤡" : "⤢"}
          </button>
          <button type="button" aria-label="Configurações" aria-expanded={panelOpen} onClick={() => setPanelOpen((v) => !v)}>⚙</button>
        </div>
        {panelOpen && (
          <div className="fr3d-panel">
            <div className="fr3d-row">
              <span>Iluminação</span>
              <span className="fr3d-seg">
                <button type="button" className={!night ? "on" : ""} onClick={() => setLightingSelection({ source: lightingSource, night: false })}>Dia</button>
                <button type="button" className={night ? "on" : ""} onClick={() => setLightingSelection({ source: lightingSource, night: true })}>Noite</button>
              </span>
            </div>
            <div className="fr3d-row">
              <span>Luzes de destaque</span>
              <button type="button" className={`fr3d-toggle${accent ? " on" : ""}`} aria-pressed={accent} onClick={() => setAccent((v) => !v)} />
            </div>
            <div className="fr3d-row">
              <span>Rotação automática</span>
              <button type="button" className={`fr3d-toggle${autoRotate ? " on" : ""}`} aria-pressed={autoRotate} onClick={() => setAutoRotate((v) => !v)} />
            </div>
          </div>
        )}
        {balloonId && (() => {
          const bp = participants.find((x) => x.profileId === balloonId);
          const bd = memberDetails[balloonId];
          const bname = bd?.displayName || bp?.displayName || "Participante";
          const bphoto = bd?.photoUrl ?? bp?.photoUrl ?? null;
          const buser = bd?.username ?? null;
          return (
            <div ref={balloonRef} className="fr3d-balloon" style={{ visibility: "hidden" }}>
              <div ref={balloonBodyRef} className="fr3d-balloon-body">
                <div className="fr3d-balloon-bg" />
                <div className="fr3d-balloon-inner">
                  <div className="fr3d-balloon-photo">
                    {bphoto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={bphoto} alt="" />
                    ) : (
                      <span>{initialsOf(bname).slice(0, 2).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="fr3d-balloon-name" title={bname}>{bname}</div>
                  {buser && <div className="fr3d-balloon-user">@{buser}</div>}
                </div>
              </div>
            </div>
          );
        })()}
      </div>
      <style>{FR3D_CSS}</style>
    </div>
  );

  return (
    <>
      {card}
      {fullscreen && createPortal(<div ref={fsLayerRef} className="fr3d-fs-layer" />, document.body)}
    </>
  );
}

const FR3D_CSS = `
.fr3d-card { position: relative; border-radius: 14px; overflow: hidden; }
.fr3d-card.fr3d-card--fs-open { visibility: hidden; }
.fr3d-host { position: relative; width: 100%; height: clamp(360px, 55vh, 560px); }
.fr3d-fs-layer { position: fixed; inset: 0; z-index: 40; background: #0e0c18; }
.fr3d-fs-layer .fr3d-host { width: 100%; height: 100%; }
.fr3d-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
.fr3d-canvas.fr3d-dragging { cursor: grabbing; }
.fr3d-hint { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: rgba(60,50,40,.5); pointer-events: none; white-space: nowrap; }
.fr3d-fs-layer .fr3d-hint { color: rgba(255,255,255,.55); }
.fr3d-controls { position: absolute; top: 10px; right: 10px; display: flex; gap: 6px; z-index: 5; }
.fr3d-controls button { width: 30px; height: 30px; border-radius: 8px; border: 1px solid rgba(23,20,38,.18); background: rgba(253,252,250,.85); color: #2b2438; font-size: 13px; cursor: pointer; backdrop-filter: blur(6px); display: grid; place-items: center; }
.fr3d-controls button:disabled { opacity: .4; cursor: default; }
.fr3d-zoom-level { width: 44px !important; font-variant-numeric: tabular-nums; }
.fr3d-controls button:hover { background: #fff; }
.fr3d-fs-layer .fr3d-controls button { background: rgba(20,16,35,.72); color: #e6e0ff; border-color: rgba(255,255,255,.14); }
.fr3d-panel { position: absolute; top: 46px; right: 10px; z-index: 6; width: 210px; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(23,20,38,.14); background: rgba(253,252,250,.92); backdrop-filter: blur(10px); color: #3a3350; font-size: 12px; }
.fr3d-fs-layer .fr3d-panel { background: rgba(18,14,32,.92); border-color: rgba(139,92,246,.3); color: #ddd6ff; }
.fr3d-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 0; border-top: 1px solid rgba(23,20,38,.1); }
.fr3d-row:first-child { border-top: 0; }
.fr3d-seg { display: flex; border: 1px solid rgba(23,20,38,.22); border-radius: 8px; overflow: hidden; }
.fr3d-seg button { border: 0; background: transparent; color: #6b6459; font-size: 11px; padding: 4px 10px; cursor: pointer; }
.fr3d-seg button.on { background: #2b2823; color: #f6efe2; }
.fr3d-fs-layer .fr3d-seg { border-color: rgba(255,255,255,.25); }
.fr3d-fs-layer .fr3d-seg button { color: #9d94c4; }
.fr3d-fs-layer .fr3d-seg button.on { background: #8b5cf6; color: #fff; }
.fr3d-toggle { position: relative; width: 34px; height: 18px; border-radius: 999px; border: 1px solid rgba(23,20,38,.25); background: transparent; cursor: pointer; }
.fr3d-toggle::after { content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #8b8375; transition: transform .2s, background .2s; }
.fr3d-toggle.on { background: #2b2823; border-color: #2b2823; }
.fr3d-toggle.on::after { transform: translateX(16px); background: #f6efe2; }
.fr3d-fs-layer .fr3d-toggle { border-color: rgba(255,255,255,.3); }
.fr3d-fs-layer .fr3d-toggle.on { background: #8b5cf6; border-color: #8b5cf6; }
.fr3d-fs-layer .fr3d-toggle.on::after { background: #fff; }
@media (prefers-reduced-motion: reduce) { .fr3d-toggle::after { transition: none; } }
@media (max-width: 640px) { .fr3d-host { height: clamp(300px, 70vw, 380px); } .fr3d-hint { display: none; } }

/* ---------- profile balloon ---------- */
.fr3d-balloon { position: absolute; left: 0; top: 0; z-index: 8; pointer-events: none; }
.fr3d-balloon-body { position: relative; aspect-ratio: 260 / 220; animation: fr3dBalloonPop .18s ease-out; transform-origin: 53.8% 96.4%; }
@keyframes fr3dBalloonPop { from { transform: scale(.55); opacity: 0; } to { transform: scale(1); opacity: 1; } }
.fr3d-balloon-bg { position: absolute; inset: 0; background: url(/focus-room/balloon.png) center / 100% 100% no-repeat; transition: transform .18s ease-out; }
.fr3d-balloon-body.fr3d-balloon-flip .fr3d-balloon-bg { transform: scaleY(-1); }
.fr3d-balloon-inner { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px 18px 52px; box-sizing: border-box; }
.fr3d-balloon-flip .fr3d-balloon-inner { padding: 52px 18px 20px; }
.fr3d-balloon-photo { width: 56px; height: 56px; border-radius: 50%; border: 3px solid #fff; background: linear-gradient(135deg, #8b5cf6, #3b82f6); overflow: hidden; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 18px; flex-shrink: 0; position: relative; z-index: 1; }
.fr3d-balloon-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.fr3d-balloon-name { margin-top: 8px; font-size: 13px; font-weight: 700; color: #1c1830; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fr3d-balloon-user { font-size: 11px; color: #6b6480; margin-top: 2px; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (prefers-reduced-motion: reduce) { .fr3d-balloon-body { animation: none; } .fr3d-balloon-bg { transition: none; } }`;
