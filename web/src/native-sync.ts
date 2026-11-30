/**
 * Sync with the apps (desktop.ts): number of open approvals, notifications for new requests, answers from their buttons.
 * On the Mac this runs in the menu bar window (tray.tsx), on the iPhone in the app itself (App.tsx).
 * The iPhone also gets the state for the Live Activity (Dynamic Island and lock screen).
 */
import { useEffect, useRef } from 'react';
import { call, currentStep, liveTextOf, type AgentT, type ApprovalT, type State } from './api';
import { desk, inIOS } from './desktop';
import { shapeOf, CHIEF_ID } from './ui';
import { t } from './i18n';

export const KIND: Record<ApprovalT['kind'], string> = { tool: t('möchte ein Werkzeug benutzen'), action: t('braucht dein Ja'), question: t('hat eine Frage'), hire: t('schlägt eine Einstellung vor') };

/** Fur colours of the plush figures as in pluesch.css (--p), for the Live Activity. */
const HEX: Record<string, string> = { ember: '#e2733f', sun: '#e8b23c', amber: '#e9a23a', clay: '#c9805c', rose: '#e2587a', violet: '#8a7be0', sky: '#4d97d6', teal: '#2fa7a3', mint: '#41ae84', lime: '#93b83d', slate: '#8d96a3' };
const hex = (c?: string) => HEX[c ?? ''] ?? HEX.ember;
/** Shape of the figure as in the bot (ui.tsx), so the Dynamic Island and lock screen show the same agents. */
/** Look of the native figure (AgentFigure in ios/Shared/TeamwerkActivity.swift). The fur stays a gradient there. */
const lookOf = (a?: AgentT) => (a?.look ? { eyes: a.look.eyes, mouth: a.look.mouth, extra: a.look.extra, cheeks: a.look.cheeks } : undefined);
const shape = (a?: { id: string }) => (!a ? 'nut' : a.id === CHIEF_ID ? 'star' : shapeOf(a.id));

/** Approve is only offered when nothing gets deleted or overwritten: otherwise look at it first. */
const approveVerb = (a: ApprovalT) => a.kind === 'question' || a.effect === 'destructive' ? undefined : a.verb?.trim() || (a.kind === 'hire' ? t('Einstellen') : t('Freigeben'));

/** Buttons in the notification, same as on the card. */
function buttons(a: ApprovalT) {
  if (a.kind === 'question') return { options: (a.options ?? []).slice(0, 4), reply: true };
  return { approve: approveVerb(a), deny: true };
}

type DeskAction = { id: string; decision: 'approve' | 'deny'; answer?: string };

/** State for the Live Activity. With no work and no open approval the app ends it. */
function activityOf(s: State, offline: boolean) {
  const open = s.approvals.filter((a) => a.status === 'open').sort((x, y) => x.ts - y.ts);
  const top = open[0];
  const ag = top && s.agents.find((x) => x.id === top.agentId);
  const working = s.agents.filter((a) => a.id in s.live).slice(0, 3).map((a) => ({
    id: a.id, name: a.name, color: hex(a.isChief ? 'sun' : a.color), shape: shape(a), look: lookOf(a),
    step: (currentStep(s, a.id) ?? (liveTextOf(a.id) || t('arbeitet …'))).replace(/\s+/g, ' ').slice(0, 90),
  }));
  return {
    workspace: s.settings.workspace,
    online: !offline,
    open: open.length,
    top: top ? { id: top.id, agent: ag?.name ?? t('Ein Agent'), color: hex(ag?.isChief ? 'sun' : ag?.color), kind: KIND[top.kind], title: top.title.slice(0, 120), approve: approveVerb(top) ?? null, question: top.kind === 'question', shape: shape(ag), look: lookOf(ag) } : null,
    working,
  };
}

/**
 * enabled: only turn on in one window per app (Mac: menu bar, iPhone: main view), otherwise every notification shows up twice.
 * On first load there are no notifications for old items.
 */
export function useNativeSync(s: State | null, offline: boolean, enabled: boolean) {
  const seen = useRef<Set<string> | null>(null);
  const shown = useRef<Set<string>>(new Set());
  const latest = useRef(s);
  latest.current = s;
  const approvals = s?.approvals;
  useEffect(() => {
    if (!s || !enabled) return;
    const open = s.approvals.filter((a) => a.status === 'open');
    void desk('set_badge', { count: open.length });
    const ids = new Set(open.map((a) => a.id));
    // Handled elsewhere (main window, Telegram …): clear the notification.
    const done = [...shown.current].filter((id) => !ids.has(id));
    if (done.length) { done.forEach((id) => shown.current.delete(id)); void desk('notify_clear', { ids: done }); }
    if (!seen.current) { seen.current = ids; return; }
    for (const a of open) {
      if (seen.current.has(a.id)) continue;
      seen.current.add(a.id);
      shown.current.add(a.id);
      const ag = s.agents.find((x) => x.id === a.agentId);
      void desk('notify', { title: `${ag?.name ?? t('Ein Agent')} ${KIND[a.kind]}`, body: a.title, id: a.id, buttons: buttons(a) });
    }
  }, [approvals, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  // A scheduled message from an agent (schedule_message) has arrived: notify like a messenger.
  const msgs = s?.messages;
  const seenMsg = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!s || !enabled) return;
    const rem = s.messages.filter((m) => m.reminder);
    if (!seenMsg.current) { seenMsg.current = new Set(rem.map((m) => m.id)); return; }
    for (const m of rem) {
      if (seenMsg.current.has(m.id)) continue;
      seenMsg.current.add(m.id);
      const ag = s.agents.find((x) => x.id === m.agentId);
      // Without id: the apps treat an id as an approval (tapping opens the inbox).
      void desk('notify', { title: ag?.name ?? t('Plush'), body: m.text.replace(/[#*`>]+/g, '').slice(0, 180) });
    }
  }, [msgs, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled) void desk('set_online', { online: !offline }); }, [offline, enabled]);

  // Live Activity (iPhone only): at most every two seconds, and only when something changed.
  const sentAct = useRef('');
  const actTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!s || !enabled || !inIOS) return;
    const next = JSON.stringify(activityOf(s, offline));
    if (next === sentAct.current) return;
    clearTimeout(actTimer.current);
    actTimer.current = window.setTimeout(() => { sentAct.current = next; void desk('activity', JSON.parse(next)); }, sentAct.current ? 2000 : 0);
  }, [s, offline, enabled]);

  // Button pressed in a notification (or in the Dynamic Island): the app collects the answers, the page sends them with its login.
  const ready = !!s;
  useEffect(() => {
    if (!enabled || !ready) return;
    let busy = false, again = false;
    const run = async (): Promise<void> => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        const list = ((await desk('take_actions')) ?? []) as DeskAction[];
        for (const x of list) {
          const a = latest.current?.approvals.find((y) => y.id === x.id);
          if (!a || a.status !== 'open') continue;
          try { await call('POST', `/approvals/${a.id}`, { decision: x.decision, answer: x.answer || undefined }); }
          catch (e) { void desk('notify', { title: t('Antwort nicht angekommen'), body: `${a.title}: ${(e as Error).message}` }); }
        }
      } finally { busy = false; }
      if (again) { again = false; return run(); }
    };
    void run();
    addEventListener('tw-desk-action', run);
    return () => removeEventListener('tw-desk-action', run);
  }, [ready, enabled]);
}
