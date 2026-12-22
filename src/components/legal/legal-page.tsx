"use client";

import Image from "next/image";
import Link from "next/link";
import { useLanguage, type Language } from "@/lib/language-context";
import { LEGAL_UI, PRIVACY, TERMS, type LegalDocument, type LegalKind } from "@/content/legal";

const LANGUAGES: Array<{ code: Language; short: string; label: string }> = [
  { code: "pt-BR", short: "PT", label: "Português" },
  { code: "en", short: "EN", label: "English" },
  { code: "es", short: "ES", label: "Español" },
];

function renderBlocks(doc: LegalDocument) {
  return doc.sections.map((section) => (
    <section key={section.id} id={section.id} className="legal-section">
      <h2>{section.title}</h2>
      {section.blocks.map((block, index) => {
        if (block.kind === "sub") {
          return (
            <h3 key={`${section.id}-h-${index}`} className="legal-subheading">
              {block.text}
            </h3>
          );
        }
        if (block.kind === "ul") {
          return (
            <ul key={`${section.id}-ul-${index}`} className="legal-list">
              {block.items.map((item, itemIndex) => (
                <li key={`${section.id}-li-${index}-${itemIndex}`}>{item}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={`${section.id}-p-${index}`} className="legal-paragraph">
            {block.text}
          </p>
        );
      })}
    </section>
  ));
}

export function LegalPage({ kind }: { kind: LegalKind }) {
  const { language, setLanguage } = useLanguage();
  const ui = LEGAL_UI[language];
  const doc = kind === "privacy" ? PRIVACY[language] : TERMS[language];
  const otherHref = kind === "privacy" ? "/terms" : "/privacy";
  const otherLabel = kind === "privacy" ? ui.terms : ui.privacy;

  return (
    <div className="legal-page">
      <div className="legal-grain" aria-hidden="true" />

      <header className="legal-header">
        <div className="legal-header-inner">
          <Link href="/" className="legal-brand" aria-label="energyOS">
            <Image src="/premium_icons/logo.png" alt="" width={28} height={28} priority />
            <span>
              energy<span className="legal-brand-accent">OS</span>
            </span>
          </Link>

          <nav className="legal-nav" aria-label={ui.legal}>
            <Link href="/">{ui.home}</Link>
            <Link href={otherHref}>{otherLabel}</Link>
            <Link href="/login">{ui.login}</Link>
          </nav>

          <div className="legal-lang" role="group" aria-label={ui.languageLabel}>
            {LANGUAGES.map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => void setLanguage(item.code)}
                aria-pressed={language === item.code}
                title={item.label}
                className={`legal-lang-btn${language === item.code ? " is-active" : ""}`}
              >
                {item.short}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="legal-main">
        <div className="legal-hero">
          <span className="legal-eyebrow">{doc.eyebrow}</span>
          <h1>{doc.title}</h1>
          <p className="legal-updated">{doc.updatedLabel}</p>
          <p className="legal-intro">{doc.intro}</p>
          <p className="legal-draft">{doc.draftNotice}</p>
        </div>

        <div className="legal-layout">
          <aside className="legal-toc" aria-label={ui.toc}>
            <span className="legal-toc-title">{ui.toc}</span>
            <nav>
              {doc.sections.map((section) => (
                <a key={section.id} href={`#${section.id}`}>
                  {section.title}
                </a>
              ))}
            </nav>
          </aside>

          <article className="legal-article">{renderBlocks(doc)}</article>
        </div>
      </main>

      <footer className="legal-footer">
        <Link href="/" className="legal-brand">
          <span>
            energy<span className="legal-brand-accent">OS</span>
          </span>
        </Link>
        <span>{ui.footerTagline}</span>
        <div>
          <Link href="/privacy">{ui.privacy}</Link>
          <Link href="/terms">{ui.terms}</Link>
          <Link href="/login">{ui.login}</Link>
        </div>
        <small>© {new Date().getFullYear()} energyOS</small>
      </footer>
    </div>
  );
}
