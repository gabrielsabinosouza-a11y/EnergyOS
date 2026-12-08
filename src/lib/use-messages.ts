"use client";

import { useLanguage, type Language } from "./language-context";
import ptBR from "@/messages/pt-BR.json";
import esMessages from "@/messages/es.json";
import enMessages from "@/messages/en.json";

const MESSAGES: Record<Language, Record<string, unknown>> = {
  "pt-BR": ptBR,
  es: esMessages,
  en: enMessages,
};

/**
 * Retorna as mensagens de `namespace` no idioma do usuário, com fallback para
 * pt-BR. A paridade de chaves entre os arquivos de idioma é garantida pelo
 * build (`npm run i18n:validate`).
 */
export function useMessages<T = Record<string, string>>(namespace: string): T {
  const { language } = useLanguage();
  const bundle = MESSAGES[language] ?? MESSAGES["pt-BR"];
  return (bundle[namespace] ?? MESSAGES["pt-BR"][namespace]) as T;
}
