import { call, statusOf, currentStep, type State, type AgentT, type RunT } from './api';
import { Icon } from './ui';
import { act, modelShown, modelsOf } from './bus';
import { t, locale } from './i18n';

/* Gemeinsame Helfer für Zustand und Anzeige der Agenten (G2-Hülle in g2.tsx, Seiten in dash.tsx).
   Die frühere Aurora-Hülle (Tabs, Panel rechts, Statusleiste) ist durch g2.tsx ersetzt. */

/* ---------------- Zustand eines Agenten, wie ihn die Hülle zeigt ---------------- */
export type Look = 'running' | 'waiting' | 'idle' | 'error' | 'done';
export const LOOK: Record<Look, string> = { running: t('Arbeitet'), waiting: t('Braucht dich'), idle: t('Bereit'), error: t('Blockiert'), done: t('Fertig') };
const lastRun = (s: State, id: string) => { for (let i = s.runs.length - 1; i >= 0; i--) if (s.runs[i].agentId === id) return s.runs[i]; return undefined; };
export function lookOf(s: State, a: AgentT): Look {
  const st = statusOf(s, a.id);
  if (st !== 'idle') return st;
  const r = lastRun(s, a.id);
  if (r?.status === 'error' && Date.now() - (r.endedAt ?? r.startedAt) < 6 * 36e5) return 'error';
  if (r?.status === 'done' && Date.now() - (r.endedAt ?? 0) < 3 * 6e4) return 'done';
  return 'idle';
}
/** Was der Agent gerade tut, in einer Zeile. */
export function nowOf(s: State, a: AgentT, look = lookOf(s, a)) {
  if (look === 'running') return currentStep(s, a.id) ?? (a.isChief ? t('Koordiniert das Team') : t('Arbeitet …'));
  if (look === 'waiting') { const ap = s.approvals.find((x) => x.agentId === a.id && x.status === 'open'); return ap ? t('Wartet auf dich · {title}', { title: ap.title }) : t('Wartet auf dich'); }
  if (look === 'error') return t('Blockiert') + ' · ' + (lastRun(s, a.id)?.error ?? t('Lauf mit Fehler beendet')).replace(/\s+/g, ' ').slice(0, 90);
  if (look === 'done') return t('Fertig') + ' · ' + (lastRun(s, a.id)?.title ?? '');
  return a.isChief ? t('Bereit, Aufträge zu verteilen') : shortRole(a);
}
export const shortRole = (a: AgentT) => a.role.split(/[.,:;]| und | and /)[0].trim();
export function StateTag({ look, short }: { look: Look; short?: boolean }) {
  return (
    <span className={'au-state l-' + look}>
      {look === 'error' ? <Icon n="alert" size={13} /> : look === 'done' ? <Icon n="check" size={13} /> : look === 'running' ? <i className="au-dot" /> : <i className="au-dot" />}
      {!short && LOOK[look]}
    </span>
  );
}
/** Lesbarer Modellname („Opus 5.5“) statt der ID. */
export const modelName = (s: State, id?: string) => { const m = modelShown(s, id); return modelsOf(s).find((x) => x.id === m)?.label ?? m; };
/** Laufnummer wie „#218“: Position im Verlauf, stabil solange nichts gelöscht wird. */
export const runNo = (s: State, r: RunT) => s.runs.indexOf(r) + 1;
export const compactN = (n: number) => n >= 1000 ? (n / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) + 'k' : String(n);
export const clockS = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), p2 = (n: number) => String(n).padStart(2, '0'); return h ? `${h}:${p2(m)}:${p2(t % 60)}` : `${m}:${p2(t % 60)}`; };
export const TOOL_NAMES: Record<string, string> = { web: 'Web', files: t('Dateien'), computer: t('Rechner'), code: 'Code', mail: 'Mail', memory: t('Wissen'), terminal: 'Terminal' };
export const toolsOf = (s: State, a: AgentT) => [...a.tools.map((t) => TOOL_NAMES[t] ?? t), ...a.connectors.map((c) => s.connectors.find((x) => x.id === c)?.name ?? c)];

/* ---------------- Aktion „Freigeben“ ohne Umweg über den Chat ---------------- */
export const approveNow = (id: string) => act(call('POST', `/approvals/${id}`, { decision: 'approve' }));
