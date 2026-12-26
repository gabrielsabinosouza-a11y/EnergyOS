"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight, LocateFixed, Orbit, Zap } from "lucide-react";
import type { Goal, WeeklyPlanItem } from "@/types";
import {
  addDays,
  isoKey,
  parseIsoKey,
  todayIso,
} from "@/lib/planning/dates";
import {
  daysInYear,
  isoWeekNumber,
  ORBIT_TAU,
  orbitAngleDistance,
  orbitDayAngle,
  orbitPickIndex,
  orbitTargetRotation,
  type OrbitChip,
} from "@/lib/planning/year-orbit";
import { YearOrbitPanel, type OrbitMilestone } from "./YearOrbitPanel";
import { googleEventPlanDate, googleEventPlanTime, type GoogleCalendarEvent } from "./google-events";

/**
 * "Ano" view — full-bleed port of the ORBITAL CodePen dial.
 * Reads the SAME WeeklyPlanItem[] as Mês/Semana/Dia and reports day selection
 * upward; every mutation happens through the parent's planner handlers.
 */

interface YearOrbitViewProps {
  year: number;
  plans: WeeklyPlanItem[];
  googleEvents?: GoogleCalendarEvent[];
  /** Goal deadlines shown as milestone nodes on the orbit. */
  milestones?: OrbitMilestone[];
  /** Full goal list from /api/goals — same data as Dashboard's "Metas Ativas". */
  goals?: Goal[];
  goalDeadlinesError?: string | null;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onToggleCompleted?: (plan: WeeklyPlanItem, completed: boolean) => Promise<void>;
  /** Toggle a goal directly from the day panel (same endpoint as the Dashboard). */
  onToggleGoal?: (goal: Goal) => Promise<void> | void;
  onEditPlan?: (plan: WeeklyPlanItem) => void;
  onDeletePlan?: (plan: WeeklyPlanItem) => void;
  onQuickAdd?: (input: { date: string; title: string; startTime?: string | null; chip: OrbitChip }) => Promise<void>;
  onFallback?: () => void;
}

/* ------------------------------------------------------------------ */
/* Calendar model                                                      */
/* ------------------------------------------------------------------ */

const MONTHS_PT = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const WEEKDAYS_CAP = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
const AMBER = "#ffb86b";
const TODAY_PINK = "#f472b6";
const MILESTONE_COLOR = "#fbbf24";

interface DialDay {
  index: number;
  key: string;
  month: number; // 0-based
  monthShort: string;
  day: number;
  dayPad: string;
  weekday: number; // 0=Dom..6=Sáb
  weekdayShort: string;
  isMonday: boolean;
  isoWeek: string;
  angle: number;
}

interface DialTask {
  id: string;
  title: string;
  time: string | null;
  color: string;
  done: boolean;
  ring: number;
  milestone?: boolean;
  google?: boolean;
}

function buildYearDays(year: number): { days: DialDay[]; indexByKey: Map<string, number> } {
  const daysInYearCount = daysInYear(year);
  const days: DialDay[] = [];
  const indexByKey = new Map<string, number>();
  for (let i = 0; i < daysInYearCount; i++) {
    const d = new Date(Date.UTC(year, 0, 1 + i));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const key = isoKey(y, m, day);
    const weekday = d.getUTCDay();
    days.push({
      index: i,
      key,
      month: m - 1,
      monthShort: MONTHS_PT[m - 1],
      day,
      dayPad: String(day).padStart(2, "0"),
      weekday,
      weekdayShort: WEEKDAYS_CAP[weekday],
      isMonday: weekday === 1,
      isoWeek: `SEM${String(isoWeekNumber(y, m, day)).padStart(2, "0")}`,
      angle: orbitDayAngle(i, daysInYearCount),
    });
    indexByKey.set(key, i);
  }
  return { days, indexByKey };
}

const FALLBACK_COLORS = [AMBER, "#7dd3fc", "#c084fc", "#34d399", "#f472b6", "#a3e635"];
const MAX_DRAWN_LABELS = 10;

function hashRing(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h) % 8;
}

function planToDialTask(plan: WeeklyPlanItem, index: number): DialTask {
  return {
    id: `${plan.seriesId ?? "p"}${plan.id}-${plan.planDate ?? ""}-${index}`,
    title: plan.title,
    time: plan.startTime ?? null,
    color: plan.color || plan.category?.color || FALLBACK_COLORS[index % FALLBACK_COLORS.length],
    done: Boolean(plan.completedAt) || plan.skipped,
    ring: hashRing(`${plan.seriesId ?? plan.id}`),
  };
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const TEX_SIZE = 4096;
const HALF = TEX_SIZE / 2;
const DISC_RADIUS = 16;
const STAR_COUNT = 11000;
const OPTICS_DEFAULTS = { tilt: 54, blur: 1.15, focusY: 0.5, shimmer: 1.0, drift: false };

interface OpticsState {
  tilt: number;
  blur: number;
  focusY: number;
  shimmer: number;
  drift: boolean;
}

interface EngineApi {
  setSelected(key: string, immediate?: boolean): void;
  setTasks(map: Map<string, DialTask[]>): void;
  updateOptics(o: OpticsState): void;
  dispose(): void;
}

export function YearOrbitView({
  year,
  plans,
  googleEvents,
  milestones = [],
  goals = [],
  goalDeadlinesError = null,
  selectedDate,
  onSelectDate,
  onToggleCompleted,
  onToggleGoal,
  onEditPlan,
  onDeletePlan,
  onQuickAdd,
  onFallback,
}: YearOrbitViewProps) {
  const reduced = useReducedMotion();
  const mountRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<EngineApi | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [opticsOpen, setOpticsOpen] = useState(false);
  const [zen, setZen] = useState(false);
  const [optics, setOptics] = useState<OpticsState>(OPTICS_DEFAULTS);
  const hoverThrottle = useRef(0);

  const { days, indexByKey } = useMemo(() => buildYearDays(year), [year]);
  // Recomputed on render so the "today" ring always follows the current date.
  const todayKey = todayIso();

  // Group plans + goal milestones by day. Recurring occurrences already carry
  // their own planDate (expanded server-side), so every occurrence lands here.
  const tasksByDay = useMemo(() => {
    const map = new Map<string, DialTask[]>();
    const push = (key: string, task: DialTask) => {
      const list = map.get(key) ?? [];
      list.push(task);
      map.set(key, list);
    };
    plans.forEach((plan, i) => {
      if (!plan.planDate) return;
      push(plan.planDate, planToDialTask(plan, i));
    });
    milestones.forEach((m, i) => {
      push(m.date, {
        id: `milestone-${m.date}-${i}`,
        title: m.title,
        time: null,
        color: MILESTONE_COLOR,
        done: false,
        ring: hashRing(m.title),
        milestone: true,
      });
    });
    (googleEvents ?? []).forEach((ev) => {
      const key = googleEventPlanDate(ev);
      if (!key) return;
      push(key, {
        id: `google-${ev.id}`,
        title: ev.title,
        time: googleEventPlanTime(ev),
        color: "#22d3ee",
        done: false,
        ring: hashRing(ev.id),
        google: true,
      });
    });
    return map;
  }, [plans, milestones, googleEvents]);

  const pendingNodeCount = useMemo(
    () => plans.filter((p) => !p.completedAt && !p.skipped).length + milestones.length + (googleEvents?.length ?? 0),
    [plans, milestones, googleEvents],
  );

  const dayPlans = useMemo(() => plans.filter((p) => p.planDate === selectedDate), [plans, selectedDate]);
  const dayGoogle = useMemo(
    () => (googleEvents ?? []).filter((ev) => googleEventPlanDate(ev) === selectedDate),
    [googleEvents, selectedDate],
  );

  // Focal readout — derived from the single source of truth (selectedDate).
  const readout = useMemo(() => {
    const { year: y, month, day } = parseIsoKey(selectedDate);
    const weekday = new Date(Date.UTC(y, month - 1, day)).getUTCDay();
    return `BANDA FOCAL: ${MONTHS_PT[month - 1]} ${day} (${WEEKDAYS_CAP[weekday]}) · ARRASTE OU ROLE PARA ORBITAR`;
  }, [selectedDate]);

  const selectedDayIndex = indexByKey.get(selectedDate);
  const activeMonth = selectedDayIndex !== undefined ? days[selectedDayIndex].month : -1;

  // Latest-callback ref so pointer handlers never go stale.
  const onSelectDateRef = useRef(onSelectDate);
  useEffect(() => {
    onSelectDateRef.current = onSelectDate;
  }, [onSelectDate]);

  /* ---------------- engine lifecycle ---------------- */

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const mountEl: HTMLDivElement = mount;

    let renderer: THREE.WebGLRenderer;
    const failWebGL = () => queueMicrotask(() => setWebglFailed(true));
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      failWebGL();
      return;
    }
    try {
      const gl = renderer.getContext();
      if (!gl) throw new Error("no gl");
    } catch {
      renderer.dispose();
      failWebGL();
      return;
    }

    const reducedMotion = reduced ?? false;
    let activeDpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(activeDpr);
    mountEl.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.cursor = "grab";

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020306);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);

    /* ---- dial texture ---- */
    const dialCanvas = document.createElement("canvas");
    dialCanvas.width = TEX_SIZE;
    dialCanvas.height = TEX_SIZE;
    const maybeCtx = dialCanvas.getContext("2d");
    if (!maybeCtx) {
      renderer.dispose();
      failWebGL();
      return;
    }
    const dctx: CanvasRenderingContext2D = maybeCtx;
    const dialTexture = new THREE.CanvasTexture(dialCanvas);
    dialTexture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    dialTexture.minFilter = THREE.LinearMipmapLinearFilter;
    dialTexture.magFilter = THREE.LinearFilter;

    const discGeo = new THREE.CircleGeometry(DISC_RADIUS, 160);
    // Week-depth shader: the dial texture is sampled with a tangent-direction
    // blur whose radius grows with the circular day-distance (in weeks) from
    // the focused day, plus a brightness falloff for distant weeks. The sharp
    // band lives in TEXTURE space, so it stays glued to the selected week
    // while the dial rotates.
    const discMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: dialTexture },
        uFocusDay: { value: 0 },
        uDayCount: { value: days.length },
        // ÓTICA → Desfoque (0–2.50) scales the max blur radius; Faixa focal
        // (focusY 0.20–0.80) sets the sharp-zone edge in weeks-away units.
        uBlurMax: { value: OPTICS_DEFAULTS.blur * 1.35 }, // ≈1.55 world units at default
        uDimFar: { value: 0.5 },   // brightness floor for distant weeks
        uFocusEdge0: { value: 0.75 + OPTICS_DEFAULTS.focusY * 0.5 },
        uFocusEdge1: { value: 0.75 + OPTICS_DEFAULTS.focusY * 0.5 + 2.8 },
        uDimStrength: { value: 1 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec2 vLocal;
        void main() {
          vUv = uv;
          vLocal = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uFocusDay;
        uniform float uDayCount;
        uniform float uBlurMax;
        uniform float uDimFar;
        uniform float uFocusEdge0;
        uniform float uFocusEdge1;
        uniform float uDimStrength;
        varying vec2 vUv;
        varying vec2 vLocal;
        const float TAU = 6.283185307179586;
        void main() {
          vec2 p = vLocal;
          float r = length(p);
          // Day index under this fragment — same convention as picking:
          // canvas angle theta = atan(-y, x), day i at theta_i = i/N * TAU.
          float theta = atan(-p.y, p.x);
          if (theta < 0.0) theta += TAU;
          float dayIdx = mod(floor(theta * uDayCount / TAU + 0.5), uDayCount);
          float dd = abs(dayIdx - uFocusDay);
          dd = min(dd, uDayCount - dd); // circular: Dec 31 ↔ Jan 1 are adjacent
          float weeksAway = dd / 7.0;
          // Same ISO week (≤6 days) stays perfectly sharp; the Faixa focal
          // slider widens/narrows this edge and Desfoque scales uBlurMax.
          // blur = 0 → arc = 0 → single sharp tap (effect fully disabled).
          float blurT = smoothstep(uFocusEdge0, uFocusEdge1, weeksAway);
          float arc = blurT * uBlurMax;

          vec3 col;
          if (arc < 0.002) {
            col = texture2D(uMap, vUv).rgb;
          } else {
            vec2 tangent = vec2(-p.y, p.x) / max(r, 0.0001);
            vec3 acc = vec3(0.0);
            for (int i = 0; i < 12; i++) {
              float f = float(i) / 11.0;
              vec2 q = p + tangent * ((f * 2.0 - 1.0) * arc);
              float qr = length(q);
              if (qr > 15.9) q *= 15.9 / qr;
              vec2 uvq = vec2(q.x / 16.0, q.y / 16.0) * 0.5 + 0.5;
              acc += texture2D(uMap, uvq).rgb;
            }
            col = acc / 12.0;
          }
          float dim = 1.0 - (1.0 - uDimFar) * uDimStrength * smoothstep(1.2, 8.5, weeksAway);
          gl_FragColor = vec4(col * dim, 1.0);
        }`,
    });
    const discGroup = new THREE.Group();
    const discMesh = new THREE.Mesh(discGeo, discMat);
    discGroup.add(discMesh);
    scene.add(discGroup);

    /* ---- starfield (11k, twinkle shader) ---- */
    const starPos = new Float32Array(STAR_COUNT * 3);
    const starCol = new Float32Array(STAR_COUNT * 3);
    const starSize = new Float32Array(STAR_COUNT);
    const starPhase = new Float32Array(STAR_COUNT);
    for (let i = 0; i < STAR_COUNT; i++) {
      const angle = Math.random() * Math.PI * 2;
      const bandBias = Math.pow(Math.random(), 0.65);
      const radius = DISC_RADIUS * (0.635 + bandBias * 0.36);
      starPos[i * 3] = Math.cos(angle) * radius;
      starPos[i * 3 + 1] = Math.sin(angle) * radius;
      starPos[i * 3 + 2] = (Math.random() - 0.5) * 0.06 + 0.02;
      const c = Math.random();
      if (c < 0.82) { starCol[i * 3] = 0.88; starCol[i * 3 + 1] = 0.91; starCol[i * 3 + 2] = 0.96; }
      else if (c < 0.94) { starCol[i * 3] = 0.91; starCol[i * 3 + 1] = 0.61; starCol[i * 3 + 2] = 0.24; }
      else { starCol[i * 3] = 0.88; starCol[i * 3 + 1] = 0.42; starCol[i * 3 + 2] = 0.62; }
      starSize[i] = 1.1 + Math.random() * 2.4;
      starPhase[i] = Math.random() * Math.PI * 2;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute("aColor", new THREE.BufferAttribute(starCol, 3));
    starGeo.setAttribute("aSize", new THREE.BufferAttribute(starSize, 1));
    starGeo.setAttribute("aPhase", new THREE.BufferAttribute(starPhase, 1));
    const starMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uShimmer: { value: reducedMotion ? 0 : OPTICS_DEFAULTS.shimmer },
        uPixelRatio: { value: activeDpr },
      },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aPhase;
        varying vec3 vColor; varying float vAlpha;
        uniform float uTime; uniform float uShimmer; uniform float uPixelRatio;
        void main() {
          vColor = aColor;
          float twinkle = 0.55 + 0.45 * sin(uTime * 1.4 + aPhase);
          vAlpha = mix(0.68, twinkle, clamp(uShimmer, 0.0, 1.5));
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (10.5 / -mvPosition.z);
          gl_Position = projectionMatrix * mvPosition;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float soft = smoothstep(0.5, 0.12, d);
          gl_FragColor = vec4(vColor, soft * vAlpha * 0.58);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const starPoints = new THREE.Points(starGeo, starMat);
    discGroup.add(starPoints);

    /* ---- depth-of-field post pass (bokeh + grain + vignette) ---- */
    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(2, Math.floor(mountEl.clientWidth * activeDpr)),
      Math.max(2, Math.floor(mountEl.clientHeight * activeDpr)),
      { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat },
    );
    const postScene = new THREE.Scene();
    const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const postGeo = new THREE.PlaneGeometry(2, 2);
    const postMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: renderTarget.texture },
        uResolution: { value: new THREE.Vector2(mountEl.clientWidth, mountEl.clientHeight) },
        uFocusY: { value: OPTICS_DEFAULTS.focusY },
        uBlurAmount: { value: OPTICS_DEFAULTS.blur },
        uTime: { value: 0 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position,1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 uResolution;
        uniform float uFocusY; uniform float uBlurAmount; uniform float uTime;
        varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453123); }
        void main(){
          float tiltedY = vUv.y + (vUv.x - 0.5) * 0.10;
          float dist = abs(tiltedY - uFocusY);
          float coc = smoothstep(0.08, 0.46, dist) * uBlurAmount * 0.013;
          vec2 aspect = vec2(uResolution.y / uResolution.x, 1.0);
          vec4 col = vec4(0.0);
          if (coc < 0.0005) { col = texture2D(tDiffuse, vUv); }
          else {
            const int SAMPLES = 16; float goldenAngle = 2.39996323;
            for (int i = 0; i < SAMPLES; i++) {
              float fi = float(i);
              float r = sqrt((fi + 0.5) / float(SAMPLES)) * coc;
              float a = fi * goldenAngle;
              vec2 offset = vec2(cos(a), sin(a)) * aspect * r;
              col += texture2D(tDiffuse, clamp(vUv + offset, 0.001, 0.999));
            }
            col /= float(SAMPLES);
          }
          float grain = (hash(vUv * uResolution + fract(uTime) * 100.0) - 0.5) * 0.014;
          float vig = 1.0 - smoothstep(0.55, 1.25, length((vUv - 0.5) * vec2(1.1, 1.0)));
          col.rgb = col.rgb * mix(0.78, 1.03, vig) + grain;
          gl_FragColor = col;
        }`,
    });
    postScene.add(new THREE.Mesh(postGeo, postMat));

    /* ---- mutable engine state ---- */
    const state: { selectedKey: string; hoveredKey: string | null; tasks: Map<string, DialTask[]>; optics: OpticsState } = {
      selectedKey: selectedDate,
      hoveredKey: null,
      tasks: new Map(),
      optics: { ...OPTICS_DEFAULTS },
    };
    let currentRotation = 0;
    let targetRotation = 0;
    // While a programmatic focus animation runs, the day sweeping past the
    // front must NOT steal selection — the target day owns it. User orbit
    // input (drag/wheel) clears this so selection follows the dial live.
    let settleAnim = false;
    const daySpacing = ORBIT_TAU / days.length;
    // Last time the user physically orbited (drag/wheel). The front-day sync
    // only runs while orbiting — ambient drift must not march the selection.
    let lastOrbitAt = 0;
    let wheelIdleTimer: ReturnType<typeof setTimeout> | undefined;
    let blurKey: string | null = null; // last key pushed to the week-blur shader
    let rafId = 0;
    let disposed = false;
    // Adaptive quality: silently drop the DOF pass + pixel ratio if fps stays low.
    let lowQuality = false;
    let frameCount = 0;
    let fpsWindowStart = performance.now();

    const cssVar = (name: string, fallback: string) =>
      getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    const accentColor = () => cssVar("--accent", "#f59e0b");
    // next/font exposes hashed family names through CSS variables; the canvas
    // needs the resolved value, not var().
    const fontGrotesk = () => cssVar("--font-space-grotesk", '"Space Grotesk"');
    const fontMono = () => cssVar("--font-jetbrains-mono", '"JetBrains Mono"');
    const fontInter = () => cssVar("--font-landing-body", '"Inter"');

    function truncate(text: string, maxWidth: number): string {
      if (dctx.measureText(text).width <= maxWidth) return text;
      let s = text;
      while (s.length > 1 && dctx.measureText(s + "…").width > maxWidth) s = s.slice(0, -1);
      return s.trimEnd() + "…";
    }

    function drawDialTexture() {
      dctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
      dctx.fillStyle = "#030409";
      dctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      const bg = dctx.createRadialGradient(HALF, HALF, HALF * 0.1, HALF, HALF, HALF * 0.98);
      bg.addColorStop(0, "#070b13");
      bg.addColorStop(0.62, "#04060c");
      bg.addColorStop(1, "#010308");
      dctx.fillStyle = bg;
      dctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      const innerStart = HALF * 0.22;
      const innerStep = HALF * 0.036;
      const ringRadii: number[] = [];
      for (let ring = 0; ring < 8; ring++) {
        const radius = innerStart + ring * innerStep;
        ringRadii.push(radius);
        dctx.save();
        dctx.beginPath();
        dctx.arc(HALF, HALF, radius, 0, Math.PI * 2);
        dctx.setLineDash([3, 7]);
        dctx.strokeStyle = ring % 2 === 0 ? "rgba(255,255,255,0.10)" : "rgba(255,255,255,0.05)";
        dctx.lineWidth = 1.6;
        dctx.stroke();
        dctx.restore();
      }

      const rMonth = HALF * 0.525;
      const rCW = HALF * 0.558;
      const rDateNum = HALF * 0.592;
      const rDateDay = HALF * 0.616;
      const rEventStart = HALF * 0.655;
      const accent = accentColor();

      dctx.beginPath();
      dctx.arc(HALF, HALF, HALF * 0.58, 0, Math.PI * 2);
      dctx.strokeStyle = "rgba(255,255,255,0.05)";
      dctx.lineWidth = 1.2;
      dctx.stroke();

      const selIdx = indexByKey.get(state.selectedKey);
      const activeMonthDraw = selIdx !== undefined ? days[selIdx].month : parseIsoKey(state.selectedKey).month - 1;

      for (const dayData of days) {
        const theta = dayData.angle;
        const isSelected = dayData.key === state.selectedKey;
        const isToday = dayData.key === todayKey;
        const isHovered = dayData.key === state.hoveredKey;
        const dayTasks = state.tasks.get(dayData.key) ?? [];
        const hasTasks = dayTasks.length > 0;

        dctx.save();
        dctx.translate(HALF, HALF);
        dctx.rotate(theta);

        if (isSelected || isHovered || isToday) {
          dctx.beginPath();
          dctx.moveTo(innerStart - 20, 0);
          dctx.lineTo(HALF * 0.96, 0);
          if (isSelected) { dctx.strokeStyle = `${AMBER}60`; dctx.lineWidth = 3.5; }
          else if (isToday) { dctx.strokeStyle = "rgba(244,114,182,0.30)"; dctx.lineWidth = 2.8; }
          else { dctx.strokeStyle = "rgba(255,255,255,0.16)"; dctx.lineWidth = 2; }
          dctx.stroke();
        }

        if (dayData.day === 6) {
          dctx.save();
          dctx.translate(rMonth, 0);
          dctx.rotate(-Math.PI / 2);
          dctx.font = `600 40px ${fontGrotesk()}, ${fontInter()}, sans-serif`;
          dctx.fillStyle = dayData.month === activeMonthDraw ? "#f8fafc" : "rgba(255,255,255,0.60)";
          dctx.textAlign = "center";
          dctx.textBaseline = "middle";
          dctx.fillText(dayData.monthShort, 0, 0);
          dctx.restore();
        }

        if (dayData.isMonday) {
          dctx.beginPath();
          dctx.moveTo(rCW + 8, 0);
          dctx.lineTo(rDateNum - 14, 0);
          dctx.strokeStyle = "rgba(255,255,255,0.34)";
          dctx.lineWidth = 1.4;
          dctx.stroke();
          dctx.beginPath();
          dctx.arc(rDateNum - 14, 0, 3.2, 0, Math.PI * 2);
          dctx.fillStyle = "#e5e7eb";
          dctx.fill();
          dctx.font = `400 14px ${fontMono()}, 'IBM Plex Mono', monospace`;
          dctx.fillStyle = "rgba(255,255,255,0.45)";
          dctx.textAlign = "right";
          dctx.textBaseline = "middle";
          dctx.fillText(dayData.isoWeek, rCW, 0);
        }

        if (isToday) {
          dctx.beginPath();
          dctx.arc(rDateNum + 14, 0, 25, 0, Math.PI * 2);
          dctx.fillStyle = isSelected ? "rgba(255,184,107,0.16)" : "rgba(244,114,182,0.14)";
          dctx.fill();
          dctx.strokeStyle = isSelected ? AMBER : TODAY_PINK;
          dctx.lineWidth = 2.5;
          dctx.stroke();
        }

        dctx.font = isSelected || isToday
          ? `600 17px ${fontMono()}, 'IBM Plex Mono', monospace`
          : `400 15.5px ${fontMono()}, 'IBM Plex Mono', monospace`;
        dctx.fillStyle = isSelected ? AMBER : isToday ? TODAY_PINK : hasTasks ? "#f1f5f9" : "rgba(255,255,255,0.50)";
        dctx.textAlign = "left";
        dctx.textBaseline = "middle";
        dctx.fillText(dayData.dayPad, rDateNum, 0);

        dctx.font = `300 14.5px ${fontInter()}, sans-serif`;
        dctx.fillStyle = isSelected
          ? "#f8fafc"
          : dayData.weekday === 0 || dayData.weekday === 6
            ? "rgba(255,255,255,0.38)"
            : "rgba(255,255,255,0.55)";
        dctx.fillText(dayData.weekdayShort, rDateDay, 0);

        if (isToday && !hasTasks) {
          dctx.font = `500 13px ${fontMono()}, 'IBM Plex Mono', monospace`;
          dctx.fillStyle = "rgba(244,114,182,0.9)";
          dctx.fillText("HOJE", rEventStart, 0);
        }

        if (hasTasks) {
          const count = dayTasks.length;
          const drawn = dayTasks.slice(0, MAX_DRAWN_LABELS);
          const overflow = count - drawn.length;
          const spread = count <= 2 ? 0.014 : Math.min(0.032, 0.014 + count * 0.003);
          drawn.forEach((task, index) => {
            const offsetAngle = (index - (drawn.length - 1) / 2) * spread;
            dctx.save();
            dctx.rotate(offsetAngle);
            const nodeColor = task.color || accent;
            const nodeRadius = ringRadii[task.ring % ringRadii.length];

            dctx.beginPath();
            dctx.setLineDash([2, 5]);
            dctx.moveTo(nodeRadius, 0);
            dctx.lineTo(rDateNum - 8, 0);
            dctx.strokeStyle = task.done ? "rgba(255,255,255,0.14)" : `${nodeColor}88`;
            dctx.lineWidth = 1.4;
            dctx.stroke();
            dctx.setLineDash([]);

            if (task.done) {
              dctx.beginPath();
              dctx.arc(nodeRadius, 0, 5.5, 0, Math.PI * 2);
              dctx.strokeStyle = nodeColor;
              dctx.lineWidth = 2;
              dctx.stroke();
            } else {
              const glow = dctx.createRadialGradient(nodeRadius, 0, 1, nodeRadius, 0, 14);
              glow.addColorStop(0, `${nodeColor}cc`);
              glow.addColorStop(1, "rgba(0,0,0,0)");
              dctx.fillStyle = glow;
              dctx.beginPath();
              dctx.arc(nodeRadius, 0, 14, 0, Math.PI * 2);
              dctx.fill();
              dctx.beginPath();
              dctx.arc(nodeRadius, 0, 5.5, 0, Math.PI * 2);
              dctx.fillStyle = nodeColor;
              dctx.fill();
            }

            const lane = index % 3;
            const labelStart = rEventStart + 20 + lane * 54;
            dctx.font = `400 15px ${fontInter()}, sans-serif`;
            dctx.fillStyle = task.done ? "rgba(255,255,255,0.30)" : "rgba(241,245,249,0.85)";
            dctx.textAlign = "left";
            dctx.textBaseline = "middle";
            const timePrefix = task.time ? `${task.time} · ` : "";
            const labelText = truncate(`${timePrefix}${task.title}`, HALF * 0.29);
            dctx.fillText(labelText, labelStart, 0);
            // Small dot after milestone labels (CodePen detail).
            if (task.milestone) {
              const w = dctx.measureText(labelText).width;
              dctx.beginPath();
              dctx.arc(labelStart + w + 7, 0, 2.6, 0, Math.PI * 2);
              dctx.fillStyle = MILESTONE_COLOR;
              dctx.fill();
            }
            dctx.restore();
          });
          if (overflow > 0) {
            // "+N" marker in the next free lane so hidden items stay visible.
            const lane = drawn.length % 3;
            const labelStart = rEventStart + 20 + lane * 54;
            dctx.save();
            dctx.font = `600 14px ${fontMono()}, 'IBM Plex Mono', monospace`;
            dctx.fillStyle = "rgba(255,255,255,0.55)";
            dctx.textAlign = "left";
            dctx.textBaseline = "middle";
            dctx.fillText(`+${overflow}`, labelStart, 0);
            dctx.restore();
          }
        }
        dctx.restore();
      }
      dialTexture.needsUpdate = true;
    }

    function updateCameraFromTilt() {
      const tiltRad = (state.optics.tilt * Math.PI) / 180;
      const distance = 9.8;
      const focusAnchorX = DISC_RADIUS * 0.56;
      camera.position.set(
        focusAnchorX + Math.sin(tiltRad) * 1.9,
        -Math.sin(tiltRad) * distance * 0.85,
        Math.cos(tiltRad) * distance * 0.85 + 1.4,
      );
      camera.lookAt(focusAnchorX - 0.6, 0.25, 0);
    }

    function focusDateOnDial(key: string, immediate = false) {
      const index = indexByKey.get(key);
      if (index === undefined) return;
      // Day i sits at local angle -theta_i; group rotation R puts it at world
      // angle -theta_i + R, so R = theta_i brings it to the front (+x).
      const desired = orbitDayAngle(index, days.length);
      targetRotation = orbitTargetRotation(desired, currentRotation);
      if (immediate) currentRotation = targetRotation;
    }

    function resize() {
      const w = mountEl.clientWidth || 1;
      const h = mountEl.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      activeDpr = lowQuality ? Math.min(dpr, 1) : dpr;
      renderer.setPixelRatio(activeDpr);
      renderer.setSize(w, h, false);
      renderTarget.setSize(Math.floor(w * activeDpr), Math.floor(h * activeDpr));
      postMat.uniforms.uResolution.value.set(w, h);
      starMat.uniforms.uPixelRatio.value = activeDpr;
    }

    /* ---- pointer interaction ---- */
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let isDragging = false;
    let dragMoved = false;
    let lastPointerY = 0;
    let downX = 0;
    let downY = 0;

    function getDateFromPointer(clientX: number, clientY: number): DialDay | null {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      // matrixWorld must be current — rotation changes every frame.
      discGroup.updateWorldMatrix(true, true);
      const hits = raycaster.intersectObject(discMesh);
      if (!hits.length) return null;
      const local = discGroup.worldToLocal(hits[0].point.clone());
      const radius = Math.hypot(local.x, local.y);
      if (radius < DISC_RADIUS * 0.2 || radius > DISC_RADIUS * 0.99) return null;
      // `angle` is already the pick-space angle atan2(-y, x) ∈ [0, 2π).
      // orbitPickIndex(N, worldAngle=0, rotation=angle) recovers index =
      // round(angle / 2π * N) — identical to the CodePen formula.
      let angle = Math.atan2(-local.y, local.x);
      if (angle < 0) angle += ORBIT_TAU;
      const index = orbitPickIndex(days.length, 0, angle);
      return days[index];
    }

    function frontDayKey(): string | undefined {
      return days[orbitPickIndex(days.length, 0, currentRotation)]?.key;
    }

    // Snap the dial onto the day under the focal point and select it —
    // called when a drag/wheel gesture ends so the dial rests on a day.
    function finalizeOrbit() {
      const key = frontDayKey();
      const idx = key !== undefined ? indexByKey.get(key) : undefined;
      if (key === undefined || idx === undefined) return;
      state.selectedKey = key;
      drawDialTexture();
      targetRotation = orbitTargetRotation(orbitDayAngle(idx, days.length), currentRotation);
      onSelectDateRef.current(key);
    }

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragMoved = false;
      settleAnim = false; // user took over the dial — selection follows orbit
      if (wheelIdleTimer) { clearTimeout(wheelIdleTimer); wheelIdleTimer = undefined; }
      lastPointerY = e.clientY;
      downX = e.clientX;
      downY = e.clientY;
      renderer.domElement.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      // Dragging wins over UI hit-testing — the gesture must not stall or
      // jump when the pointer crosses a glass overlay mid-drag.
      if (isDragging) {
        const dy = e.clientY - lastPointerY;
        if (Math.abs(dy) > 2 || Math.hypot(e.clientX - downX, e.clientY - downY) > 4) dragMoved = true;
        lastPointerY = e.clientY;
        lastOrbitAt = performance.now();
        targetRotation -= dy * 0.0022;
        setTooltip(null);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("[data-orbit-ui]")) {
        if (state.hoveredKey !== null) {
          state.hoveredKey = null;
          drawDialTexture();
        }
        setTooltip(null);
        return;
      }
      const hit = getDateFromPointer(e.clientX, e.clientY);
      const now = performance.now();
      if (hit) {
        if (state.hoveredKey !== hit.key && now - hoverThrottle.current > 90) {
          hoverThrottle.current = now;
          state.hoveredKey = hit.key;
          drawDialTexture();
        }
        const count = (state.tasks.get(hit.key) ?? []).length;
        const rect = wrapRef.current?.getBoundingClientRect();
        if (rect) {
          setTooltip({
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            text: `${hit.day} ${hit.monthShort} · ${hit.weekdayShort} · ${count} ${count === 1 ? "item" : "itens"}`,
          });
        }
        renderer.domElement.style.cursor = "pointer";
      } else {
        if (state.hoveredKey !== null) {
          state.hoveredKey = null;
          drawDialTexture();
        }
        setTooltip(null);
        renderer.domElement.style.cursor = "grab";
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (isDragging && !dragMoved) {
        const hit = getDateFromPointer(e.clientX, e.clientY);
        if (hit) onSelectDateRef.current(hit.key);
      } else if (isDragging && dragMoved) {
        finalizeOrbit();
      }
      isDragging = false;
      try { renderer.domElement.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
    };

    // Wheel orbits the dial ONLY while the pointer is over the canvas —
    // page scroll everywhere else is untouched (non-passive, scoped).
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      settleAnim = false;
      lastOrbitAt = performance.now();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      targetRotation -= d * 0.0016;
      // Debounced: when wheeling stops, rest the dial on the front day.
      if (wheelIdleTimer) clearTimeout(wheelIdleTimer);
      wheelIdleTimer = setTimeout(() => { if (!isDragging) finalizeOrbit(); }, 220);
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    const ro = new ResizeObserver(() => { if (!disposed) resize(); });
    ro.observe(mountEl);
    resize();

    let visible = !document.hidden;
    const onVis = () => { visible = !document.hidden; };
    document.addEventListener("visibilitychange", onVis);

    const clock = new THREE.Clock();
    function animate() {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      if (!visible) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.elapsedTime;
      frameCount += 1;
      const nowMs = performance.now();
      if (nowMs - fpsWindowStart > 2000) {
        const fps = (frameCount * 1000) / (nowMs - fpsWindowStart);
        frameCount = 0;
        fpsWindowStart = nowMs;
        if (fps < 30 && !lowQuality) {
          lowQuality = true;
          activeDpr = Math.min(window.devicePixelRatio || 1, 1);
          renderer.setPixelRatio(activeDpr);
          starMat.uniforms.uPixelRatio.value = activeDpr;
        }
      }
      if (state.optics.drift && !isDragging) targetRotation += dt * 0.015;
      currentRotation += (targetRotation - currentRotation) * 0.085;
      discGroup.rotation.z = currentRotation;
      if (settleAnim && Math.abs(targetRotation - currentRotation) < 0.0015) {
        settleAnim = false; // landed — front day == selectedKey again
      }
      // While the user orbits (drag/wheel), the day under the focal point
      // becomes the selection — ONE source of truth: selectedKey. Ambient
      // drift and programmatic animations are excluded on purpose.
      const orbiting = isDragging || nowMs - lastOrbitAt < 300;
      if (!settleAnim && orbiting) {
        const frontKey = frontDayKey();
        if (frontKey && frontKey !== state.selectedKey) {
          state.selectedKey = frontKey;
          drawDialTexture();
          onSelectDateRef.current(frontKey);
        }
      }
      // Week-blur focus follows selectedKey through EVERY path (sync,
      // setSelected, finalizeOrbit) — uniform-only update, no texture redraw.
      if (state.selectedKey !== blurKey) {
        blurKey = state.selectedKey;
        const fi = indexByKey.get(blurKey);
        if (fi !== undefined) discMat.uniforms.uFocusDay.value = fi;
      }
      starMat.uniforms.uTime.value = elapsed;
      postMat.uniforms.uTime.value = elapsed;
      if (!lowQuality) {
        renderer.setRenderTarget(renderTarget);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        renderer.render(postScene, postCamera);
      } else {
        renderer.render(scene, camera);
      }
    }
    animate();

    engineRef.current = {
      setSelected(key, immediate = false) {
        // Echo of the front-day sync: state already matches — don't redraw
        // or retarget, the user's drag owns the rotation right now.
        if (!immediate && key === state.selectedKey) return;
        state.selectedKey = key;
        drawDialTexture();
        const idx = indexByKey.get(key);
        if (idx === undefined) return;
        const desired = orbitDayAngle(idx, days.length);
        targetRotation = orbitTargetRotation(desired, currentRotation);
        // Nearby targets (echo of the front-day sync, adjacent-day steps)
        // don't need suppression — the front day already IS the target.
        // Distant jumps (month strip, HOJE, year nav) suppress the sync so
        // days sweeping past the front don't steal the selection mid-flight.
        settleAnim = !immediate && orbitAngleDistance(currentRotation, desired) > daySpacing * 0.75;
        if (immediate) currentRotation = targetRotation;
      },
      setTasks(map) {
        state.tasks = map;
        drawDialTexture();
      },
      updateOptics(o) {
        state.optics = { ...o };
        updateCameraFromTilt();
        postMat.uniforms.uBlurAmount.value = o.blur;
        postMat.uniforms.uFocusY.value = o.focusY;
        starMat.uniforms.uShimmer.value = reducedMotion ? 0 : o.shimmer;
        // Week-depth DOF on the dial texture itself — Desfoque scales the
        // blur radius linearly (0 = fully sharp), Faixa focal sets the
        // sharp-zone width, and the dim falloff fades in with Desfoque.
        discMat.uniforms.uBlurMax.value = o.blur * 1.35;
        discMat.uniforms.uFocusEdge0.value = 0.75 + o.focusY * 0.5;
        discMat.uniforms.uFocusEdge1.value = 0.75 + o.focusY * 0.5 + 2.8;
        discMat.uniforms.uDimStrength.value = Math.min(1, o.blur / OPTICS_DEFAULTS.blur);
      },
      dispose() {
        disposed = true;
        cancelAnimationFrame(rafId);
        if (wheelIdleTimer) clearTimeout(wheelIdleTimer);
        ro.disconnect();
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.domElement.removeEventListener("wheel", onWheel);
        discGeo.dispose();
        discMat.dispose();
        dialTexture.dispose();
        starGeo.dispose();
        starMat.dispose();
        postGeo.dispose();
        postMat.dispose();
        renderTarget.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        engineRef.current = null;
      },
    } satisfies EngineApi;

    void document.fonts?.ready.then(() => { if (!disposed) drawDialTexture(); });
    updateCameraFromTilt();
    focusDateOnDial(state.selectedKey, true);
    drawDialTexture();

    return () => {
      engineRef.current?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, reduced]);

  /* ---- prop → engine sync ---- */
  useEffect(() => {
    engineRef.current?.setTasks(tasksByDay);
  }, [tasksByDay]);

  useEffect(() => {
    engineRef.current?.setSelected(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    engineRef.current?.updateOptics(optics);
  }, [optics]);

  /* ---- keyboard: ←/→ move selected day ---- */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const active = document.activeElement;
      const tag = active?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === "ArrowLeft") { e.preventDefault(); onSelectDate(addDays(selectedDate, -1)); }
      else if (e.key === "ArrowRight") { e.preventDefault(); onSelectDate(addDays(selectedDate, 1)); }
    },
    [onSelectDate, selectedDate],
  );

  const goToday = useCallback(() => onSelectDate(todayIso()), [onSelectDate]);
  // Month strip focuses the 1st of that month (spec), even the current one.
  const goMonth = useCallback(
    (monthIndex: number) => onSelectDate(isoKey(year, monthIndex + 1, 1)),
    [onSelectDate, year],
  );

  const setOptic = <K extends keyof OpticsState>(key: K, value: OpticsState[K]) =>
    setOptics((o) => ({ ...o, [key]: value }));
  const resetOptics = () => setOptics({ ...OPTICS_DEFAULTS });

  if (webglFailed) {
    return (
      <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 bg-[#020306] p-8 text-center">
        <p className="text-sm text-white/60">
          A visualização anual precisa de WebGL, que não está disponível neste navegador.
        </p>
        {onFallback ? (
          <button
            type="button"
            onClick={onFallback}
            className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            Ver mês
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={`orb-root relative h-full min-h-0 w-full flex-1 overflow-hidden bg-[#020306] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${zen ? "orb-zen" : ""}`}
      role="application"
      aria-label={`Calendário anual ${year}. Use as setas para mover o dia selecionado.`}
    >
      {/* WebGL canvas mount — edge to edge */}
      <div ref={mountRef} className="absolute inset-0" />

      {/* Hover tooltip */}
      {tooltip && !zen ? (
        <div
          className="pointer-events-none absolute z-20 rounded-lg border border-white/15 bg-black/80 px-2.5 py-1.5 font-mono text-[11px] text-white backdrop-blur-sm"
          style={{ left: tooltip.x + 12, top: tooltip.y - 10, transform: "translateY(-50%)" }}
        >
          {tooltip.text}
        </div>
      ) : null}

      {/* Top-left: brand pill */}
      <div data-orbit-ui className="orb-hud pointer-events-none absolute left-3 top-3 z-10 sm:left-5 sm:top-5">
        <span className="orb-brand">
          <i className="orb-brand-dot" aria-hidden="true" />
          ANO · {year}
        </span>
      </div>

      {/* Top-center: month strip */}
      <div data-orbit-ui className="orb-hud pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center sm:top-5">
        <div className="orb-month-strip">
          {MONTHS_PT.map((m, i) => (
            <button
              key={m}
              type="button"
              onClick={() => goMonth(i)}
              aria-label={`Ir para ${m} de ${year}`}
              aria-pressed={i === activeMonth}
              className={`orb-month-btn${i === activeMonth ? " active" : ""}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Top-right: HOJE / ÓTICA / ZEN */}
      <div data-orbit-ui className="orb-hud orb-controls pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-2 sm:right-5 sm:top-5">
        <button type="button" onClick={goToday} className="orb-chip-btn">
          <LocateFixed size={11} aria-hidden="true" /> HOJE
        </button>
        <button
          type="button"
          onClick={() => setOpticsOpen((o) => !o)}
          aria-expanded={opticsOpen}
          className={`orb-chip-btn${opticsOpen ? " active" : ""}`}
        >
          <Orbit size={11} aria-hidden="true" /> ÓTICA
        </button>
        <button
          type="button"
          onClick={() => setZen((z) => !z)}
          aria-pressed={zen}
          className={`orb-chip-btn${zen ? " active" : ""}`}
        >
          <Zap size={11} aria-hidden="true" /> ZEN
        </button>
      </div>

      {/* Optics panel (bottom-left, above the hint) */}
      {opticsOpen && !zen ? (
        <div data-orbit-ui className="orb-hud orb-optics">
          <div className="orb-optics-title">
            <span>LENTE &amp; SHADER</span>
            <button type="button" className="orb-pill" onClick={resetOptics}>Reset</button>
          </div>
          <label className="orb-slider">
            <span className="orb-slider-label"><span>Inclinação</span><span>{optics.tilt}°</span></span>
            <input type="range" min={15} max={72} value={optics.tilt} onChange={(e) => setOptic("tilt", Number(e.target.value))} />
          </label>
          <label className="orb-slider">
            <span className="orb-slider-label"><span>Desfoque</span><span>{optics.blur.toFixed(2)}</span></span>
            <input type="range" min={0} max={250} value={Math.round(optics.blur * 100)} onChange={(e) => setOptic("blur", Number(e.target.value) / 100)} />
          </label>
          <label className="orb-slider">
            <span className="orb-slider-label"><span>Faixa focal</span><span>{optics.focusY.toFixed(2)}</span></span>
            <input type="range" min={20} max={80} value={Math.round(optics.focusY * 100)} onChange={(e) => setOptic("focusY", Number(e.target.value) / 100)} />
          </label>
          <label className="orb-slider">
            <span className="orb-slider-label"><span>Brilho das estrelas</span><span>{optics.shimmer.toFixed(2)}</span></span>
            <input type="range" min={0} max={200} value={Math.round(optics.shimmer * 100)} onChange={(e) => setOptic("shimmer", Number(e.target.value) / 100)} />
          </label>
          <div className="orb-toggle-row">
            <span>Deriva orbital</span>
            <button
              type="button"
              role="switch"
              aria-checked={optics.drift}
              className={`orb-switch${optics.drift ? " on" : ""}`}
              onClick={() => setOptic("drift", !optics.drift)}
            />
          </div>
        </div>
      ) : null}

      {/* Day panel (bottom-right) */}
      {!zen ? (
        <YearOrbitPanel
          date={selectedDate}
          items={dayPlans}
          goals={goals}
          goalsError={goalDeadlinesError}
          googleItems={dayGoogle}
          onSelectDate={onSelectDate}
          onToggleCompleted={onToggleCompleted}
          onToggleGoal={onToggleGoal}
          onEditPlan={onEditPlan}
          onDeletePlan={onDeletePlan}
          onQuickAdd={onQuickAdd}
        />
      ) : null}

      {/* Edge arrows: previous/next day */}
      {!zen ? (
        <>
          <button
            type="button"
            data-orbit-ui
            className="orb-edge-arrow orb-edge-left"
            onClick={() => onSelectDate(addDays(selectedDate, -1))}
            aria-label="Dia anterior"
            title="Dia anterior"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-orbit-ui
            className="orb-edge-arrow orb-edge-right"
            onClick={() => onSelectDate(addDays(selectedDate, 1))}
            aria-label="Próximo dia"
            title="Próximo dia"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </>
      ) : null}

      {/* Bottom hint */}
      {!zen ? (
        <div data-orbit-ui className="orb-hud pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 px-4 pb-3 sm:px-6">
          <span className="orb-hint">{readout}</span>
          <span className="orb-hint orb-hint-right">{pendingNodeCount} NÓS ORBITAIS ATIVOS</span>
        </div>
      ) : null}
    </div>
  );
}
