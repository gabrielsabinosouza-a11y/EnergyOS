"use client";

import { useState } from "react";

import { TimeInputChip } from "./TimeInputChip";
import { TimePickerModal } from "./TimePickerModal";
import { useLanguage } from "@/lib/language-context";

interface ScheduleSectionProps {
  startTime: string;
  endTime: string;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}

export function ScheduleSection({
  startTime,
  endTime,
  onStartChange,
  onEndChange,
}: ScheduleSectionProps) {
  const [startOpen, setStartOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const { t } = useLanguage();

  return (
    <>
      <div className="space-y-3">
        <span className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
          {t("planner.schedule", "Agenda")}
        </span>

        <p className="text-xs text-[var(--text-muted)]">
          {t("planner.scheduleNote", "Defina quando a atividade começa e termina.")}
        </p>

        <div className="grid grid-cols-2 gap-3">
          <TimeInputChip
            label={t("planner.startTime", "Início")}
            value={startTime}
            onClick={() => setStartOpen(true)}
          />

          <TimeInputChip
            label={t("planner.endTime", "Fim")}
            value={endTime}
            onClick={() => setEndOpen(true)}
          />
        </div>
      </div>

      <TimePickerModal
        open={startOpen}
        title={t("planner.startTimeTitle", "Horário de início")}
        value={startTime}
        onChange={onStartChange}
        onClose={() => setStartOpen(false)}
      />

      <TimePickerModal
        open={endOpen}
        title={t("planner.endTimeTitle", "Horário de término")}
        value={endTime}
        onChange={onEndChange}
        onClose={() => setEndOpen(false)}
      />
    </>
  );
}
