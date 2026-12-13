'use client';

import { useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { motion, useMotionValue, useReducedMotion, useSpring, AnimatePresence } from 'framer-motion';
import { Check } from 'lucide-react';
import { useLanguage, getTranslated } from '@/lib/language-context';
import type { Language } from '@/lib/language-context';
import { APP_TOAST_EVENT } from '@/lib/focus-conflict';
import styles from './language-selector.module.css';

interface LanguageOption {
  code: Language;
  /** Bold native name — always written in its own language. */
  native: string;
  /** Secondary label: the language name written in the current UI language. */
  labelKey: string;
  flag: string;
}

const LANGUAGES: LanguageOption[] = [
  { code: 'pt-BR', native: 'Português (Brasil)', labelKey: 'settings.language.labelPortuguese', flag: '/languages/portuguese.png' },
  { code: 'es', native: 'Español', labelKey: 'settings.language.labelSpanish', flag: '/languages/spanish.png' },
  { code: 'en', native: 'English', labelKey: 'settings.language.labelEnglish', flag: '/languages/english.png' },
];

function dispatchToast(title: string, variant: 'success' | 'error') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(APP_TOAST_EVENT, {
      detail: { title, variant, durationMs: 2600 },
    }),
  );
}

/**
 * Card for one language. Inactive cards get a glass surface with a hover lift
 * and a subtle mouse-following 3D tilt; the selected card is covered by the
 * shared `layoutId` LED selection indicator (animated with Framer Motion).
 */
function LanguageCard({
  option,
  selected,
  tabIndex,
  disabled,
  reducedMotion,
  label,
  onSelect,
  onArrow,
  registerRef,
}: {
  option: LanguageOption;
  selected: boolean;
  tabIndex: number;
  disabled: boolean;
  reducedMotion: boolean;
  label: string;
  onSelect: () => void;
  onArrow: (direction: 1 | -1) => void;
  registerRef: (element: HTMLButtonElement | null) => void;
}) {
  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const tiltX = useSpring(rotateX, { stiffness: 260, damping: 22 });
  const tiltY = useSpring(rotateY, { stiffness: 260, damping: 22 });
  const frame = useRef(0);

  const handleMouseMove = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (reducedMotion || selected) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      const px = (event.clientX - bounds.left) / bounds.width - 0.5;
      const py = (event.clientY - bounds.top) / bounds.height - 0.5;
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        rotateX.set(-py * 6);
        rotateY.set(px * 6);
      });
    },
    [reducedMotion, selected, rotateX, rotateY],
  );

  const resetTilt = useCallback(() => {
    cancelAnimationFrame(frame.current);
    rotateX.set(0);
    rotateY.set(0);
  }, [rotateX, rotateY]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        onArrow(1);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        onArrow(-1);
      }
    },
    [onArrow],
  );

  return (
    <motion.button
      ref={registerRef}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      disabled={disabled}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      onMouseMove={handleMouseMove}
      onMouseLeave={resetTilt}
      whileHover={reducedMotion ? undefined : { y: -4 }}
      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
      style={{
        rotateX: reducedMotion ? 0 : tiltX,
        rotateY: reducedMotion ? 0 : tiltY,
        transformPerspective: 700,
      }}
      transition={{ type: 'spring', stiffness: 320, damping: 26 }}
      className={`${styles.languageCard} ${selected ? styles.selected : ''}`}
    >
      {selected && !reducedMotion && (
        <motion.span
          layoutId="language-selection-led"
          className={styles.selectionLed}
          transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          aria-hidden="true"
        />
      )}
      {selected && reducedMotion && <span className={styles.selectionLed} aria-hidden="true" />}
      <span className={styles.flagWrap}>
        <Image src={option.flag} alt="" width={56} height={56} className={styles.flag} />
        <AnimatePresence>
          {selected && (
            <motion.span
              initial={reducedMotion ? undefined : { scale: 0, opacity: 0 }}
              animate={reducedMotion ? undefined : { scale: 1, opacity: 1 }}
              exit={reducedMotion ? undefined : { scale: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 26 }}
              className={styles.checkBadge}
              aria-hidden="true"
            >
              <Check size={13} strokeWidth={3.2} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <span className={styles.nativeName}>{option.native}</span>
      <span className={styles.uiLabel}>{label}</span>
    </motion.button>
  );
}

export function LanguageSelector() {
  const { language, setLanguage, isLoading, t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const [pending, setPending] = useState<Language | null>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleSelect = useCallback(
    async (option: LanguageOption) => {
      if (option.code === language || pending) return;
      setPending(option.code);
      try {
        await setLanguage(option.code);
        // Toast in the NEW language so the confirmation itself is localized.
        dispatchToast(
          getTranslated(option.code, 'settings.language.updated', 'Idioma atualizado.'),
          'success',
        );
      } catch {
        // setLanguage already rolled the UI back to the previous language.
        dispatchToast(
          getTranslated(language, 'settings.language.updateFailed', 'Não foi possível salvar o idioma.'),
          'error',
        );
      } finally {
        setPending(null);
      }
    },
    [language, pending, setLanguage],
  );

  const moveFocus = useCallback(
    (from: number, direction: 1 | -1) => {
      const next = (from + direction + LANGUAGES.length) % LANGUAGES.length;
      cardRefs.current[next]?.focus();
    },
    [],
  );

  return (
    <div className="settings-control-group">
      <div className="settings-control-heading">
        <div>
          <h3>{t('settings.language.title', 'Idioma')}</h3>
          <p>{t('settings.language.description', 'Selecione o idioma para toda a interface do energyOS.')}</p>
        </div>
      </div>
      <div
        role="radiogroup"
        aria-label={t('settings.language.title', 'Idioma')}
        className={styles.grid}
      >
        {LANGUAGES.map((option, index) => (
          <LanguageCard
            key={option.code}
            option={option}
            selected={language === option.code}
            tabIndex={language === option.code || (index === 0 && !LANGUAGES.some((l) => l.code === language)) ? 0 : -1}
            disabled={isLoading || pending !== null}
            reducedMotion={Boolean(reducedMotion)}
            label={t(option.labelKey, option.native)}
            onSelect={() => void handleSelect(option)}
            onArrow={(direction) => moveFocus(index, direction)}
            registerRef={(element) => {
              cardRefs.current[index] = element;
            }}
          />
        ))}
      </div>
    </div>
  );
}
