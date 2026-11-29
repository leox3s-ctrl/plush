import { AsyncLocalStorage } from 'node:async_hooks';
import { makeT, isLang, type Lang, type Vars } from '../../web/src/i18n/core.ts';
import { EN } from './en/index.ts';

export { type Lang } from '../../web/src/i18n/core.ts';

/**
 * Sprache auf dem Server. In einer Anfrage gilt die Sprache des Browsers (Kopf x-tw-lang, setzt web/src/api.ts),
 * sonst (Telegram, Mail, Zeitpläne) die Sprache des Teams (settings.lang, setzt die Oberfläche beim Umschalten).
 */
const als = new AsyncLocalStorage<Lang>();
let teamLang: () => Lang = () => 'de';
export const setTeamLangSource = (f: () => Lang | undefined) => { teamLang = () => f() ?? 'de'; };
export const currentLang = (): Lang => als.getStore() ?? teamLang();
export const withLang = <T>(l: Lang, f: () => T) => als.run(l, f);
export const langFromHeader = (v: string | undefined): Lang | undefined => (isLang(v) ? v : undefined);

export const t = makeT(EN, currentLang);
export const tn = (n: number, one: string, many: string, vars?: Vars) => t(n === 1 ? one : many, { n, ...vars });
export const locale = () => (currentLang() === 'en' ? 'en-GB' : 'de-DE');
