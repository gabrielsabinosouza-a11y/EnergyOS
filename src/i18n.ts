import { getRequestConfig } from 'next-intl/server';

export const locales = ['pt-BR', 'es', 'en'] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'pt-BR';

export default getRequestConfig(async ({ locale }) => {
  // Validate that the incoming `locale` parameter is valid
  const resolved = locales.includes(locale as Locale) ? (locale as Locale) : defaultLocale;

  return {
    locale: resolved,
    messages: (await import(`./messages/${resolved}.json`)).default,
    timeZone: 'America/Sao_Paulo',
    now: new Date(),
  };
});
