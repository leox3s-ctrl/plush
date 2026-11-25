/**
 * Brücke zur Desktop-App (Tauri, Ordner desktop/). Im Browser gibt es window.__TAURI__ nicht,
 * dann tut jeder Aufruf nichts. Die App erlaubt diese Befehle nur für die eingetragene Server-Adresse.
 */
type Tauri = { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } };
const T = (globalThis as { __TAURI__?: Tauri }).__TAURI__;

export const inDesktop = !!T?.core;
export const desk = (cmd: string, args?: Record<string, unknown>) =>
  T?.core ? T.core.invoke(cmd, args).catch((e) => { console.warn('Desktop-Befehl fehlgeschlagen:', cmd, e); }) : Promise.resolve(undefined);
/** Wie desk, aber Fehler kommen als Ausnahme mit lesbarem Text an (für Formulare). */
export const deskTry = <R = unknown>(cmd: string, args?: Record<string, unknown>): Promise<R> =>
  T?.core ? (T.core.invoke(cmd, args) as Promise<R>).catch((e) => { throw new Error(typeof e === 'string' ? e : e?.message ?? String(e)); }) : Promise.reject(new Error('Das geht nur in der Desktop-App.'));
