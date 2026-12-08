'use client';

import Image from 'next/image';
import { useLanguage } from '@/lib/language-context';
import type { Language } from '@/lib/language-context';
import { Check } from 'lucide-react';
import styles from './language-selector.module.css';

const LANGUAGES: Array<{ code: Language; flag: string; nameKey: string }> = [
  { code: 'pt-BR', nameKey: 'settings.language.portuguese', flag: '/languages/portuguese.png' },
  { code: 'es', nameKey: 'settings.language.spanish', flag: '/languages/spanish.png' },
  { code: 'en', nameKey: 'settings.language.english', flag: '/languages/english.png' },
];

export function LanguageSelector() {
  const { language, setLanguage, isLoading, t } = useLanguage();

  return (
    <div className="settings-control-group">
      <div className="settings-control-heading">
        <div>
          <h3>{t('settings.language.title', 'Idioma')}</h3>
          <p>{t('settings.language.description', 'Selecione o idioma para toda a interface do energyOS.')}</p>
        </div>
      </div>
      <div className={styles.languageSelector}>
        {LANGUAGES.map((lang) => (
          <button
            key={lang.code}
            type="button"
            onClick={() => void setLanguage(lang.code)}
            disabled={isLoading}
            className={`${styles.languageOption} ${language === lang.code ? styles.selected : ''}`}
            aria-pressed={language === lang.code}
          >
            <Image
              src={lang.flag}
              alt=""
              width={32}
              height={32}
              className={styles.languageFlag}
            />
            <span className={styles.languageLabel}>
              <span className={styles.languageName}>{t(lang.nameKey, lang.code)}</span>
              <span className={styles.languageNative}>{lang.code === 'pt-BR' ? 'Português' : lang.code === 'es' ? 'Español' : 'English'}</span>
            </span>
            {language === lang.code && (
              <Check size={18} className={styles.languageCheck} aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
