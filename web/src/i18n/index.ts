import { makeT, isLang, type Lang, type Vars } from './core';
import { EN } from './en';

export { LANGS, type Lang } from './core';

/**
 * Sprache dieses Browsers. Steht in tw-prefs (folgt über den Server auf alle Geräte), sonst Browsersprache.
 * Wird beim Laden einmal gelesen; ein Wechsel lädt die Seite neu (setLang), damit auch Texte stimmen,
 * die schon beim Laden der Module feststehen.
 */
const detect = (): Lang => {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (isLang(q)) return q;
    const p = JSON.parse(localStorage.getItem('tw-prefs') || '{}')?.lang;
    if (isLang(p)) return p;
  } catch { /* privat-modus */ }
  return /^de\b/i.test(navigator.language || 'de') ? 'de' : 'en';
};
export const lang: Lang = detect();
document.documentElement.lang = lang;

/** Übersetzt einen deutschen Text. t('Hallo {name}', { name }) */
export const t = makeT(EN, () => lang);
/** Zahl und Einheit: tn(n, '{n} Agent', '{n} Agenten'). */
export const tn = (n: number, one: string, many: string, vars?: Vars) => t(n === 1 ? one : many, { n, ...vars });
/** Für Datum und Zahlen (toLocaleString & Co.). */
export const locale = lang === 'en' ? 'en-GB' : 'de-DE';
