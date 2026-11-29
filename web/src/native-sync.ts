/**
 * Abgleich mit den Apps (desktop.ts): Zahl offener Freigaben, Mitteilungen für neue Anfragen, Antworten aus deren Knöpfen.
 * Auf dem Mac läuft das im Menüleisten-Fenster (tray.tsx), auf dem iPhone in der App selbst (App.tsx).
 * Das iPhone bekommt zusätzlich den Stand für die Live-Aktivität (Dynamic Island und Sperrbildschirm).
 */
import { useEffect, useRef } from 'react';
import { call, currentStep, liveTextOf, type AgentT, type ApprovalT, type State } from './api';
import { desk, inIOS } from './desktop';
import { shapeOf, CHIEF_ID } from './ui';
import { t } from './i18n';

export const KIND: Record<ApprovalT['kind'], string> = { tool: t('möchte ein Werkzeug benutzen'), action: t('braucht dein Ja'), question: t('hat eine Frage'), hire: t('schlägt eine Einstellung vor') };

/** Fellfarben der Plüsch-Figuren wie in pluesch.css (--p), für die Live-Aktivität. */
const HEX: Record<string, string> = { ember: '#e2733f', sun: '#e8b23c', amber: '#e9a23a', clay: '#c9805c', rose: '#e2587a', violet: '#8a7be0', sky: '#4d97d6', teal: '#2fa7a3', mint: '#41ae84', lime: '#93b83d', slate: '#8d96a3' };
const hex = (c?: string) => HEX[c ?? ''] ?? HEX.ember;
/** Form der Figur wie im Bot (ui.tsx), damit Dynamic Island und Sperrbildschirm dieselben Agenten zeigen. */
/** Aussehen für die native Figur (AgentFigure in ios/Shared/TeamwerkActivity.swift). Fell bleibt dort ein Verlauf. */
const lookOf = (a?: AgentT) => (a?.look ? { eyes: a.look.eyes, mouth: a.look.mouth, extra: a.look.extra, cheeks: a.look.cheeks } : undefined);
const shape = (a?: { id: string }) => (!a ? 'nut' : a.id === CHIEF_ID ? 'star' : shapeOf(a.id));

/** Freigeben gibt es nur, wenn nichts gelöscht oder überschrieben wird: sonst erst ansehen. */
const approveVerb = (a: ApprovalT) => a.kind === 'question' || a.effect === 'destructive' ? undefined : a.verb?.trim() || (a.kind === 'hire' ? t('Einstellen') : t('Freigeben'));

/** Knöpfe in der Mitteilung, wie auf der Karte. */
function buttons(a: ApprovalT) {
  if (a.kind === 'question') return { options: (a.options ?? []).slice(0, 4), reply: true };
  return { approve: approveVerb(a), deny: true };
}

type DeskAction = { id: string; decision: 'approve' | 'deny'; answer?: string };

/** Stand für die Live-Aktivität. Ohne Arbeit und ohne offene Freigabe beendet die App sie. */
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
 * enabled: nur in einem Fenster pro App einschalten (Mac: Menüleiste, iPhone: Hauptansicht), sonst kommt jede Mitteilung doppelt.
 * Beim ersten Laden gibt es keine Mitteilung für Altes.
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
    // Anderswo erledigt (Hauptfenster, Telegram …): Mitteilung wegräumen.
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
  // Geplante Nachricht eines Agenten (schedule_message) ist da: Mitteilung wie bei einem Messenger.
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
      // Ohne id: die Apps behandeln eine id als Freigabe (Tipp öffnet das Postfach).
      void desk('notify', { title: ag?.name ?? t('Teamwerk'), body: m.text.replace(/[#*`>]+/g, '').slice(0, 180) });
    }
  }, [msgs, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled) void desk('set_online', { online: !offline }); }, [offline, enabled]);

  // Live-Aktivität (nur iPhone): höchstens alle zwei Sekunden, und nur wenn sich etwas geändert hat.
  const sentAct = useRef('');
  const actTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!s || !enabled || !inIOS) return;
    const next = JSON.stringify(activityOf(s, offline));
    if (next === sentAct.current) return;
    clearTimeout(actTimer.current);
    actTimer.current = window.setTimeout(() => { sentAct.current = next; void desk('activity', JSON.parse(next)); }, sentAct.current ? 2000 : 0);
  }, [s, offline, enabled]);

  // Knopf in einer Mitteilung (oder in der Dynamic Island) gedrückt: Die App sammelt die Antworten, die Seite schickt sie mit ihrer Anmeldung.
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
