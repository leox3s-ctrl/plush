/**
 * Brücke zu den Apps: Desktop (Tauri, Ordner desktop/) und iPhone (SwiftUI, Ordner ios/).
 * Im Browser gibt es keine von beiden, dann tut jeder Aufruf nichts. Beide Apps erlauben die Befehle nur für die eingetragene Server-Adresse.
 */
import { t } from './i18n';

type Tauri = { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } };
type IOS = { postMessage: (msg: { cmd: string; args?: Record<string, unknown> }) => Promise<unknown> };
const T = (globalThis as { __TAURI__?: Tauri }).__TAURI__;
const I = (globalThis as { webkit?: { messageHandlers?: { teamwerk?: IOS } } }).webkit?.messageHandlers?.teamwerk;

/** Mac-App (Tauri). */
export const inDesktop = !!T?.core;
/** iPhone-App (ios/). */
export const inIOS = !inDesktop && !!I;
if (inIOS) document.documentElement.classList.add('tw-ios');

const invoke = (cmd: string, args?: Record<string, unknown>): Promise<unknown> | null =>
  T?.core ? T.core.invoke(cmd, args) : I ? I.postMessage({ cmd, args: args ?? {} }) : null;

export const desk = (cmd: string, args?: Record<string, unknown>) =>
  invoke(cmd, args)?.catch((e) => { console.warn('App-Befehl fehlgeschlagen:', cmd, e); }) ?? Promise.resolve(undefined);
/** Wie desk, aber Fehler kommen als Ausnahme mit lesbarem Text an (für Formulare). */
export const deskTry = <R = unknown>(cmd: string, args?: Record<string, unknown>): Promise<R> =>
  (invoke(cmd, args) as Promise<R> | null)?.catch((e) => { throw new Error(typeof e === 'string' ? e : e?.message ?? String(e)); }) ?? Promise.reject(new Error(t('Das geht nur in der Teamwerk-App.')));
