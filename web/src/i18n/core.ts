/**
 * Shared core for the UI and the server: the German text is the key, the dictionary supplies
 * the English version. If an entry is missing, it stays German. Placeholders: {name} → vars.name.
 */
export type Lang = 'de' | 'en';
export type Vars = Record<string, string | number | null | undefined>;
export type Dict = Record<string, string>;

export const LANGS: { id: Lang; label: string }[] = [{ id: 'de', label: 'Deutsch' }, { id: 'en', label: 'English' }];
export const isLang = (v: unknown): v is Lang => v === 'de' || v === 'en';

export const fill = (s: string, vars?: Vars) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? '') : m)) : s;

export function makeT(dict: Dict, lang: () => Lang) {
  return (de: string, vars?: Vars) => fill(lang() === 'en' ? (dict[de] ?? de) : de, vars);
}
