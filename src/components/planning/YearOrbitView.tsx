"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight, LocateFixed, Orbit, X } from "lucide-react";
import type { WeeklyPlanItem } from "@/types";
import {
  addDays,
  isoKey,
  todayIso,
} from "@/lib/planning/dates";

/**
 * "Ano" view — radial year calendar (port of the ORBITAL CodePen dial into
 * EnergyOS). Days sit on a ring; plans appear as glowing nodes on their day.
 * Reads the SAME WeeklyPlanItem[] the Mês/Semana/Dia views use and only
 * reports day selection upward — all mutations happen in the shared side
 * panel, so every view stays in sync.
 */

interface YearOrbitViewProps {
  year: number;
  /** Plans already filtered to the visible year (planDate within Jan–Dec). */
  plans: WeeklyPlanItem[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  /** Called when WebGL is unavailable — parent switches to the month view. */
  onFallback?: () => void;
}

/* ------------------------------------------------------------------ */
/* Calendar model (local-date arithmetic, no TZ pitfalls)              */
/* ------------------------------------------------------------------ */

const MONTHS_PT = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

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
}

function getISOWeek(year: number, month: number, day: number): number {
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

function buildYearDays(year: number): { days: DialDay[]; indexByKey: Map<string, number> } {
  const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  const days: DialDay[] = [];
  const indexByKey = new Map<string, number>();
  for (let i = 0; i < daysInYear; i++) {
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
      weekdayShort: WEEKDAYS_SHORT[weekday],
      isMonday: weekday === 1,
      isoWeek: `SEM${String(getISOWeek(y, m, day)).padStart(2, "0")}`,
      angle: (i / daysInYear) * Math.PI * 2,
    });
    indexByKey.set(key, i);
  }
  return { days, indexByKey };
}

const FALLBACK_COLORS = ["#ff8a5c", "#7dd3fc", "#c084fc", "#34d399", "#fbbf24", "#f472b6"];
const MAX_NODES_PER_DAY = 10;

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
    color: plan.color || FALLBACK_COLORS[index % FALLBACK_COLORS.length],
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
const LOW_STAR_COUNT = 2600;
const HIGH_STAR_COUNT = 7000;

export function YearOrbitView({ year, plans, selectedDate, onSelectDate, onFallback }: YearOrbitViewProps) {
  const reduced = useReducedMotion();
  const mountRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<EngineApi | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [opticsOpen, setOpticsOpen] = useState(false);
  const [tilt, setTilt] = useState(54);
  const [blur, setBlur] = useState(1.15);
  const hoverThrottle = useRef(0);

  const { days, indexByKey } = useMemo(() => buildYearDays(year), [year]);
  const todayKey = useMemo(() => todayIso(), []);

  // Group plans by day — recurring occurrences already carry their own
  // planDate (expanded server-side per week), so every occurrence lands here.
  const tasksByDay = useMemo(() => {
    const map = new Map<string, DialTask[]>();
    for (const plan of plans) {
      if (!plan.planDate) continue;
      const list = map.get(plan.planDate) ?? [];
      if (list.length < MAX_NODES_PER_DAY) list.push(planToDialTask(plan, list.length));
      else {
        // Keep the earliest-scheduled overflow marker out — just cap silently.
      }
      map.set(plan.planDate, list);
    }
    return map;
  }, [plans]);

  const selectedIndex = indexByKey.get(selectedDate) ?? indexByKey.get(todayKey) ?? 0;
  const activeMonth = days[selectedIndex]?.month ?? 0;

  // Latest-callback ref so pointer handlers never go stale.
  const onSelectDateRef = useRef(onSelectDate);
  useEffect(() => {
    onSelectDateRef.current = onSelectDate;
  }, [onSelectDate]);

  /* ---------------- engine lifecycle ---------------- */

  interface EngineApi {
    setSelected(key: string, immediate?: boolean): void;
    setHovered(key: string | null): void;
    setTasks(map: Map<string, DialTask[]>): void;
    pickDay(clientX: number, clientY: number): DialDay | null;
    updateOptics(t: number, b: number): void;
    dispose(): void;
  }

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
    // Probe: some environments construct but fail on first render.
    try {
      const gl = renderer.getContext();
      if (!gl) throw new Error("no gl");
    } catch {
      renderer.dispose();
      failWebGL();
      return;
    }

    const reducedMotion = reduced ?? false;
    const pixelRatioCap = 2;
    const dpr = Math.min(window.devicePixelRatio || 1, pixelRatioCap);

    renderer.setPixelRatio(dpr);
    mountEl.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.cursor = "grab";

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050608);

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
    const discMat = new THREE.MeshBasicMaterial({ map: dialTexture });
    const discGroup = new THREE.Group();
    const discMesh = new THREE.Mesh(discGeo, discMat);
    discGroup.add(discMesh);
    scene.add(discGroup);

    /* ---- starfield ---- */
    const lowSpec =
      (navigator.hardwareConcurrency ?? 8) <= 4 ||
      Math.min(window.innerWidth, window.innerHeight) < 520;
    const starCount = lowSpec ? LOW_STAR_COUNT : HIGH_STAR_COUNT;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    const starSize = new Float32Array(starCount);
    const starPhase = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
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
        uShimmer: { value: reducedMotion ? 0 : 1 },
        uPixelRatio: { value: dpr },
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
          gl_FragColor = vec4(vColor, soft * vAlpha * 0.78);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const starPoints = new THREE.Points(starGeo, starMat);
    discGroup.add(starPoints);

    /* ---- post-processing (skipped on low-spec) ---- */
    let renderTarget: THREE.WebGLRenderTarget | null = null;
    let postScene: THREE.Scene | null = null;
    let postCamera: THREE.OrthographicCamera | null = null;
    let postMat: THREE.ShaderMaterial | null = null;
    let postGeo: THREE.PlaneGeometry | null = null;
    const usePost = !lowSpec;
    if (usePost) {
      renderTarget = new THREE.WebGLRenderTarget(
        Math.max(2, Math.floor(mountEl.clientWidth * dpr)),
        Math.max(2, Math.floor(mountEl.clientHeight * dpr)),
        { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat },
      );
      postScene = new THREE.Scene();
      postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      postGeo = new THREE.PlaneGeometry(2, 2);
      postMat = new THREE.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: renderTarget.texture },
          uResolution: { value: new THREE.Vector2(mountEl.clientWidth, mountEl.clientHeight) },
          uFocusY: { value: 0.5 },
          uBlurAmount: { value: 1.15 },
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
            float grain = (hash(vUv * uResolution + fract(uTime) * 100.0) - 0.5) * 0.018;
            float vig = 1.0 - smoothstep(0.55, 1.25, length((vUv - 0.5) * vec2(1.1, 1.0)));
            col.rgb = col.rgb * mix(0.84, 1.04, vig) + grain;
            gl_FragColor = col;
          }`,
      });
      postScene.add(new THREE.Mesh(postGeo, postMat));
    }

    /* ---- mutable engine state ---- */
    const state = {
      selectedKey: selectedDate,
      hoveredKey: null as string | null,
      tasks: new Map<string, DialTask[]>(),
      optics: { tiltDeg: 54, blur: 1.15 },
    };
    let currentRotation = 0;
    let targetRotation = 0;
    let rafId = 0;
    let disposed = false;

    const accentColor = () =>
      getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#f59e0b";

    function truncate(text: string, maxWidth: number): string {
      if (dctx.measureText(text).width <= maxWidth) return text;
      let s = text;
      while (s.length > 1 && dctx.measureText(s + "…").width > maxWidth) s = s.slice(0, -1);
      return s.trimEnd() + "…";
    }

    function drawDialTexture() {
      dctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
      dctx.fillStyle = "#07080b";
      dctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      const bg = dctx.createRadialGradient(HALF, HALF, HALF * 0.1, HALF, HALF, HALF * 0.98);
      bg.addColorStop(0, "#0a0c10");
      bg.addColorStop(0.62, "#06070a");
      bg.addColorStop(1, "#030406");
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
        dctx.strokeStyle = ring % 2 === 0 ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.075)";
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
      dctx.strokeStyle = "rgba(255,255,255,0.07)";
      dctx.lineWidth = 1.2;
      dctx.stroke();

      const selIdx = indexByKey.get(state.selectedKey);
      const activeMonth = selIdx !== undefined ? days[selIdx].month : new Date().getMonth();
      const todayKeyLocal = todayKey;

      for (const dayData of days) {
        const theta = dayData.angle;
        const isSelected = dayData.key === state.selectedKey;
        const isToday = dayData.key === todayKeyLocal;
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
          if (isSelected) { dctx.strokeStyle = `${accent}60`; dctx.lineWidth = 3.5; }
          else if (isToday) { dctx.strokeStyle = "rgba(244,114,182,0.30)"; dctx.lineWidth = 2.8; }
          else { dctx.strokeStyle = "rgba(255,255,255,0.16)"; dctx.lineWidth = 2; }
          dctx.stroke();
        }

        if (dayData.day === 6) {
          dctx.save();
          dctx.translate(rMonth, 0);
          dctx.rotate(-Math.PI / 2);
          dctx.font = '600 40px "Inter", sans-serif';
          dctx.fillStyle = dayData.month === activeMonth ? "#f8fafc" : "rgba(255,255,255,0.72)";
          dctx.textAlign = "center";
          dctx.textBaseline = "middle";
          dctx.fillText(dayData.monthShort, 0, 0);
          dctx.restore();
        }

        if (dayData.isMonday) {
          dctx.beginPath();
          dctx.moveTo(rCW + 8, 0);
          dctx.lineTo(rDateNum - 14, 0);
          dctx.strokeStyle = "rgba(255,255,255,0.42)";
          dctx.lineWidth = 1.4;
          dctx.stroke();
          dctx.beginPath();
          dctx.arc(rDateNum - 14, 0, 3.2, 0, Math.PI * 2);
          dctx.fillStyle = "#e5e7eb";
          dctx.fill();
          dctx.font = '400 14px "IBM Plex Mono", "DM Mono", monospace';
          dctx.fillStyle = "rgba(255,255,255,0.55)";
          dctx.textAlign = "right";
          dctx.textBaseline = "middle";
          dctx.fillText(dayData.isoWeek, rCW, 0);
        }

        if (isToday) {
          // Today indicator ring around the date number.
          dctx.beginPath();
          dctx.arc(rDateNum + 14, 0, 25, 0, Math.PI * 2);
          dctx.fillStyle = isSelected ? "rgba(251,191,36,0.16)" : "rgba(244,114,182,0.14)";
          dctx.fill();
          dctx.strokeStyle = isSelected ? "#fbbf24" : "#f472b6";
          dctx.lineWidth = 2.5;
          dctx.stroke();
        }

        dctx.font = isSelected || isToday
          ? '600 17px "IBM Plex Mono", "DM Mono", monospace'
          : '400 15.5px "IBM Plex Mono", "DM Mono", monospace';
        dctx.fillStyle = isSelected ? accent : isToday ? "#f472b6" : hasTasks ? "#f1f5f9" : "rgba(255,255,255,0.58)";
        dctx.textAlign = "left";
        dctx.textBaseline = "middle";
        dctx.fillText(dayData.dayPad, rDateNum, 0);

        dctx.font = '300 14.5px "Inter", sans-serif';
        dctx.fillStyle = isSelected
          ? "#f8fafc"
          : dayData.weekday === 0 || dayData.weekday === 6
            ? "rgba(255,255,255,0.45)"
            : "rgba(255,255,255,0.65)";
        dctx.fillText(dayData.weekdayShort, rDateDay, 0);

        if (isToday && !hasTasks) {
          dctx.font = '500 13px "IBM Plex Mono", "DM Mono", monospace';
          dctx.fillStyle = "rgba(244,114,182,0.9)";
          dctx.fillText("HOJE", rEventStart, 0);
        }

        if (hasTasks) {
          const count = dayTasks.length;
          const spread = count <= 2 ? 0.014 : Math.min(0.032, 0.014 + count * 0.003);
          dayTasks.forEach((task, index) => {
            const offsetAngle = (index - (count - 1) / 2) * spread;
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
              // Done = hollow ring
              dctx.beginPath();
              dctx.arc(nodeRadius, 0, 5.5, 0, Math.PI * 2);
              dctx.strokeStyle = nodeColor;
              dctx.lineWidth = 2;
              dctx.stroke();
            } else {
              // Pending = glowing dot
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
            dctx.font = '400 15px "Inter", sans-serif';
            dctx.fillStyle = task.done ? "rgba(255,255,255,0.34)" : "rgba(241,245,249,0.92)";
            dctx.textAlign = "left";
            dctx.textBaseline = "middle";
            const timePrefix = task.time ? `${task.time} · ` : "";
            const labelText = truncate(`${timePrefix}${task.title}`, HALF * 0.29);
            dctx.fillText(labelText, labelStart, 0);
            dctx.restore();
          });
        }
        dctx.restore();
      }
      dialTexture.needsUpdate = true;
    }

    function updateCameraFromTilt() {
      const tiltRad = (state.optics.tiltDeg * Math.PI) / 180;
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
      // Day i is drawn at texture angle days[i].angle; the camera faces the
      // +x axis (world angle 0), so we need currentRotation + angle ≡ 0.
      const desired = -days[index].angle;
      let diff = desired - currentRotation;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      targetRotation = currentRotation + diff;
      if (immediate) currentRotation = targetRotation;
    }

    function resize() {
      const w = mountEl.clientWidth || 1;
      const h = mountEl.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      if (renderTarget && usePost) {
        renderTarget.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
        postMat?.uniforms.uResolution.value.set(w, h);
      }
      starMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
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
      const hits = raycaster.intersectObject(discMesh);
      if (!hits.length) return null;
      const local = discGroup.worldToLocal(hits[0].point.clone());
      const radius = Math.hypot(local.x, local.y);
      if (radius < DISC_RADIUS * 0.2 || radius > DISC_RADIUS * 0.99) return null;
      let angle = Math.atan2(-local.y, local.x);
      if (angle < 0) angle += Math.PI * 2;
      const index = Math.round((angle / (Math.PI * 2)) * days.length) % days.length;
      return days[index];
    }

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragMoved = false;
      lastPointerY = e.clientY;
      downX = e.clientX;
      downY = e.clientY;
      renderer.domElement.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      // Ignore hovers over the HTML overlays (buttons, sliders, month strip).
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("[data-orbit-ui]")) {
        if (state.hoveredKey !== null) {
          state.hoveredKey = null;
          drawDialTexture();
        }
        setTooltip(null);
        return;
      }
      if (isDragging) {
        const dy = e.clientY - lastPointerY;
        if (Math.abs(dy) > 2 || Math.hypot(e.clientX - downX, e.clientY - downY) > 4) dragMoved = true;
        lastPointerY = e.clientY;
        targetRotation -= dy * 0.0022;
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
      }
      isDragging = false;
      try { renderer.domElement.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
    };
    // No wheel handler — page scroll must keep working when the cursor is
    // over the canvas (drag-to-rotate covers rotation).

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    /* ---- resize / visibility ---- */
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
      if (!visible) return; // pause when tab hidden
      const elapsed = clock.getElapsedTime();
      currentRotation += (targetRotation - currentRotation) * 0.085;
      discGroup.rotation.z = currentRotation;
      starMat.uniforms.uTime.value = elapsed;
      if (postMat) postMat.uniforms.uTime.value = elapsed;
      if (usePost && renderTarget && postScene && postCamera && postMat) {
        renderer.setRenderTarget(renderTarget);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        renderer.render(postScene, postCamera);
      } else {
        renderer.render(scene, camera);
      }
    }
    animate();

    /* ---- public api ---- */
    engineRef.current = {
      setSelected(key, immediate = false) {
        state.selectedKey = key;
        drawDialTexture();
        focusDateOnDial(key, immediate);
      },
      setHovered(key) {
        if (state.hoveredKey === key) return;
        state.hoveredKey = key;
        drawDialTexture();
      },
      setTasks(map) {
        state.tasks = map;
        drawDialTexture();
      },
      pickDay(clientX, clientY) {
        return getDateFromPointer(clientX, clientY);
      },
      updateOptics(t, b) {
        state.optics.tiltDeg = t;
        state.optics.blur = b;
        updateCameraFromTilt();
        if (postMat) postMat.uniforms.uBlurAmount.value = b;
      },
      dispose() {
        disposed = true;
        cancelAnimationFrame(rafId);
        ro.disconnect();
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        // Dispose GPU resources
        discGeo.dispose();
        discMat.dispose();
        dialTexture.dispose();
        starGeo.dispose();
        starMat.dispose();
        postGeo?.dispose();
        postMat?.dispose();
        renderTarget?.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        engineRef.current = null;
      },
    } satisfies EngineApi;

    // Initial draw once webfonts settle so labels use the right typeface.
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
    engineRef.current?.updateOptics(tilt, blur);
  }, [tilt, blur]);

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
  const goMonth = useCallback(
    (monthIndex: number) => {
      const now = new Date();
      const isCurrent = year === now.getFullYear() && monthIndex === now.getMonth();
      onSelectDate(isCurrent ? todayIso() : isoKey(year, monthIndex + 1, 1));
    },
    [onSelectDate, year],
  );

  if (webglFailed) {
    return (
      <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
        <p className="text-sm text-[var(--text-secondary)]">
          A visualização anual precisa de WebGL, que não está disponível neste navegador.
        </p>
        {onFallback ? (
          <button
            type="button"
            onClick={onFallback}
            className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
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
      className="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[#050608] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      role="application"
      aria-label={`Calendário anual ${year}. Use as setas para mover o dia selecionado.`}
    >
      {/* WebGL canvas mount */}
      <div ref={mountRef} className="relative min-h-0 flex-1" />

      {/* Hover tooltip */}
      {tooltip ? (
        <div
          className="pointer-events-none absolute z-20 rounded-lg border border-white/15 bg-black/80 px-2.5 py-1.5 font-mono text-[11px] text-white backdrop-blur-sm"
          style={{ left: tooltip.x + 12, top: tooltip.y - 10, transform: "translateY(-50%)" }}
        >
          {tooltip.text}
        </div>
      ) : null}

      {/* Top overlay: year + controls */}
      <div data-orbit-ui className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex items-center gap-2">
          <span className="rounded-full border border-white/10 bg-black/50 px-3 py-1 font-mono text-[11px] font-semibold tracking-[0.14em] text-white backdrop-blur-md">
            ANO · {year}
          </span>
          <button
            type="button"
            onClick={goToday}
            className="flex items-center gap-1 rounded-full border border-white/10 bg-black/50 px-3 py-1 font-mono text-[10px] font-semibold tracking-wider text-white/80 backdrop-blur-md transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <LocateFixed size={11} aria-hidden="true" /> HOJE
          </button>
        </div>
        <button
          type="button"
          onClick={() => setOpticsOpen((o) => !o)}
          aria-expanded={opticsOpen}
          className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/10 bg-black/50 px-3 py-1 font-mono text-[10px] font-semibold tracking-wider text-white/80 backdrop-blur-md transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <Orbit size={11} aria-hidden="true" /> ÓTICA
        </button>
      </div>

      {/* Optics popover (tilt + blur only — cheap subset) */}
      {opticsOpen ? (
        <div data-orbit-ui className="absolute right-3 top-12 z-30 w-56 rounded-xl border border-white/10 bg-black/70 p-3 backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-white/60">Ótica</span>
            <button type="button" onClick={() => setOpticsOpen(false)} aria-label="Fechar ótica" className="text-white/50 hover:text-white">
              <X size={13} />
            </button>
          </div>
          <label className="mb-2 block">
            <span className="mb-1 flex justify-between text-[11px] text-white/70">
              <span>Inclinação</span><span className="font-mono">{tilt}°</span>
            </span>
            <input type="range" min={15} max={72} value={tilt} onChange={(e) => setTilt(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
          </label>
          <label className="block">
            <span className="mb-1 flex justify-between text-[11px] text-white/70">
              <span>Desfoque</span><span className="font-mono">{blur.toFixed(2)}</span>
            </span>
            <input type="range" min={0} max={250} value={Math.round(blur * 100)} onChange={(e) => setBlur(Number(e.target.value) / 100)} className="w-full accent-[var(--accent)]" />
          </label>
        </div>
      ) : null}

      {/* Month shortcuts */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3">
        <div data-orbit-ui className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-white/10 bg-black/50 px-1.5 py-1 backdrop-blur-md [scrollbar-width:none]">
          {MONTHS_PT.map((m, i) => (
            <button
              key={m}
              type="button"
              onClick={() => goMonth(i)}
              aria-label={`Ir para ${m} de ${year}`}
              className={`rounded-full px-2 py-1 font-mono text-[10px] font-semibold tracking-wider transition ${
                i === activeMonth ? "bg-white text-black" : "text-white/60 hover:text-white"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Edge arrows for day stepping (mouse users) */}
      <button
        type="button"
        data-orbit-ui
        onClick={() => onSelectDate(addDays(selectedDate, -1))}
        aria-label="Dia anterior"
        className="absolute left-2 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-white/10 bg-black/50 text-white/70 backdrop-blur-md transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
      >
        <ChevronLeft size={16} />
      </button>
      <button
        type="button"
        data-orbit-ui
        onClick={() => onSelectDate(addDays(selectedDate, 1))}
        aria-label="Próximo dia"
        className="absolute right-2 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-white/10 bg-black/50 text-white/70 backdrop-blur-md transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
