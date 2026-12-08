import es from './es.json';
import en from './en.json';

export const LOCALES = ['es', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'es';

export type MessageKey = keyof typeof es;

const catalogs: Record<Locale, Record<MessageKey, string>> = { es, en };

export function t(locale: Locale, key: MessageKey): string {
  return catalogs[locale][key];
}

/** Como t(), sustituyendo marcadores {nombre}. */
export function tp(locale: Locale, key: MessageKey, params: Record<string, string | number>): string {
  return t(locale, key).replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
}

export function detectLocale(language: string | undefined): Locale {
  return language?.toLowerCase().startsWith('en') ? 'en' : DEFAULT_LOCALE;
}
