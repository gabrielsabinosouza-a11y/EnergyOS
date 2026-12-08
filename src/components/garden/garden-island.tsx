"use client";

/**
 * GardenIsland — the interactive 3D garden for "Meu jardim".
 *
 * Owns the DOM (canvas, control buttons, floating label) and lazy-imports the
 * three.js engine (garden-scene.ts) so the rest of the app never pays for it.
 * Falls back to the previous 2D garden when WebGL is unavailable or the
 * context is lost.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Minus, Mountain, Plane, Plus, RotateCcw, Sparkles } from "lucide-react";import { getActiveSeason } from "@/config/seasons";
import { ENERGY_CONFIGS, isGardenDead, mapGrowthStageToEnergyStage, type EnergyType } from "@/lib/energy-assets";
import { energyStageToAuraStage, auraStageImageCandidates } from "@/lib/aura-images";
import { IsometricGarden } from "@/components/isometric-garden";
import type { GardenEntry } from "@/lib/db/focus";
import type { GardenSceneApi, GardenTreeSpec } from "./garden-scene";

export interface GardenIslandProps {
  /** Energies shown (the selected period, or everything). */
  entries: GardenEntry[];
  /** Every energy ever planted: only used to keep tree slots stable. */
  allEntries: GardenEntry[];
  /** Stable per-user seed for the island's shape. */
  seed: string;
  onEntryClick: (entry: GardenEntry) => void;
  /** When it changes, the camera flies to that tree (list → 3D selection). */
  flyTarget: { id: number; nonce: number } | null;
}

/** Deterministic 32-bit hash of a string → island seed. */
function seedFrom(text: string): number {
  let h = 2166136261 | 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100000;
}

/** Island radius for a tree count: a small starter island that grows outward. */
function islandRadiusFor(count: number): number {
  // cap 60: slot radii grow as 0.5 + 1.18·√slot, so up to ~2400 trees stay
  // inside R - 0.75 without clamping (clamping would pile trees on the rim)
  return Math.min(60, 4.2 + 1.55 * Math.sqrt(count));
}

/** Parse "#rrggbb" (an aura's accent) to a hex number. */
function hexToInt(hex: string | undefined): number {
  const n = parseInt((hex ?? "#6bffb8").replace("#", ""), 16);
  return Number.isFinite(n) ? n : 0x6bffb8;
}

export function GardenIsland({ entries, allEntries, seed, onEntryClick, flyTarget }: GardenIslandProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<GardenSceneApi | null>(null);
  const [sceneNonce, setSceneNonce] = useState(0);   // bumped when the engine is ready
  const [failed, setFailed] = useState(false);
  const [atHome, setAtHome] = useState(true);
  const [lowEffects, setLowEffects] = useState(false);
  const reduced = useReducedMotion() ?? false;
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const christmas = useMemo(() => getActiveSeason()?.id === "christmas", []);

  // Stable slots: order every energy ever planted oldest → newest; a tree's
  // slot never changes, so adding energies never moves the existing ones.
  const slotById = useMemo(() => {
    const sorted = [...allEntries].sort(
      (a, b) => new Date(a.plantedAt).getTime() - new Date(b.plantedAt).getTime() || a.id - b.id,
    );
    return new Map(sorted.map((e, i) => [e.id, i]));
  }, [allEntries]);

  const entryById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const hoveredEntry = hoveredId !== null ? entryById.get(hoveredId) ?? null : null;

  // Keep callbacks current without rebuilding the engine.
  const entryByIdRef = useRef(entryById);
  const onEntryClickRef = useRef(onEntryClick);
  useEffect(() => {
    entryByIdRef.current = entryById;
    onEntryClickRef.current = onEntryClick;
  }, [entryById, onEntryClick]);

  const specs = useMemo<GardenTreeSpec[]>(() => {
    return entries.map((entry) => {
      const auraId = entry.auraId || entry.energyType;
      const cfg = ENERGY_CONFIGS[auraId as EnergyType] ?? ENERGY_CONFIGS[entry.energyType as EnergyType];
      const stage = energyStageToAuraStage(mapGrowthStageToEnergyStage(entry.growthStage, entry.status));
      return {
        id: entry.id,
        slot: slotById.get(entry.id) ?? 0,
        candidates: auraStageImageCandidates(auraId, stage, cfg),
        tint: hexToInt(cfg?.accent),
        scale: stage === "begin" ? 0.62 : stage === "mid" ? 0.82 : stage === "die" ? 0.85 : 1,
        dim: isGardenDead(entry.status),
      };
    });
  }, [entries, slotById]);

  const radius = useMemo(() => islandRadiusFor(entries.length), [entries.length]);

  // Engine lifecycle: lazy-import, build, dispose on leave.
  useEffect(() => {
    let disposed = false;
    const canvas = canvasRef.current, container = containerRef.current, labelLayer = labelLayerRef.current;
    if (!canvas || !container || !labelLayer) return;

    import("./garden-scene")
      .then(({ createGardenScene }) => {
        if (disposed) return;
        const api = createGardenScene({
          canvas,
          container,
          seed: seedFrom(seed),
          reducedMotion: reduced,
          lowEffects,
          christmas,
          callbacks: {
            onHover: (id) => setHoveredId(id),
            onSelect: (id) => {
              const entry = entryByIdRef.current.get(id);
              if (entry) onEntryClickRef.current(entry);
            },
            onHomeChange: setAtHome,
            onContextLost: () => setFailed(true),
          },
        });
        apiRef.current = api;
        api.setLabelElement(labelRef.current);
        setSceneNonce((n) => n + 1);
      })
      .catch((error) => {
        if (!disposed) {
          console.warn("GardenIsland: the 3D island could not start; showing the flat garden instead.", error);
          setFailed(true);
        }
      });

    return () => {
      disposed = true;
      apiRef.current?.dispose();
      apiRef.current = null;
    };
    // lowEffects/reduced/christmas changes rebuild the engine (cheap: state only flips by user action)
  }, [seed, lowEffects, reduced, christmas]);

  // Feed the trees to the engine whenever the data changes.
  useEffect(() => {
    const api = apiRef.current;
    if (!api || sceneNonce === 0) return;
    api.setTrees(specs, radius);
    api.setEmptyMarker(entries.length === 0);
  }, [specs, radius, entries.length, sceneNonce]);

  useEffect(() => {
    apiRef.current?.setLabelElement(labelRef.current);
  }, [sceneNonce, hoveredEntry]);

  // List → 3D: fly to the requested tree.
  useEffect(() => {
    if (!flyTarget || sceneNonce === 0) return;
    apiRef.current?.flyTo(flyTarget.id);
  }, [flyTarget, sceneNonce]);

  const btn = (extra = "") =>
    `grid h-9 w-9 place-items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)]/90 text-[var(--text-muted)] backdrop-blur transition-colors hover:border-[var(--border-strong)] hover:text-[var(--accent)] disabled:opacity-40 ${extra}`;

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

  if (failed) {
    return (
      <div>
        <p className="mb-2 text-center text-xs text-[var(--text-faint)]">
          Não foi possível abrir o jardim em 3D neste navegador — mostrando a visão plana.
        </p>
        <IsometricGarden entries={entries} onEntryClick={onEntryClick} />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="panel relative overflow-hidden p-0"
      style={{ height: "min(60svh, 560px)", minHeight: 360 }}
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label={`Seu jardim em 3D com ${entries.length} energias plantadas. Setas giram e inclinam, mais e menos aproximam, clique seleciona uma energia, duplo clique voa até ela.`}
        className="absolute inset-0 block h-full w-full cursor-grab outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        style={{ touchAction: "none" }}
      />

      {/* floating label of the hovered tree (positioned by the engine) */}
      <div ref={labelLayerRef} className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          ref={labelRef}
          className="absolute left-0 top-0 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-center shadow-xl"
          style={{ visibility: "hidden" }}
        >
          {hoveredEntry && (() => {
            const auraId = hoveredEntry.auraId || hoveredEntry.energyType;
            const cfg = ENERGY_CONFIGS[auraId as EnergyType] ?? ENERGY_CONFIGS[hoveredEntry.energyType as EnergyType];
            const isDead = isGardenDead(hoveredEntry.status);
            return (
              <>
                <span className="block text-[10px] font-bold" style={{ color: cfg?.accent }}>{cfg?.label}</span>
                <span className="block text-[9px] text-[var(--text-muted)]">
                  {fmtDate(hoveredEntry.plantedAt)} · {hoveredEntry.durationMinutes}min de foco
                </span>
                {isDead && <span className="block text-[9px] text-red-400">Sessão abandonada</span>}
              </>
            );
          })()}
        </div>
      </div>

      {/* controls */}
      <div className="absolute right-3 top-3 flex flex-col gap-1.5">
        <button type="button" className={btn()} title="Visão aérea" aria-label="Visão aérea" onClick={() => apiRef.current?.preset("aerial")}>
          <Plane size={15} />
        </button>
        <button type="button" className={btn()} title="Visão de perto" aria-label="Visão de perto" onClick={() => apiRef.current?.preset("close")}>
          <Mountain size={15} />
        </button>
        <button type="button" className={btn()} title="Aproximar" aria-label="Aproximar" onClick={() => apiRef.current?.zoom(1)}>
          <Plus size={15} />
        </button>
        <button type="button" className={btn()} title="Afastar" aria-label="Afastar" onClick={() => apiRef.current?.zoom(-1)}>
          <Minus size={15} />
        </button>
        <button
          type="button"
          className={btn()}
          title="Resetar visão"
          aria-label="Resetar visão"
          disabled={atHome}
          onClick={() => apiRef.current?.resetView()}
        >
          <RotateCcw size={15} />
        </button>
        <button
          type="button"
          className={btn(lowEffects ? "text-[var(--accent)]" : "")}
          title={lowEffects ? "Ativar efeitos (neve, balanço)" : "Modo leve (sem neve e sem balanço)"}
          aria-label={lowEffects ? "Ativar efeitos visuais" : "Ativar modo leve"}
          aria-pressed={lowEffects}
          onClick={() => setLowEffects((v) => !v)}
        >
          <Sparkles size={15} />
        </button>
      </div>

      {/* empty garden invitation */}
      {entries.length === 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-5 text-center">
          <p className="text-sm font-medium text-[var(--text-secondary)]">Seu jardim espera a primeira energia</p>
          <p className="mt-1 text-xs text-[var(--text-faint)]">Complete uma sessão de foco para plantar sua primeira energia.</p>
        </div>
      )}

      {/* hint */}
      {entries.length > 0 && (
        <p className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-[var(--text-faint)]">
          arraste para girar · role para aproximar · duplo clique voa até uma energia
        </p>
      )}
    </div>
  );
}
