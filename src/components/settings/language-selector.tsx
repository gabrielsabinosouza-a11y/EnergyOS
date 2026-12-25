'use client';

import { useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { useLanguage, getTranslated } from '@/lib/language-context';
import type { Language } from '@/lib/language-context';
import { APP_TOAST_EVENT } from '@/lib/focus-conflict';
import styles from './language-selector.module.css';

interface LanguageOption {
  code: Language;
  /** Native name — always written in its own language. */
  name: string;
  flag: string;
}

const LANGUAGES: LanguageOption[] = [
  { code: 'pt-BR', name: 'Português', flag: '/languages/portuguese.png' },
  { code: 'es', name: 'Español', flag: '/languages/spanish.png' },
  { code: 'en', name: 'English', flag: '/languages/english.png' },
];

function dispatchToast(title: string, variant: 'success' | 'error') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(APP_TOAST_EVENT, {
      detail: { title, variant, durationMs: 2600 },
    }),
  );
}

export function LanguageSelector() {
  const { language, setLanguage, isLoading, t } = useLanguage();
  const [pending, setPending] = useState<Language | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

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

  const moveFocus = useCallback((from: number, direction: 1 | -1) => {
    const next = (from + direction + LANGUAGES.length) % LANGUAGES.length;
    optionRefs.current[next]?.focus();
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        moveFocus(index, 1);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        moveFocus(index, -1);
      }
    },
    [moveFocus],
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
        className={styles.segmented}
      >
        {LANGUAGES.map((option, index) => {
          const selected = language === option.code;
          return (
            <button
              key={option.code}
              ref={(element) => {
                optionRefs.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected || (index === 0 && !LANGUAGES.some((l) => l.code === language)) ? 0 : -1}
              disabled={isLoading || pending !== null}
              onClick={() => void handleSelect(option)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`${styles.option} ${selected ? styles.selected : ''}`}
            >
              <Image src={option.flag} alt="" width={18} height={18} className={styles.flag} />
              <span className={styles.name}>{option.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
