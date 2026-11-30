import { makeT, isLang, type Lang, type Vars } from './core';
import { EN } from './en';

export { LANGS, type Lang } from './core';

/**
 * Language of this browser. Stored in tw-prefs (follows to all devices via the server), otherwise the browser language.
 * Read once on load; switching reloads the page (setLang), so that texts that are already fixed
 * when the modules load are right too.
 */
const detect = (): Lang => {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (isLang(q)) return q;
    const p = JSON.parse(localStorage.getItem('tw-prefs') || '{}')?.lang;
    if (isLang(p)) return p;
  } catch { /* private mode */ }
  return /^de\b/i.test(navigator.language || 'de') ? 'de' : 'en';
};
export const lang: Lang = detect();
document.documentElement.lang = lang;

/** Translates a German text. t('Hallo {name}', { name }) */
export const t = makeT(EN, () => lang);
/** Number and unit: tn(n, '{n} Agent', '{n} Agenten'). */
export const tn = (n: number, one: string, many: string, vars?: Vars) => t(n === 1 ? one : many, { n, ...vars });
/** For dates and numbers (toLocaleString & co.). */
export const locale = lang === 'en' ? 'en-GB' : 'de-DE';
