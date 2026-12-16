import en from "@/messages/en.json";
import es from "@/messages/es.json";
import ptBR from "@/messages/pt-BR.json";
import type { Language } from "@/lib/language-context";

type PremiumQuickCopy = {
  [Key in Exclude<keyof typeof en.premiumQuickPanel, "calendarSync">]: string;
};

const translations: Record<Language, PremiumQuickCopy> = {
  en: en.premiumQuickPanel,
  es: es.premiumQuickPanel,
  "pt-BR": ptBR.premiumQuickPanel,
};

export function getPremiumQuickCopy(language: Language): PremiumQuickCopy {
  return translations[language];
}

export function formatPremiumQuickCopy(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    String(values[key] ?? ""),
  );
}
