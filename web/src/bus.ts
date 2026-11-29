import { useSyncExternalStore } from 'react';
import type { State } from './api';
import type { Opt } from './select';
import { saveSynced, onSynced } from './sync';
import { t } from './i18n';

/** Small shared helpers: navigation, toasts, error handling, "seen" markers for unread badges. */
export const go = (r: string) => { location.hash = '#/' + r; };

export type ToastT = { text: string; undo?: () => void; id: number };
let sink: (t: Omit<ToastT, 'id'>) => void = () => {};
export const setToastSink = (f: typeof sink) => { sink = f; };
export const toast = (text: string, undo?: () => void) => sink({ text, undo });
export const act = <T,>(p: Promise<T>) => p.catch((e) => { toast(e.message); return undefined; });

export const agentName = (s: State, id: string) => s.agents.find((a) => a.id === id)?.name ?? 'Agent';
/** Modelle, die gerade wählbar sind: die Claude-Modelle (außer „Ohne Claude“) und die Modelle aller weiteren Anbieter.
 *  Modelle eines Anbieters heißen „@<id>:<modell>“, wie auf dem Server (modelRef). */
export const modelsOf = (s: State): { id: string; label: string; hint?: string; group?: string; logo?: string }[] => [
  ...(s.settings.provider === 'custom' ? [] : s.models.map((m) => ({ ...m, group: 'Claude', logo: 'claude' }))),
  ...(s.settings.endpoints ?? []).flatMap((e) => e.models.map((m) => ({ id: `@${e.id}:${m}`, label: m, hint: e.name, group: e.name, logo: e.preset }))),
];
/** Welches Modell wirklich läuft (wie modelFor auf dem Server), damit die Auswahl nichts Falsches anzeigt. */
export const modelShown = (s: State, id?: string) => {
  const list = modelsOf(s), ok = (x?: string) => !!x && list.some((m) => m.id === x);
  return ok(id) ? id! : ok(s.settings.defaultModel) ? s.settings.defaultModel : list[0]?.id ?? s.settings.defaultModel;
};
/** Nach Anbieter gruppiert (Claude zuerst, dann die weiteren in ihrer Reihenfolge); der Anbieter steht als Überschrift mit Logo. */
export const modelOpts = (s: State, long = false): Opt[] => modelsOf(s).map((m) => ({ value: m.id, label: m.label, hint: long && m.group === 'Claude' ? m.hint : undefined, group: m.group, groupLogo: m.logo }));
export const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || !!t.closest('.pal, .sel-menu, .suggest')); };
export const calm = () => document.documentElement.dataset.motion === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---- unread: when did you last look at each agent's chat ---- */
let seen: Record<string, number> = (() => { try { return JSON.parse(localStorage.getItem('tw-seen') || '{}'); } catch { return {}; } })();
const seenSubs = new Set<() => void>();
export function markSeen(agentId: string, ts = Date.now()) {
  if (seen[agentId] !== undefined && seen[agentId] >= ts) return;
  seen = { ...seen, [agentId]: ts };
  saveSynced('tw-seen', seen);
  seenSubs.forEach((f) => f());
}
/* Vom Server: pro Agent gilt der spätere Zeitpunkt, damit zwei Geräte sich nichts wegnehmen. */
onSynced('tw-seen', (v) => {
  const remote = v && typeof v === 'object' ? v as Record<string, number> : {};
  if (v === undefined) { seen = {}; seenSubs.forEach((f) => f()); return; }
  const next = { ...seen };
  let up = false;
  for (const [k, t] of Object.entries(remote)) if (typeof t === 'number' && !(next[k] >= t)) next[k] = t;
  for (const k of Object.keys(next)) if (!(remote[k] >= next[k])) up = true;
  seen = next;
  if (up) saveSynced('tw-seen', seen);
  seenSubs.forEach((f) => f());
});
export const seenNow = () => seen;
export const useSeen = () => useSyncExternalStore((f) => { seenSubs.add(f); return () => seenSubs.delete(f); }, () => seen);
/** Agent replies you have not looked at yet. First visit counts everything as read. */
export const unreadOf = (s: State, map: Record<string, number>, agentId: string) => {
  const since = map[agentId];
  if (since === undefined) return 0;
  return s.messages.filter((m) => m.agentId === agentId && m.from === 'agent' && !m.groupId && m.ts > since).length;
};

/** Öffnet im Agent-Panel gleich eine Unteransicht (z. B. Verbindungen), auch wenn das Panel schon offen ist. */
let panelView: { id: string; view: string } | null = null;
export function openPanelView(id: string, view: string) { panelView = { id, view }; dispatchEvent(new CustomEvent('tw-panel-view', { detail: panelView })); }
export function takePanelView(id: string) { if (panelView?.id !== id) return null; const v = panelView.view; panelView = null; return v; }
