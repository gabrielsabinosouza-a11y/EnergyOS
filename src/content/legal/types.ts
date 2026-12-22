import type { Language } from "@/lib/language-context";

export type LegalKind = "privacy" | "terms";

export type LegalBlock =
  | { kind: "p"; text: string }
  | { kind: "sub"; text: string }
  | { kind: "ul"; items: string[] };

export interface LegalSection {
  id: string;
  title: string;
  blocks: LegalBlock[];
}

export interface LegalDocument {
  eyebrow: string;
  title: string;
  updatedLabel: string;
  intro: string;
  draftNotice: string;
  sections: LegalSection[];
}

export interface LegalUiStrings {
  home: string;
  login: string;
  privacy: string;
  terms: string;
  toc: string;
  legal: string;
  footerTagline: string;
  languageLabel: string;
}

export const LEGAL_UI: Record<Language, LegalUiStrings> = {
  "pt-BR": {
    home: "Início",
    login: "Entrar",
    privacy: "Política de Privacidade",
    terms: "Termos de Uso",
    toc: "Nesta página",
    legal: "LEGAL",
    footerTagline: "Seu ritmo, com clareza.",
    languageLabel: "Idioma",
  },
  en: {
    home: "Home",
    login: "Sign in",
    privacy: "Privacy Policy",
    terms: "Terms of Use",
    toc: "On this page",
    legal: "LEGAL",
    footerTagline: "Your rhythm, with clarity.",
    languageLabel: "Language",
  },
  es: {
    home: "Inicio",
    login: "Iniciar sesión",
    privacy: "Política de Privacidad",
    terms: "Términos de Uso",
    toc: "En esta página",
    legal: "LEGAL",
    footerTagline: "Tu ritmo, con claridad.",
    languageLabel: "Idioma",
  },
};
