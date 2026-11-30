import { call, statusOf, currentStep, type State, type AgentT, type RunT } from './api';
import { Icon } from './ui';
import { act, modelShown, modelsOf } from './bus';
import { t, locale } from './i18n';

/* Shared helpers for agent state and display (G2 shell in g2.tsx, pages in dash.tsx).
   The former Aurora shell (tabs, panel on the right, status bar) has been replaced by g2.tsx. */

/* ---------------- An agent's state as the shell shows it ---------------- */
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
/** What the agent is doing right now, in one line. */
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
/** Readable model name („Opus 5.5“) instead of the ID. */
export const modelName = (s: State, id?: string) => { const m = modelShown(s, id); return modelsOf(s).find((x) => x.id === m)?.label ?? m; };
/** Run number like „#218“: position in the history, stable as long as nothing is deleted. */
export const runNo = (s: State, r: RunT) => s.runs.indexOf(r) + 1;
export const compactN = (n: number) => n >= 1000 ? (n / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) + 'k' : String(n);
export const clockS = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), p2 = (n: number) => String(n).padStart(2, '0'); return h ? `${h}:${p2(m)}:${p2(t % 60)}` : `${m}:${p2(t % 60)}`; };
export const TOOL_NAMES: Record<string, string> = { web: 'Web', files: t('Dateien'), computer: t('Rechner'), code: 'Code', mail: 'Mail', memory: t('Wissen'), terminal: 'Terminal' };
export const toolsOf = (s: State, a: AgentT) => [...a.tools.map((t) => TOOL_NAMES[t] ?? t), ...a.connectors.map((c) => s.connectors.find((x) => x.id === c)?.name ?? c)];

/* ---------------- „Freigeben“ action without a detour through the chat ---------------- */
export const approveNow = (id: string) => act(call('POST', `/approvals/${id}`, { decision: 'approve' }));
