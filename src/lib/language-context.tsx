'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api-client';
import ptBR from '@/messages/pt-BR.json';
import es from '@/messages/es.json';
import en from '@/messages/en.json';

export type Language = 'pt-BR' | 'es' | 'en';

const LANGUAGE_STORAGE = 'energyos:language:local';

const MESSAGES: Record<Language, Record<string, unknown>> = {
  'pt-BR': ptBR as Record<string, unknown>,
  es: es as Record<string, unknown>,
  en: en as Record<string, unknown>,
};

interface LanguageContextValue {
  language: Language;
  setLanguage: (lang: Language) => Promise<void>;
  isLoading: boolean;
  /** Traduz `key` (ex.: "navigation.sleep"). Cai para pt-BR e depois para `fallback`. */
  t: (key: string, fallback?: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: 'pt-BR',
  setLanguage: async () => {},
  isLoading: true,
  t: (key, fallback) => fallback ?? key,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>('pt-BR');
  const [isLoading, setIsLoading] = useState(true);
  const authSynced = useRef(false);

  // Initialize language on mount: local preference wins (fast, instant), then
  // the account preference once the authenticated /api/settings responds.
  useEffect(() => {
    const initLanguage = async () => {
      try {
        const stored = localStorage.getItem(LANGUAGE_STORAGE);
        if (stored && isValidLanguage(stored)) {
          setLanguageState(stored as Language);
          updateHtmlLang(stored as Language);
        } else {
          const browserLang = getBrowserLanguage();
          setLanguageState(browserLang);
          updateHtmlLang(browserLang);
          try {
            localStorage.setItem(LANGUAGE_STORAGE, browserLang);
          } catch {
            // localStorage might be full
          }
        }
      } catch {
        setLanguageState('pt-BR');
      } finally {
        setIsLoading(false);
      }
    };

    void initLanguage();
  }, []);

  // Sincroniza com a preferência da conta quando o usuário autentica (e a
  // cada re-login). Local vence se já existir; senão adota a da conta.
  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      try {
        const { auth } = await import('@/lib/firebase');
        if (!auth) return;
        const { onAuthStateChanged } = await import('firebase/auth');
        await new Promise<void>((resolve) => {
          const unsubscribe = onAuthStateChanged(auth, (user) => {
            unsubscribe();
            resolve();
          });
        });
        if (cancelled) return;
        authSynced.current = true;
        const settings = await api.getSettings();
        if (cancelled) return;
        const accountLang = settings.language;
        if (isValidLanguage(accountLang)) {
          const local = (() => {
            try {
              return localStorage.getItem(LANGUAGE_STORAGE);
            } catch {
              return null;
            }
          })();
          if (!local || !isValidLanguage(local)) {
            // Sem escolha local: restaura a preferência salva na conta.
            setLanguageState(accountLang);
            updateHtmlLang(accountLang);
          } else if (local !== accountLang) {
            // Escolha local divergente vence e é enviada para a conta.
            void api.saveSettings({ language: local as Language }).catch(() => undefined);
          }
        }
      } catch {
        // Visitante ou falha de rede: segue com a preferência local.
      }
    };
    void sync();
    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback(async (lang: Language) => {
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

    // Update database (best-effort; visitantes não têm conta)
    try {
      await api.saveSettings({ language: lang });
    } catch {
      // Don't revert - local change is still valid
    }
  }, []);

  const t = useCallback(
    (key: string, fallback?: string): string => {
      const value = lookup(MESSAGES[language], key) ?? lookup(MESSAGES['pt-BR'], key);
      if (typeof value === 'string') return value;
      return fallback ?? key;
    },
    [language],
  );

  const value = useMemo(
    () => ({ language, setLanguage, isLoading, t }),
    [language, setLanguage, isLoading, t],
  );

  return (
    <LanguageContext.Provider value={value}>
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

function lookup(obj: Record<string, unknown>, key: string): unknown {
  let current: unknown = obj;
  for (const part of key.split('.')) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}
