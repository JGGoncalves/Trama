import { en } from './locales/en';
import { ptBR } from './locales/pt-BR';
import { es } from './locales/es';

export type AppLanguage = 'en' | 'pt-BR' | 'es';
export type I18nKey = keyof typeof en;

const DICT: Record<AppLanguage, Record<I18nKey, string>> = {
  en,
  'pt-BR': ptBR,
  es
};

export function tr(lang: AppLanguage, key: I18nKey): string {
  return DICT[lang]?.[key] ?? DICT.en[key];
}
