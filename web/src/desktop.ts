/**
 * Bridge to the apps: desktop (Tauri, folder desktop/) and iPhone (SwiftUI, folder ios/).
 * In the browser neither exists, so every call does nothing. Both apps only allow the commands for the configured server address.
 */
import { t } from './i18n';

type Tauri = { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } };
type IOS = { postMessage: (msg: { cmd: string; args?: Record<string, unknown> }) => Promise<unknown> };
const T = (globalThis as { __TAURI__?: Tauri }).__TAURI__;
const I = (globalThis as { webkit?: { messageHandlers?: { teamwerk?: IOS } } }).webkit?.messageHandlers?.teamwerk;

/** Mac app (Tauri). */
export const inDesktop = !!T?.core;
/** iPhone app (ios/). */
export const inIOS = !inDesktop && !!I;
if (inIOS) document.documentElement.classList.add('tw-ios');
/** Mac app with the transparent window (build from 2026-12): the page lets the macOS material shine through and draws the title bar itself. */
export const glass = inDesktop && !!(globalThis as { __PLUSH_GLASS__?: number }).__PLUSH_GLASS__;
if (glass) {
  document.documentElement.classList.add('tw-glass');
  // Without a title bar the window needs something to drag by on pages without the agent tabs (sign-in, setup).
  const add = () => {
    const d = document.createElement('div');
    d.className = 'tw-drag';
    d.setAttribute('data-tauri-drag-region', '');
    document.body.appendChild(d);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
}

const invoke = (cmd: string, args?: Record<string, unknown>): Promise<unknown> | null =>
  T?.core ? T.core.invoke(cmd, args) : I ? I.postMessage({ cmd, args: args ?? {} }) : null;

export const desk = (cmd: string, args?: Record<string, unknown>) =>
  invoke(cmd, args)?.catch((e) => { console.warn('App-Befehl fehlgeschlagen:', cmd, e); }) ?? Promise.resolve(undefined);
/** Like desk, but errors arrive as an exception with readable text (for forms). */
export const deskTry = <R = unknown>(cmd: string, args?: Record<string, unknown>): Promise<R> =>
  (invoke(cmd, args) as Promise<R> | null)?.catch((e) => { throw new Error(typeof e === 'string' ? e : e?.message ?? String(e)); }) ?? Promise.reject(new Error(t('Das geht nur in der Plush-App.')));
