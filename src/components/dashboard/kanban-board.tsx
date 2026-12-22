"use client";

import { useState, useMemo, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  pointerWithin,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  type DragEndEvent,
  type CollisionDetection,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Plus,
  X,
  Loader2,
  Check,
  Kanban,
  Calendar,
  Tag,
  User,
  AlertCircle,
  Trash2,
  Edit2,
  Clock,
  ChevronDown,
  Image as ImageIcon,
  Upload,
  ExternalLink,
} from "lucide-react";
import type { Category, KanbanTask, KanbanStatus, KanbanLabel, KanbanPriority } from "@/types";
import { categoryIcon, sortCategoriesForPicker } from "@/lib/categories";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui";
import { optimizeTaskImage, validateTaskImage } from "@/lib/kanban-image-upload";
import { api } from "@/lib/api-client";
import { useLanguage } from "@/lib/language-context";
import Image from "next/image";

const PRIORITY_COLORS: Record<KanbanPriority, string> = {
  low: "#6bffb8",
  medium: "#ffb86b",
  high: "#ff6b6b",
};

const LABEL_COLORS = [
  "#71d4ff",
  "#6bffb8",
  "#b69cff",
  "#ffb86b",
  "#ff9f6b",
  "#ff6b6b",
  "#ffd471",
  "#71ffb8",
];

function ReferenceImageField({
  imageUrl,
  onChange,
  onUploadingChange,
}: {
  imageUrl: string;
  onChange: (imageUrl: string | null, imagePath: string | null) => void;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewOpen, setViewOpen] = useState(false);

  const uploadFile = useCallback(async (file?: File) => {
    if (!file || uploading) return;
    const validationError = validateTaskImage(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setUploading(true);
    onUploadingChange?.(true);
    try {
      const optimized = await optimizeTaskImage(file);
      const uploaded = await api.uploadKanbanReferenceImage(optimized);
      onChange(uploaded.imageUrl, uploaded.imagePath);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível enviar a imagem.");
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }, [onChange, onUploadingChange, uploading]);

  return (
    <>
      <section
        aria-label="Imagem de referência"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void uploadFile(event.dataTransfer.files[0]);
        }}
        className={`rounded-2xl border bg-white/[.025] p-3 transition-all duration-200 ${
          dragging
            ? "border-cyan-300/70 bg-cyan-300/[.08] shadow-[0_0_28px_rgba(34,211,238,.18)]"
            : "border-white/[.08] hover:border-white/[.13]"
        }`}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--text)]">
              Imagem de referência
            </p>
            <p className="mt-0.5 text-[10px] text-[var(--text-faint)]">
              Uma imagem para suas ideias · até 5 MB
            </p>
          </div>

          {imageUrl && (
            <span className="rounded-full border border-cyan-200/10 bg-cyan-200/[.06] px-2 py-1 text-[9px] font-medium text-cyan-100/80">
              Anexada
            </span>
          )}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={(event) => void uploadFile(event.target.files?.[0])}
          className="sr-only"
          aria-label="Escolher imagem de referência"
        />

        {imageUrl ? (
          <div className="flex items-center gap-3 rounded-xl border border-white/[.06] bg-black/10 p-2.5">
            <motion.button
              type="button"
              onClick={() => setViewOpen(true)}
              aria-label="Ver imagem de referência em tamanho grande"
              whileHover={{ scale: 1.025 }}
              className="group relative h-16 w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#071225] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200"
            >
              <Image
                src={imageUrl}
                alt="Prévia da imagem de referência"
                fill
                sizes="80px"
                loading="lazy"
                unoptimized
                className="object-cover transition-transform duration-300 group-hover:scale-110"
              />
              <span className="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
                <ExternalLink size={15} />
              </span>
            </motion.button>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-200">
                Referência visual anexada
              </p>
              <p className="mt-1 text-[10px] text-slate-500">
                Não aparece como miniatura no quadro.
              </p>
            </div>

            <div className="flex shrink-0 flex-col gap-1.5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1.5 text-[10px] text-slate-300 transition hover:border-cyan-200/25 hover:bg-cyan-200/[.06] hover:text-cyan-100 disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Upload size={11} />
                )}
                Trocar
              </button>

              <button
                type="button"
                onClick={() => {
                  onChange(null, null);
                  setError(null);
                }}
                disabled={uploading}
                className="rounded-lg px-2 py-1 text-[10px] text-slate-500 transition hover:bg-red-400/[.07] hover:text-red-300 disabled:opacity-50"
              >
                Remover
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="flex min-h-[106px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/[.13] bg-[#071225]/35 px-4 py-4 text-center transition hover:border-cyan-200/35 hover:bg-cyan-200/[.035] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 disabled:cursor-wait"
          >
            {uploading ? (
              <Loader2 size={18} className="animate-spin text-cyan-200" />
            ) : (
              <span className="grid h-9 w-9 place-items-center rounded-xl border border-cyan-200/10 bg-cyan-200/[.06] text-cyan-100">
                <ImageIcon size={16} />
              </span>
            )}

            <span className="text-xs font-medium text-slate-300">
              {uploading
                ? "Preparando imagem…"
                : dragging
                  ? "Solte para anexar"
                  : "Arraste uma imagem ou clique para escolher"}
            </span>

            {!uploading && (
              <span className="text-[10px] text-slate-500">
                PNG · JPG · WEBP
              </span>
            )}
          </button>
        )}

        {uploading && imageUrl && (
          <p className="mt-2 flex items-center gap-1.5 text-[10px] text-cyan-100/80">
            <Loader2 size={11} className="animate-spin" />
            Enviando substituição…
          </p>
        )}

        {error && (
          <p className="mt-2 text-xs text-red-300" role="alert">
            {error}
          </p>
        )}
      </section>


      <AnimatePresence>
        {viewOpen && imageUrl && (
          <Modal onClose={() => setViewOpen(false)} surface="glass" zIndex={1100} panelClassName="w-full max-w-5xl overflow-hidden rounded-2xl border border-white/10 bg-[#06101f]/95 p-3 shadow-2xl backdrop-blur-2xl">
            <motion.div initial={{ opacity: 0, scale: .97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .97 }} className="relative h-[min(78dvh,760px)] w-full">
              <Image src={imageUrl} alt="Imagem de referência em tamanho completo" fill sizes="(max-width: 1024px) 96vw, 1200px" priority unoptimized className="object-contain" />
            </motion.div>
            <button type="button" onClick={() => setViewOpen(false)} className="absolute right-5 top-5 grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-black/50 text-white backdrop-blur hover:bg-black/75" aria-label="Fechar visualização"><X size={17} /></button>
          </Modal>
        )}
      </AnimatePresence>
    </>
  );
}

interface KanbanBoardProps {
  tasks: KanbanTask[];
  labels: KanbanLabel[];
  categories: Category[];
  onMove: (id: number, newStatus: KanbanStatus, newPosition: number) => Promise<void>;
  onCreate: (task: Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">) => Promise<void>;
  onUpdate: (id: number, task: Partial<Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">>) => Promise<void>;
  onDelete: (id: number) => void;
  onCreateLabel: (name: string, color: string) => Promise<KanbanLabel>;
  onDeleteLabel: (id: number) => Promise<void>;
}

function TaskCardContent({ task, labels }: { task: KanbanTask; labels: KanbanLabel[] }) {
  const taskLabelObjects = useMemo(() => {
    return task.labels
      .map((labelName) => labels.find((l) => l.name === labelName))
      .filter(Boolean) as KanbanLabel[];
  }, [task.labels, labels]);

  const isOverdue = useMemo(() => {
    if (!task.dueDate) return false;
    const due = new Date(task.dueDate + "T00:00:00");
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due < today;
  }, [task.dueDate]);

  const formatDate = (dateStr: string | undefined) => {
    if (!dateStr) return "";
    const date = new Date(dateStr + "T00:00:00");
    return date.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
  };

  return (
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-[var(--text)] truncate">{task.title}</p>
          <span
            className="text-[10px] font-medium px-1.5 py-0.5 rounded-full"
            style={{
              background: PRIORITY_COLORS[task.priority] + "20",
              color: PRIORITY_COLORS[task.priority],
            }}
          >
            {task.priority === "high" ? "Alta" : task.priority === "medium" ? "Média" : "Baixa"}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {task.imageUrl && (
            <div className="flex items-center gap-1">
              <ImageIcon
                size={12}
                className="text-[var(--accent)]"
                style={{ opacity: 0.7 }}
              />
            </div>
          )}
          {taskLabelObjects.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {taskLabelObjects.slice(0, 2).map((label) => (
                <span
                  key={label.id}
                  className="inline-block rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    background: label.color + "20",
                    color: label.color,
                  }}
                >
                  {label.name}
                </span>
              ))}
              {taskLabelObjects.length > 2 && (
                <span className="inline-block rounded-full px-2 py-0.5 text-[10px] font-medium bg-[var(--bg-tertiary)] text-[var(--text-faint)]">
                  +{taskLabelObjects.length - 2}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="mt-2 flex items-center gap-3 text-[10px] text-[var(--text-faint)]">
          {task.dueDate && (
            <span className={`flex items-center gap-1 ${isOverdue ? "text-amber-400" : ""}`}>
              <Calendar size={10} />
              {formatDate(task.dueDate)}
              {isOverdue && <AlertCircle size={10} className="text-red-400" />}
            </span>
          )}
          {task.assigneeId && (
            <span className="flex items-center gap-1">
              <User size={10} />
              User
            </span>
          )}
          <span
            className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[8px] font-medium"
            style={{
              color: task.category.color,
              background: `${task.category.color}1a`,
            }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: task.category.color }} />
            {task.category.name}
          </span>
        </div>
      </div>
  );
}

function SortableCard({
  task,
  onDelete,
  onEdit,
  labels,
  disabled,
}: {
  task: KanbanTask;
  onDelete: (id: number) => void;
  onEdit: (task: KanbanTask) => void;
  labels: KanbanLabel[];
  disabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: task.id,
    data: { status: task.status, task },
    disabled,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: transition ?? "transform 180ms cubic-bezier(.2,.8,.2,1)",
    opacity: isDragging ? 0.3 : 1,
    zIndex: isDragging ? 1000 : isOver ? 10 : 0,
    touchAction: "none" as const,
  };

  const handlePointerDownCapture = (event: React.PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, select, textarea, [contenteditable='true'], [role='button']")) {
      event.stopPropagation();
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onPointerDownCapture={handlePointerDownCapture}
      aria-label={`${task.title}. Arraste para mover entre colunas; use Espaço e as setas para reposicionar.`}
      className={`group relative mb-2 flex items-start gap-2 rounded-xl border p-3 transition-all duration-200 ${
        isDragging
          ? "border-cyan-300/60 bg-cyan-300/[.08] shadow-[0_12px_32px_rgba(34,211,238,.25),inset_0_0_20px_rgba(34,211,238,.08)] cursor-grabbing z-[1000]"
          : isOver
            ? "border-cyan-200/40 bg-cyan-200/[.04] shadow-[0_0_20px_rgba(34,211,238,.12)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] hover:border-[var(--border-strong)] hover:shadow-[0_4px_16px_rgba(0,0,0,.1)]"
      } cursor-grab active:cursor-grabbing`}
    >
      <TaskCardContent task={task} labels={labels} />

      <div className="flex shrink-0 flex-col gap-1 opacity-70 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onEdit(task);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="tap grid h-8 w-8 place-items-center rounded-lg text-[var(--text-faint)] transition-colors hover:bg-white/[.06] hover:text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200"
          title="Editar"
          aria-label={`Editar tarefa: ${task.title}`}
        >
          <Edit2 size={14} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete(task.id);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="tap grid h-8 w-8 place-items-center rounded-lg text-[var(--text-faint)] transition-colors hover:bg-red-400/[.08] hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300"
          title="Excluir"
          aria-label={`Excluir tarefa: ${task.title}`}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}

interface ColumnProps {
  status: KanbanStatus;
  label: string;
  color: string;
  tasks: KanbanTask[];
  labels: KanbanLabel[];
  isDropTarget?: boolean;
  placeholderIndex?: number | null;
  disabled?: boolean;

  onMove?: (
    id: number,
    newStatus: KanbanStatus,
    newPosition: number
  ) => Promise<void> | void;

  onUpdate?: (
    id: number,
    task: Partial<Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">>
  ) => Promise<void> | void;

  onAddTask: (status: KanbanStatus) => void;
  onDelete: (id: number) => void;
  onEdit: (task: KanbanTask) => void;
}


function Column({
  status,
  label,
  color,
  tasks,
  labels,
  isDropTarget = false,
  disabled = false,
  onAddTask,
  onDelete,
  onEdit,
}: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column-${status}`,
    data: { status },
  });
  // On mobile the three columns stack vertically — allow collapsing each one
  // so users don't face one endless scroll. Desktop (md+) always shows both.
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div
      ref={setNodeRef}
      style={{
        borderColor: isOver ? color : undefined,
        boxShadow: isOver ? `0 0 24px ${color}1c, inset 0 0 16px ${color}08` : undefined,
      }}
      className={`rounded-xl border bg-[var(--bg-tertiary)] p-3 transition-all duration-200 ${
        isOver
          ? `bg-white/[.04]`
          : "border-[var(--border-subtle)]"
      }`}
      data-status={status}
    >
      <div className="mb-3 flex items-center gap-2">
        <div
          className="w-2.5 h-2.5 rounded-full flex-shrink-0"
          style={{ background: color, boxShadow: `0 0 8px ${color}40` }}
        />
        <span className="text-[10px] font-semibold uppercase tracking-[.15em] text-[var(--text-muted)]">{label}</span>
        <span className="ml-auto flex items-center gap-1">
          <button
            onClick={() => onAddTask(status)}
            aria-label={`Adicionar tarefa em ${label}`}
            className="tap flex h-7 w-7 items-center justify-center text-[var(--text-faint)] hover:text-[var(--text)] transition-colors"
          >
            <Plus size={14} />
          </button>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-full ${
              tasks.length > 0 ? "bg-[var(--bg-surface-hover)] text-[var(--text-muted)]" : "text-[var(--text-faint)]"
            }`}
          >
            {tasks.length}
          </span>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expandir coluna ${label}` : `Recolher coluna ${label}`}
            className="tap flex h-7 w-7 items-center justify-center text-[var(--text-faint)] hover:text-[var(--text)] transition-colors md:hidden"
          >
            <ChevronDown size={14} className={`transition-transform duration-200 ${collapsed ? "" : "rotate-180"}`} />
          </button>
        </span>
      </div>

      {/* Collapsible body — hidden on mobile when collapsed, always shown on md+ */}
      <div className={collapsed ? "hidden md:block" : ""}>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div className="min-h-[80px] rounded-lg">
          {tasks.length === 0 && placeholderIndex === null ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center justify-center h-[80px] text-[var(--text-faint)]"
            >
              <Plus size={20} className="mb-1 opacity-50" />
              <span className="text-[10px]">Nenhuma tarefa ainda</span>
              <Button
                type="button"
                onClick={() => onAddTask(status)}
                variant="ghost"
                size="sm"
                className="mt-1 h-8 text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <Plus size={14} /> Adicionar tarefa
              </Button>
            </motion.div>
          ) : (
            <div>
              {placeholderIndex === 0 && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  aria-hidden="true"
                  className="mb-2 h-16 rounded-xl border-2 border-dashed border-cyan-300/50 bg-cyan-300/[.08] shadow-[inset_0_0_20px_rgba(34,211,238,.08)]"
                />
              )}
              {tasks.map((task, index) => (
                <div key={task.id}>
                  {placeholderIndex === index + 1 && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      aria-hidden="true"
                      className="mb-2 h-16 rounded-xl border-2 border-dashed border-cyan-300/50 bg-cyan-300/[.08] shadow-[inset_0_0_20px_rgba(34,211,238,.08)]"
                    />
                  )}
                <SortableCard
                  task={task}
                  onDelete={onDelete}
                  onEdit={() => onEdit(task)}
                  labels={labels}
                  disabled={disabled}
                />
                </div>
              ))}
            </div>
          )}
        </div>
      </SortableContext>
      </div>
    </div>
  );
}

interface TaskDetailModalProps {
  task: KanbanTask;
  labels: KanbanLabel[];
  categories: Category[];
  onClose: () => void;
  onSave: (task: Partial<Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">>) => Promise<void>;
  onDelete: (id: number) => void;
  onCreateLabel: (name: string, color: string) => Promise<KanbanLabel>;
}

function TaskDetailModal({ task, labels, categories, onClose, onSave, onDelete, onCreateLabel }: TaskDetailModalProps) {
  const sortedCategories = sortCategoriesForPicker(categories);
  const [editedTask, setEditedTask] = useState({
    title: task.title,
    description: task.description || "",
    categoryId: task.categoryId,
    labels: [...task.labels],
    dueDate: task.dueDate || "",
    priority: task.priority,
    imageUrl: task.imageUrl || "",
    imagePath: task.imagePath || "",
  });
  const [saving, setSaving] = useState(false);
  const [showLabelSelector, setShowLabelSelector] = useState(false);
  const [newLabelName, setNewLabelName] = useState("");
  const [newLabelColor, setNewLabelColor] = useState("#71d4ff");
  const [creatingLabel, setCreatingLabel] = useState(false);
  const setReferenceImage = useCallback((imageUrl: string | null, imagePath: string | null) => {
    setEditedTask((prev) => ({ ...prev, imageUrl: imageUrl ?? "", imagePath: imagePath ?? "" }));
  }, []);

  const toggleLabel = useCallback((labelName: string) => {
    setEditedTask((prev) => ({
      ...prev,
      labels: prev.labels.includes(labelName)
        ? prev.labels.filter((l) => l !== labelName)
        : [...prev.labels, labelName],
    }));
  }, []);

  const handleCreateLabel = useCallback(
    async () => {
      if (!newLabelName.trim()) return;
      setCreatingLabel(true);
      try {
        const label = await onCreateLabel(newLabelName.trim(), newLabelColor);
        toggleLabel(label.name);
        setNewLabelName("");
        setShowLabelSelector(false);
      } finally {
        setCreatingLabel(false);
      }
    },
    [newLabelName, newLabelColor, onCreateLabel, toggleLabel]
  );

  const handleSave = useCallback(
    async () => {
      setSaving(true);
      try {
        await onSave({
          title: editedTask.title,
          description: editedTask.description || undefined,
          categoryId: editedTask.categoryId,
          labels: editedTask.labels,
          dueDate: editedTask.dueDate || undefined,
          priority: editedTask.priority,
          imageUrl: editedTask.imageUrl || undefined,
          imagePath: editedTask.imagePath || undefined,
        });
        onClose();
      } finally {
        setSaving(false);
      }
    },
    [editedTask, onSave, onClose]
  );

  const availableLabels = useMemo(() => {
    return labels.filter((l) => !editedTask.labels.includes(l.name));
  }, [labels, editedTask.labels]);

  return (
    <Modal onClose={onClose}>
      <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="w-3 h-3 rounded-full"
              style={{
                background: task.category.color,
                boxShadow: `0 0 6px ${task.category.color}40`,
              }}
            />
            <span className="text-sm font-medium text-[var(--text)]">Editar Tarefa</span>
          </div>
          <button onClick={onClose} className="text-[var(--text-faint)] hover:text-[var(--text)]">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="text-[10px] text-[var(--text-faint)] mb-1 block">Título</label>
            <input
              value={editedTask.title}
              onChange={(e) =>
                setEditedTask((prev) => ({ ...prev, title: e.target.value }))
              }
              className="auth-input w-full text-sm"
              placeholder="Título da tarefa..."
            />
          </div>

          <div>
            <label className="text-[10px] text-[var(--text-faint)] mb-1 block">Descrição</label>
            <textarea
              value={editedTask.description}
              onChange={(e) =>
                setEditedTask((prev) => ({ ...prev, description: e.target.value }))
              }
              className="auth-input w-full text-sm min-h-[100px] resize-none"
              placeholder="Descrição da tarefa..."
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] text-[var(--text-faint)] mb-1 block">Categoria</label>
              <div className="flex gap-1 flex-wrap">
                {sortedCategories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() =>
                      setEditedTask((prev) => ({ ...prev, categoryId: cat.id }))
                    }
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] border transition-all ${
                      editedTask.categoryId === cat.id ? "" : "border-[var(--border-subtle)] text-[var(--text-faint)]"
                    }`}
                    style={editedTask.categoryId === cat.id ? { color: cat.color, borderColor: cat.color } : {}}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: cat.color }} />
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] text-[var(--text-faint)] mb-1 block">Prioridade</label>
              <div className="flex gap-1">
                {(Object.keys(PRIORITY_COLORS) as KanbanPriority[]).map((p) => (
                  <button
                    key={p}
                    onClick={() =>
                      setEditedTask((prev) => ({ ...prev, priority: p }))
                    }
                    className={`flex items-center gap-1 px-2 py-0.5 text-[9px] rounded-lg transition-colors ${
                      editedTask.priority === p
                        ? "bg-[var(--bg-surface-hover)] text-[var(--text)]"
                        : "text-[var(--text-faint)] hover:bg-[var(--bg-tertiary)]"
                    }`}
                    style={{
                      border:
                        editedTask.priority === p
                          ? `1px solid ${PRIORITY_COLORS[p]}`
                          : "none",
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: PRIORITY_COLORS[p] }}
                    />
                    {p === "high" ? "Alta" : p === "medium" ? "Média" : "Baixa"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="text-[10px] text-[var(--text-faint)] mb-1 block">
              Etiquetas
              <button
                onClick={() => setShowLabelSelector(!showLabelSelector)}
                className="ml-1 text-[var(--text-faint)] hover:text-[var(--text)]"
              >
                <Plus size={10} />
              </button>
            </label>
            <div className="flex flex-wrap gap-1 mb-1">
              {editedTask.labels.map((labelName) => {
                const label = labels.find((l) => l.name === labelName);
                return (
                  <button
                    key={labelName}
                    onClick={() => toggleLabel(labelName)}
                    className="flex items-center gap-1 px-2 py-0.5 text-[9px] rounded-lg bg-[var(--bg-surface)] text-[var(--text)]"
                    style={{ border: `1px solid ${label?.color || "#71d4ff"}` }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: label?.color || "#71d4ff" }}
                    />
                    {labelName}
                    <X size={10} className="text-[var(--text-faint)]" />
                  </button>
                );
              })}
            </div>

            <AnimatePresence>
              {showLabelSelector && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 mb-2"
                >
                  <div className="flex gap-1 flex-wrap mb-2">
                    {availableLabels.map((label) => (
                      <button
                        key={label.id}
                        onClick={() => toggleLabel(label.name)}
                        className="flex items-center gap-1 px-2 py-0.5 text-[9px] rounded-lg hover:bg-[var(--bg-surface-hover)] transition-colors"
                        style={{ color: label.color }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: label.color }}
                        />
                        {label.name}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2 items-center">
                    <div className="flex gap-1">
                      {LABEL_COLORS.map((c) => (
                        <button
                          key={c}
                          onClick={() => setNewLabelColor(c)}
                          className={`w-4 h-4 rounded-full transition-all ${
                            newLabelColor === c ? "ring-2 ring-white" : ""
                          }`}
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                    <input
                      value={newLabelName}
                      onChange={(e) => setNewLabelName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleCreateLabel()}
                      className="auth-input flex-1 text-[10px]"
                      placeholder="Nova etiqueta..."
                    />
                    <button
                      onClick={handleCreateLabel}
                      disabled={creatingLabel || !newLabelName.trim()}
                      className="text-[var(--text-faint)] hover:text-[var(--text)]"
                    >
                      {creatingLabel ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex items-center gap-2">
            <Calendar size={16} className="text-[var(--text-faint)]" />
            <input
              type="date"
              value={editedTask.dueDate}
              onChange={(e) =>
                setEditedTask((prev) => ({ ...prev, dueDate: e.target.value }))
              }
              className="bg-transparent text-sm text-[var(--text)] border-none outline-none"
            />
          </div>

          <ReferenceImageField imageUrl={editedTask.imageUrl} onChange={setReferenceImage} />
        </div>

        <div className="mt-6 flex gap-2 justify-end">
          <button
            onClick={() => {
              onDelete(task.id);
              onClose();
            }}
            className="flex items-center gap-1 px-3 py-1.5 text-sm text-red-400 hover:bg-red-400/10 rounded-lg transition-colors"
          >
            <Trash2 size={14} /> Excluir
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !editedTask.title.trim()}
            className="flex items-center gap-1 px-4 py-1.5 text-sm bg-[var(--accent)] text-white rounded-lg hover:bg-[var(--accent)]/90 transition-colors disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            Salvar
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface KanbanCreateModalProps {
  status: KanbanStatus;
  columnLabel: string;
  columnColor: string;
  positionInColumn: number;
  labels: KanbanLabel[];
  categories: Category[];
  onClose: () => void;
  onCreate: (task: Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">) => Promise<void>;
  onCreateLabel: (name: string, color: string) => Promise<KanbanLabel>;
}

function KanbanCreateModal({
  status,
  columnLabel,
  columnColor,
  positionInColumn,
  labels,
  categories,
  onClose,
  onCreate,
  onCreateLabel,
}: KanbanCreateModalProps) {
  const sortedCategories = sortCategoriesForPicker(categories);
  const firstCategoryId = sortedCategories[0]?.id ?? 0;
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newCategoryId, setNewCategoryId] = useState(0);
  const [newLabels, setNewLabels] = useState<string[]>([]);
  const [newDueDate, setNewDueDate] = useState("");
  const [newPriority, setNewPriority] = useState<KanbanPriority>("medium");
  const [saving, setSaving] = useState(false);
  const [showLabelSelector, setShowLabelSelector] = useState(false);
  const [newLabelName, setNewLabelName] = useState("");
  const [newLabelColor, setNewLabelColor] = useState("#71d4ff");
  const [creatingLabel, setCreatingLabel] = useState(false);
  const [newImageUrl, setNewImageUrl] = useState<string>("");
  const [newImagePath, setNewImagePath] = useState<string>("");

  const selectedCategoryId = newCategoryId || firstCategoryId;

  const setReferenceImage = useCallback((imageUrl: string | null, imagePath: string | null) => {
    setNewImageUrl(imageUrl ?? "");
    setNewImagePath(imagePath ?? "");
  }, []);

  const handleCreate = useCallback(
    async () => {
      if (!newTitle.trim() || !selectedCategoryId || saving) return;
      setSaving(true);
      try {
        await onCreate({
          title: newTitle.trim(),
          description: newDescription.trim() || undefined,
          status,
          categoryId: selectedCategoryId,
          labels: newLabels,
          dueDate: newDueDate || undefined,
          priority: newPriority,
          assigneeId: undefined,
          position: positionInColumn,
          imageUrl: newImageUrl || undefined,
          imagePath: newImagePath || undefined,
        });
        onClose();
      } finally {
        setSaving(false);
      }
    },
    [newTitle, newDescription, selectedCategoryId, newLabels, newDueDate, newPriority, status, positionInColumn, saving, onCreate, onClose, newImageUrl, newImagePath]
  );

  const handleCreateLabel = useCallback(
    async () => {
      if (!newLabelName.trim()) return;
      setCreatingLabel(true);
      try {
        const label = await onCreateLabel(newLabelName.trim(), newLabelColor);
        setNewLabels((prev) => [...prev, label.name]);
        setNewLabelName("");
        setShowLabelSelector(false);
      } finally {
        setCreatingLabel(false);
      }
    },
    [newLabelName, newLabelColor, onCreateLabel]
  );

  const toggleLabel = useCallback((labelName: string) => {
    setNewLabels((prev) =>
      prev.includes(labelName) ? prev.filter((l) => l !== labelName) : [...prev, labelName]
    );
  }, []);

  const availableLabels = useMemo(() => {
    return labels.filter((l) => !newLabels.includes(l.name));
  }, [labels, newLabels]);

  return (
    <Modal onClose={onClose}>
      <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full flex-shrink-0"
              style={{ background: columnColor, boxShadow: `0 0 8px ${columnColor}40` }}
            />
            <span className="eyebrow muted">NOVA TAREFA · {columnLabel}</span>
          </div>
          <button onClick={onClose} className="icon-button small" aria-label="Fechar">
            <X size={14} />
          </button>
        </div>

        <div className="space-y-3">
          <input
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            className="auth-input flex-1 text-sm"
            placeholder="Título da tarefa..."
          />

          <textarea
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            className="auth-input w-full text-sm min-h-[60px] resize-none"
            placeholder="Descrição (opcional)..."
          />

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-[var(--text-faint)] mb-1 block">Categoria</label>
              <div className="flex gap-1 flex-wrap">
                {sortedCategories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setNewCategoryId(cat.id)}
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] border transition-all ${
                      selectedCategoryId === cat.id ? "" : "border-[var(--border-subtle)] text-[var(--text-faint)]"
                    }`}
                    style={selectedCategoryId === cat.id ? { color: cat.color, borderColor: cat.color } : {}}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: cat.color }} />
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] text-[var(--text-faint)] mb-1 block">Prioridade</label>
              <div className="flex gap-1">
                {(Object.keys(PRIORITY_COLORS) as KanbanPriority[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => setNewPriority(p)}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[9px] rounded-lg transition-colors ${
                      newPriority === p
                        ? "bg-[var(--bg-surface-hover)] text-[var(--text)]"
                        : "text-[var(--text-faint)] hover:bg-[var(--bg-tertiary)]"
                    }`}
                    style={{
                      border: newPriority === p ? `1px solid ${PRIORITY_COLORS[p]}` : "none",
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: PRIORITY_COLORS[p] }}
                    />
                    {p === "high" ? "Alta" : p === "medium" ? "Média" : "Baixa"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="text-[10px] text-[var(--text-faint)] mb-1 block">
              Etiquetas
              <button
                onClick={() => setShowLabelSelector(!showLabelSelector)}
                className="ml-1 text-[var(--text-faint)] hover:text-[var(--text)]"
              >
                <Plus size={10} />
              </button>
            </label>
            <div className="flex flex-wrap gap-1 mb-1">
              {newLabels.map((labelName) => {
                const label = labels.find((l) => l.name === labelName);
                return (
                  <button
                    key={labelName}
                    onClick={() => toggleLabel(labelName)}
                    className="flex items-center gap-1 px-2 py-0.5 text-[9px] rounded-lg bg-[var(--bg-surface)] text-[var(--text)]"
                    style={{ border: `1px solid ${label?.color || "#71d4ff"}` }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: label?.color || "#71d4ff" }}
                    />
                    {labelName}
                    <X size={10} className="text-[var(--text-faint)]" />
                  </button>
                );
              })}
            </div>

            <AnimatePresence>
              {showLabelSelector && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 mb-2"
                >
                  <div className="flex gap-1 flex-wrap mb-2">
                    {availableLabels.map((label) => (
                      <button
                        key={label.id}
                        onClick={() => toggleLabel(label.name)}
                        className="flex items-center gap-1 px-2 py-0.5 text-[9px] rounded-lg hover:bg-[var(--bg-surface-hover)] transition-colors"
                        style={{ color: label.color }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: label.color }}
                        />
                        {label.name}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2 items-center">
                    <div className="flex gap-1">
                      {LABEL_COLORS.map((c) => (
                        <button
                          key={c}
                          onClick={() => setNewLabelColor(c)}
                          className={`w-4 h-4 rounded-full transition-all ${
                            newLabelColor === c ? "ring-2 ring-white" : ""
                          }`}
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                    <input
                      value={newLabelName}
                      onChange={(e) => setNewLabelName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleCreateLabel()}
                      className="auth-input flex-1 text-[10px]"
                      placeholder="Nova etiqueta..."
                    />
                    <button
                      onClick={handleCreateLabel}
                      disabled={creatingLabel || !newLabelName.trim()}
                      className="text-[var(--text-faint)] hover:text-[var(--text)]"
                    >
                      {creatingLabel ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex items-center gap-2">
            <Calendar size={14} className="text-[var(--text-faint)]" />
            <input
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
              className="bg-transparent text-sm text-[var(--text)] border-none outline-none"
            />
          </div>

          <ReferenceImageField imageUrl={newImageUrl} onChange={setReferenceImage} />

          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={handleCreate}
              disabled={saving || !newTitle.trim() || !selectedCategoryId}
              className="primary-button flex-1 text-sm"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? "Criando..." : "Criar tarefa"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function KanbanBoard({
  tasks,
  labels,
  categories,
  onMove,
  onCreate,
  onUpdate,
  onDelete,
  onCreateLabel,
  onDeleteLabel,
}: KanbanBoardProps) {
  const [editingTask, setEditingTask] = useState<KanbanTask | null>(null);
  // Column whose "+" opened the creation modal (null = closed).
  const [createStatus, setCreateStatus] = useState<KanbanStatus | null>(null);
  const { t } = useLanguage();

  const COLUMNS: { status: KanbanStatus; label: string; color: string }[] = [
    { status: "todo", label: t("dashboard.kanbanTodo", "A Fazer"), color: "#71d4ff" },
    { status: "doing", label: t("dashboard.kanbanDoing", "Fazendo"), color: "#ffb86b" },
    { status: "done", label: t("dashboard.kanbanDone", "Feito"), color: "#6bffb8" },
  ];
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
        delay: 0,
        tolerance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleAddTask = useCallback((status: KanbanStatus) => {
    setCreateStatus(status);
  }, []);

  const handleMove = useCallback(
    (id: number, newStatus: KanbanStatus, newPosition: number) => {
      onMove(id, newStatus, newPosition);
    },
    [onMove]
  );

  const handleCreate = useCallback(
    async (task: Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">) => {
      await onCreate(task);
    },
    [onCreate]
  );

  const handleUpdate = useCallback(
    async (id: number, updates: Partial<Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">>) => {
      await onUpdate(id, updates);
      setEditingTask((prev) => (prev?.id === id ? null : prev));
    },
    [onUpdate]
  );

  const handleEdit = useCallback((task: KanbanTask) => {
    setEditingTask(task);
  }, []);

  const handleSaveEdit = useCallback(
    async (updates: Partial<Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">>) => {
      if (!editingTask) return;
      await handleUpdate(editingTask.id, updates);
    },
    [editingTask, handleUpdate]
  );

  const columnTasks = useMemo(() => {
    return COLUMNS.map((col) => ({
      ...col,
      tasks: tasks.filter((t) => t.status === col.status).sort((a, b) => a.position - b.position),
    }));
  }, [tasks, COLUMNS]);

  return (
    <div className="panel p-6">
      <div className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Kanban size={18} className="text-[var(--accent)]" />
          <span className="eyebrow muted">KANBAN</span>
        </div>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => {
        const { active, over } = e;
        if (!over) return;
        const activeId = Number(active.id);
        const activeData = active.data.current as { status?: KanbanStatus; task?: KanbanTask };
        const overData = over.data.current as { status?: KanbanStatus; task?: KanbanTask };

        if (!activeData?.status) return;

        const oldStatus = activeData.status;
        const newStatus = overData?.status || overData?.task?.status || oldStatus;

        if (oldStatus === newStatus) {
          if (overData?.task) {
            const overId = Number(over.id);
            const columnTasks = tasks.filter((t) => t.status === oldStatus).sort((a, b) => a.position - b.position);
            const oldIndex = columnTasks.findIndex((t) => t.id === activeId);
            const newIndex = columnTasks.findIndex((t) => t.id === overId);
            if (oldIndex !== newIndex) {
              const newPosition = newIndex;
              handleMove(activeId, oldStatus, newPosition);
            }
          }
        } else {
          let newPosition = 0;
          if (overData?.task) {
            const overId = Number(over.id);
            const tasksInNewColumn = tasks.filter((t) => t.status === newStatus).sort((a, b) => a.position - b.position);
            const overIndex = tasksInNewColumn.findIndex((t) => t.id === overId);
            newPosition = overIndex >= 0 ? overIndex : tasksInNewColumn.length;
          } else if (overData?.status) {
            const tasksInNewColumn = tasks.filter((t) => t.status === newStatus);
            newPosition = tasksInNewColumn.length;
          }
          handleMove(activeId, newStatus, newPosition);
        }
      }}>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {columnTasks.map((col) => (
            <Column
              key={col.status}
              status={col.status}
              label={col.label}
              color={col.color}
              tasks={col.tasks}
              labels={labels}
              onAddTask={handleAddTask}
              onDelete={onDelete}
              onEdit={handleEdit}
            />
          ))}
        </div>
        <DragOverlay>
          {null}
        </DragOverlay>
      </DndContext>

      <AnimatePresence>
        {createStatus && (
          <KanbanCreateModal
            status={createStatus}
            columnLabel={COLUMNS.find((c) => c.status === createStatus)?.label ?? ""}
            columnColor={COLUMNS.find((c) => c.status === createStatus)?.color ?? "#71d4ff"}
            positionInColumn={tasks.filter((t) => t.status === createStatus).length}
            labels={labels}
            categories={categories}
            onClose={() => setCreateStatus(null)}
            onCreate={onCreate}
            onCreateLabel={onCreateLabel}
          />
        )}
        {editingTask && (
          <TaskDetailModal
            task={editingTask}
            labels={labels}
            categories={categories}
            onClose={() => setEditingTask(null)}
            onSave={handleSaveEdit}
            onDelete={onDelete}
            onCreateLabel={onCreateLabel}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
