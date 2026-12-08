'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api-client';

export type Language = 'pt-BR' | 'es' | 'en';

const LANGUAGE_COOKIE = 'energyos:language';
const LANGUAGE_STORAGE = 'energyos:language:local';

interface LanguageContextValue {
  language: Language;
  setLanguage: (lang: Language) => Promise<void>;
  isLoading: boolean;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: 'pt-BR',
  setLanguage: async () => {},
  isLoading: true,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>('pt-BR');
  const [isLoading, setIsLoading] = useState(true);

  // Initialize language on mount
  useEffect(() => {
    const initLanguage = async () => {
      try {
        // Try to get from localStorage first (fastest)
        const stored = localStorage.getItem(LANGUAGE_STORAGE);
        if (stored && isValidLanguage(stored)) {
          setLanguageState(stored as Language);
          updateHtmlLang(stored as Language);
          setIsLoading(false);
          return;
        }

        // Try to get from database
        const settings = await api.getSettings();
        if (settings.language && isValidLanguage(settings.language)) {
          const lang = settings.language as Language;
          setLanguageState(lang);
          updateHtmlLang(lang);
          try {
            localStorage.setItem(LANGUAGE_STORAGE, lang);
          } catch {
            // localStorage might be full
          }
          setIsLoading(false);
          return;
        }

        // Fall back to browser language
        const browserLang = getBrowserLanguage();
        setLanguageState(browserLang);
        updateHtmlLang(browserLang);
        try {
          localStorage.setItem(LANGUAGE_STORAGE, browserLang);
        } catch {
          // localStorage might be full
        }
      } catch {
        // If all fails, use default
        setLanguageState('pt-BR');
        updateHtmlLang('pt-BR');
      } finally {
        setIsLoading(false);
      }
    };

    initLanguage();
  }, []);

  const setLanguage = async (lang: Language) => {
    if (!isValidLanguage(lang)) return;

    // Update local state immediately
    setLanguageState(lang);
    updateHtmlLang(lang);

    // Update localStorage
    try {
      localStorage.setItem(LANGUAGE_STORAGE, lang);
    } catch {
      // localStorage might be full
    }

    // Update database
    try {
      await api.saveSettings({ language: lang });
    } catch (error) {
      console.error('Failed to save language preference:', error);
      // Don't revert - local change is still valid
    }
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, isLoading }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within LanguageProvider');
  }
  return context;
}

function isValidLanguage(lang: unknown): lang is Language {
  return lang === 'pt-BR' || lang === 'es' || lang === 'en';
}

function getBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'pt-BR';

  const browserLang = navigator.language.toLowerCase();

  if (browserLang.startsWith('es')) return 'es';
  if (browserLang.startsWith('en')) return 'en';
  if (browserLang.startsWith('pt')) return 'pt-BR';

  return 'pt-BR';
}

function updateHtmlLang(lang: Language) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
}
