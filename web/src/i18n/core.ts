/**
 * Gemeinsamer Kern für Oberfläche und Server: Der deutsche Text ist der Schlüssel, das Wörterbuch liefert
 * die englische Fassung. Fehlt ein Eintrag, bleibt es deutsch. Platzhalter: {name} → vars.name.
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
