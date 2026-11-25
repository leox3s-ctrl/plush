/**
 * Brücke zur Desktop-App (Tauri, Ordner desktop/). Im Browser gibt es window.__TAURI__ nicht,
 * dann tut jeder Aufruf nichts. Die App erlaubt diese Befehle nur für die eingetragene Server-Adresse.
 */
type Tauri = { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } };
const T = (globalThis as { __TAURI__?: Tauri }).__TAURI__;

export const inDesktop = !!T?.core;
export const desk = (cmd: string, args?: Record<string, unknown>) =>
  T?.core ? T.core.invoke(cmd, args).catch((e) => { console.warn('Desktop-Befehl fehlgeschlagen:', cmd, e); }) : Promise.resolve(undefined);
