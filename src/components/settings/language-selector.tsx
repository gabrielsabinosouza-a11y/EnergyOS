'use client';

import Image from 'next/image';
import { useLanguage } from '@/lib/language-context';
import type { Language } from '@/lib/language-context';
import { Check } from 'lucide-react';

const LANGUAGES: Array<{ code: Language; label: string; nativeName: string; flag: string }> = [
  { code: 'pt-BR', label: 'Português (Brasil)', nativeName: 'Português', flag: '/languages/portuguese.png' },
  { code: 'es', label: 'Español', nativeName: 'Español', flag: '/languages/spanish.png' },
  { code: 'en', label: 'English', nativeName: 'English', flag: '/languages/english.png' },
];

export function LanguageSelector() {
  const { language, setLanguage, isLoading } = useLanguage();

  if (isLoading) {
    return (
      <div className="settings-control-group">
        <div className="settings-control-heading">
          <div>
            <h3>Idioma</h3>
            <p>Carregando...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="settings-control-group">
      <div className="settings-control-heading">
        <div>
          <h3>Idioma</h3>
          <p>Selecione o idioma para toda a interface do energyOS.</p>
        </div>
      </div>
      <div className="language-selector">
        {LANGUAGES.map((lang) => (
          <button
            key={lang.code}
            type="button"
            onClick={() => void setLanguage(lang.code)}
            className={`language-option ${language === lang.code ? 'selected' : ''}`}
            aria-pressed={language === lang.code}
          >
            <Image
              src={lang.flag}
              alt={`${lang.label} flag`}
              width={32}
              height={32}
              className="language-flag"
            />
            <span className="language-label">
              <span className="language-name">{lang.label}</span>
              <span className="language-native">{lang.nativeName}</span>
            </span>
            {language === lang.code && (
              <Check size={18} className="language-check" aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
