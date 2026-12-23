"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui";
import { useLanguage } from "@/lib/language-context";
import type { GoogleCalendarEvent, GoogleCalendarEventInput, GoogleCalendarEventScope } from "@/lib/google-calendar-types";
import { googleEventPlanDate, googleEventPlanEndTime, googleEventPlanTime, GoogleIcon } from "./google-events";

function addHour(time: string | null | undefined, fallback = "09:00"): string {
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return fallback;
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallback;
  const total = Math.min(h * 60 + m + 60, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export interface GoogleEventDialogProps {
  open: boolean;
  mode: "create" | "edit";
  event: GoogleCalendarEvent | null;
  initialDate?: string | null;
  initialStartTime?: string | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (input: GoogleCalendarEventInput) => void | Promise<void>;
}

const fieldClass =
  "mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-3 py-2 text-sm text-[var(--text)] outline-none transition focus:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";
const labelClass = "block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]";

export function GoogleEventDialog({
  open,
  mode,
  event,
  initialDate,
  initialStartTime,
  busy,
  error,
  onClose,
  onSave,
}: GoogleEventDialogProps) {
  const { t } = useLanguage();
  const isEdit = mode === "edit" && event !== null;
  const initialAllDay = event?.isAllDay ?? false;
  const initialStart = event ? googleEventPlanTime(event) : initialStartTime ?? null;
  const [title, setTitle] = useState(event?.title ?? "");
  const [date, setDate] = useState(() => (event ? googleEventPlanDate(event) : initialDate) ?? "");
  const [allDay, setAllDay] = useState(initialAllDay);
  const [startTime, setStartTime] = useState(initialStart ?? "09:00");
  const [endTime, setEndTime] = useState(
    event ? googleEventPlanEndTime(event) ?? addHour(initialStart) : addHour(initialStartTime ?? "09:00"),
  );
  const [description, setDescription] = useState(event?.description ?? "");
  const [scope, setScope] = useState<GoogleCalendarEventScope>("this");
  const [localError, setLocalError] = useState<string | null>(null);
  const isRecurring = Boolean(isEdit && event?.isRecurring);

  const scopeDescription = useMemo(
    () => (isEdit
      ? t("planner.googleEvent.editTitle", "Editar evento do Google Calendar")
      : t("planner.googleEvent.createTitle", "Novo evento no Google Calendar")),
    [isEdit, t],
  );

  const handleSubmit = (submitEvent: React.FormEvent) => {
    submitEvent.preventDefault();
    setLocalError(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setLocalError(t("planner.googleEvent.errorTitleRequired", "Informe o título do evento."));
      return;
    }
    if (cleanTitle.length > 200) {
      setLocalError(t("planner.googleEvent.errorTitleMax", "O título pode ter no máximo 200 caracteres."));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setLocalError(t("planner.googleEvent.errorDate", "Informe uma data válida."));
      return;
    }
    if (!allDay) {
      if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
        setLocalError(t("planner.googleEvent.errorTime", "Informe os horários no formato 24 horas, como 09:00."));
        return;
      }
      if (endTime <= startTime) {
        setLocalError(t("planner.googleEvent.errorEndTime", "O horário de término deve ser posterior ao início."));
        return;
      }
    }
    if (description.length > 5000) {
      setLocalError(t("planner.googleEvent.errorDescriptionMax", "A descrição pode ter no máximo 5000 caracteres."));
      return;
    }
    const input: GoogleCalendarEventInput = {
      title: cleanTitle,
      description: description.trim(),
      date,
      allDay,
      startTime: allDay ? null : startTime,
      endTime: allDay ? null : endTime,
      ...(isRecurring ? { scope } : {}),
    };
    void onSave(input);
  };

  const displayedError = localError ?? error;

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      title={
        <span className="flex items-center gap-2">
          <GoogleIcon size={18} />
          {scopeDescription}
        </span>
      }
      description={t("planner.googleEvent.subtitle", "Criado e editado diretamente no seu Google Calendar.")}
      panelClassName="max-w-lg"
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            {t("planner.cancel", "Cancelar")}
          </Button>
          <Button type="submit" form="google-event-form" loading={busy} disabled={busy} className="ml-auto">
            {isEdit ? t("planner.saveChanges", "Salvar alterações") : t("planner.googleEvent.create", "Criar evento")}
          </Button>
        </>
      }
    >
      <form id="google-event-form" className="space-y-4" onSubmit={handleSubmit}>
        <label className="block">
          <span className={labelClass}>{t("planner.fieldTitle", "Título")}</span>
          <input
            data-autofocus
            type="text"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("planner.googleEvent.titlePlaceholder", "Ex.: Reunião com o time")}
            className={fieldClass}
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>{t("planner.fieldDate", "Data")}</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="flex items-center gap-2 self-end rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-3 py-2.5 text-sm text-[var(--text)]">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => setAllDay(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            {t("planner.googleEvent.allDay", "Dia inteiro")}
          </label>
        </div>

        {!allDay ? (
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>{t("planner.startTime", "Início")}</span>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>{t("planner.endTime", "Fim")}</span>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className={fieldClass}
              />
            </label>
          </div>
        ) : null}

        <label className="block">
          <span className={labelClass}>
            {t("planner.fieldDescription", "Descrição")}{" "}
            <span className="font-normal normal-case">({t("planner.optional", "opcional")})</span>
          </span>
          <textarea
            value={description}
            maxLength={5000}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("planner.descriptionPlaceholder", "Adicione detalhes para lembrar o que precisa ser feito...")}
            className={`${fieldClass} resize-y`}
          />
        </label>

        {isRecurring ? (
          <fieldset className="rounded-xl border border-cyan-300/25 bg-cyan-400/[.05] p-3">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-cyan-200">
              {t("planner.googleEvent.recurringTitle", "Evento recorrente")}
            </legend>
            <p className="mb-2 text-xs text-[var(--text-muted)]">
              {t("planner.googleEvent.recurringDescription", "Escolha se a alteração vale apenas para esta ocorrência ou para toda a série.")}
            </p>
            <div className="flex flex-col gap-1.5 sm:flex-row sm:gap-3">
              <label className="flex flex-1 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-2.5 py-2 text-xs text-[var(--text)]">
                <input
                  type="radio"
                  name="google-scope"
                  value="this"
                  checked={scope === "this"}
                  onChange={() => setScope("this")}
                  className="accent-[var(--accent)]"
                />
                {t("planner.googleEvent.scopeThis", "Apenas este evento")}
              </label>
              <label className="flex flex-1 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-2.5 py-2 text-xs text-[var(--text)]">
                <input
                  type="radio"
                  name="google-scope"
                  value="all"
                  checked={scope === "all"}
                  onChange={() => setScope("all")}
                  className="accent-[var(--accent)]"
                />
                {t("planner.googleEvent.scopeAll", "Todos os eventos da série")}
              </label>
            </div>
          </fieldset>
        ) : null}

        {displayedError ? (
          <p className="rounded-lg border border-red-400/25 bg-red-500/[.08] px-3 py-2 text-xs text-red-300" role="alert">
            {displayedError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
