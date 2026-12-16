"use client";

import { useMemo } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import Image from "next/image";
import { CalendarDays, Loader2, X } from "lucide-react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { Modal } from "@/components/modal";
import { useLanguage } from "@/lib/language-context";

interface VacationStartConfirmationProps {
  endDate: string;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

const RULES = [
  {
    icon: "/VACATION_MODE_ICON/confirmation-shield.svg",
    key: "vacationHeader.confirmRuleShield",
    fallback: "Your streak stays protected until {date} (up to 15 days).",
  },
  {
    icon: "/VACATION_MODE_ICON/confirmation-flame.svg",
    key: "vacationHeader.confirmRuleFocus",
    fallback: "Your streak grows only on days with a focus session (10–120 min).",
  },
  {
    icon: "/VACATION_MODE_ICON/confirmation-clock.svg",
    key: "vacationHeader.confirmRuleCooldown",
    fallback: "Vacation Mode can be used once every 6 months.",
  },
] as const;

export function VacationStartConfirmation({
  endDate,
  pending,
  error,
  onConfirm,
  onCancel,
}: VacationStartConfirmationProps) {
  const { t, language } = useLanguage();
  const reducedMotion = useReducedMotion();
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const rotateY = useSpring(pointerX, { stiffness: 180, damping: 22, mass: 0.6 });
  const rotateX = useSpring(pointerY, { stiffness: 180, damping: 22, mass: 0.6 });

  const formattedEndDate = useMemo(() => {
    const [year, month, day] = endDate.split("-").map(Number);
    if (!year || !month || !day) return endDate;
    return new Date(year, month - 1, day, 12).toLocaleDateString(
      language === "en" ? "en-US" : language,
      { day: "numeric", month: "short", year: "numeric" },
    );
  }, [endDate, language]);

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (reducedMotion || event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    pointerX.set(x * 8);
    pointerY.set(y * -8);
  }

  function resetTilt() {
    pointerX.set(0);
    pointerY.set(0);
  }

  const rowVariants = {
    hidden: { opacity: 0, y: 8 },
    visible: { opacity: 1, y: 0 },
  };

  return (
    <Modal
      open
      variant="centered"
      surface="glass"
      ariaLabel={t("vacationHeader.startConfirmTitle", "Start Vacation Mode?")}
      onClose={onCancel}
      backdropClassName="!bg-[rgba(3,8,17,.84)] !backdrop-blur-xl"
      panelClassName="!w-full !max-w-[460px] !max-h-[90dvh] !overflow-visible !border-0 !bg-transparent !p-0 !shadow-none [transform-style:preserve-3d]"
    >
      <div className="relative rounded-[28px] bg-[linear-gradient(135deg,rgba(90,226,216,.68),rgba(155,119,255,.54)_48%,rgba(113,212,255,.42))] p-px shadow-[0_34px_100px_-30px_rgba(3,8,17,.92),0_0_65px_-26px_rgba(139,92,246,.7)]">
        <motion.div
          onPointerMove={handlePointerMove}
          onPointerLeave={resetTilt}
          style={{ rotateX: reducedMotion ? 0 : rotateX, rotateY: reducedMotion ? 0 : rotateY, transformStyle: "preserve-3d" }}
          className="relative max-h-[90dvh] overscroll-contain overflow-x-hidden overflow-y-auto rounded-[27px] border border-white/[.09] bg-[linear-gradient(155deg,rgba(24,39,68,.98)_0%,rgba(13,22,43,.99)_56%,rgba(8,17,35,.99)_100%)] px-5 pb-5 pt-7 shadow-[inset_0_1px_0_rgba(255,255,255,.12),inset_0_-1px_0_rgba(68,225,214,.08)] sm:px-7 sm:pb-6 sm:pt-8"
        >
          <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-28 h-64 w-64 rounded-full bg-violet-500/20 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-20 h-64 w-64 rounded-full bg-teal-400/10 blur-3xl" />

          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            aria-label={t("common.close", "Close")}
            className="absolute right-3 top-3 z-20 rounded-lg p-2 text-slate-300/75 transition hover:bg-white/[.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-200 disabled:opacity-50 sm:right-4 sm:top-4"
          >
            <X size={17} aria-hidden="true" />
          </button>

          <div className="relative z-10 flex flex-col items-center text-center">
            <motion.div
              aria-hidden="true"
              animate={reducedMotion ? undefined : { y: [0, -6, 0], rotate: [0, 1.2, -1.2, 0] }}
              transition={reducedMotion ? undefined : { duration: 4.2, repeat: Infinity, ease: "easeInOut" }}
              className="mb-3 grid h-[100px] w-[100px] place-items-center rounded-full bg-[radial-gradient(circle,rgba(63,224,201,.2),rgba(108,93,220,.12)_58%,transparent_72%)] drop-shadow-[0_14px_22px_rgba(46,214,192,.22)] sm:mb-4"
            >
              <Image src="/VACATION_MODE_ICON/iocn.png" alt="" width={82} height={82} unoptimized className="h-[82px] w-[82px] object-contain" />
            </motion.div>

            <h2 className="font-display text-xl font-bold tracking-tight text-white [text-shadow:0_2px_18px_rgba(92,230,216,.2)] sm:text-2xl">
              {t("vacationHeader.startConfirmTitle", "Start Vacation Mode?")}
            </h2>

            <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-teal-200/25 bg-teal-300/[.09] px-4 py-2 text-sm font-semibold text-teal-50 shadow-[inset_0_1px_0_rgba(255,255,255,.1),0_8px_24px_-14px_rgba(50,230,208,.7)]">
              <CalendarDays size={15} className="text-teal-200" aria-hidden="true" />
              <span>{t("vacationHeader.endsOn", "Ends on")}</span>
              <span className="text-teal-100">{formattedEndDate}</span>
            </div>

            <motion.div
              initial={reducedMotion ? false : "hidden"}
              animate="visible"
              variants={{ visible: { transition: { staggerChildren: reducedMotion ? 0 : 0.09, delayChildren: reducedMotion ? 0 : 0.08 } }}}
              className="mt-5 grid w-full gap-2 text-left sm:mt-6 sm:gap-2.5"
            >
              {RULES.map((rule, index) => (
                <motion.div
                  key={rule.key}
                  variants={rowVariants}
                  transition={{ duration: reducedMotion ? 0 : 0.22, ease: "easeOut" }}
                  className="flex min-h-14 items-center gap-3 rounded-2xl border border-white/[.07] bg-white/[.035] px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,.045)] sm:px-4"
                >
                  <Image src={rule.icon} alt="" aria-hidden="true" width={32} height={32} unoptimized className="h-8 w-8 shrink-0 object-contain" />
                  <p className="text-[13px] leading-5 text-slate-100/85 sm:text-sm">
                    {index === 0
                      ? t(rule.key, rule.fallback).replace("{date}", formattedEndDate)
                      : t(rule.key, rule.fallback)}
                  </p>
                </motion.div>
              ))}
            </motion.div>

            {error && <p role="alert" className="mt-3 w-full text-left text-sm text-rose-300">{error}</p>}

            <div className="mt-5 flex w-full flex-col-reverse gap-2 sm:mt-6 sm:flex-row sm:justify-end sm:gap-3">
              <button
                type="button"
                onClick={onCancel}
                disabled={pending}
                className="min-h-11 rounded-xl px-5 py-2.5 text-sm font-semibold text-slate-300/75 transition hover:bg-white/[.045] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-200 disabled:opacity-50 motion-reduce:transition-none"
              >
                {t("vacationHeader.notNow", "Not now")}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={pending}
                aria-busy={pending || undefined}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-teal-100/35 bg-[linear-gradient(180deg,rgba(65,224,201,.3),rgba(36,174,165,.2))] px-5 py-2.5 text-sm font-bold text-teal-50 shadow-[0_5px_0_rgba(17,107,108,.7),0_12px_24px_-12px_rgba(62,230,209,.65),inset_0_1px_0_rgba(255,255,255,.2)] transition duration-150 hover:-translate-y-0.5 hover:shadow-[0_6px_0_rgba(17,107,108,.72),0_16px_28px_-12px_rgba(62,230,209,.75),inset_0_1px_0_rgba(255,255,255,.24)] active:translate-y-1 active:shadow-[0_1px_0_rgba(17,107,108,.75),inset_0_1px_0_rgba(0,0,0,.14)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-100 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d162b] disabled:translate-y-0 disabled:opacity-60 motion-reduce:transition-none motion-reduce:transform-none"
              >
                {pending && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
                {t("vacationHeader.startVacation", "Start vacation")}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </Modal>
  );
}
