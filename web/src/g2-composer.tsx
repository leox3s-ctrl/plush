import { useNarrow } from './home';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { call, statusOf, type State, type AgentT, type ApprovalT, type RunT } from './api';
import { Bot, Icon } from './ui';
import { ProviderLogo } from './provider-logo';
import { act, toast, go, modelOpts, modelShown, calm } from './bus';
import { ApprovalCard, decideApproval, useAttach, UpChip, ReplyBar, MAX_FILES, type ComposerApi, type Voice, type ReplyT } from './chat';
import { useRecorder, RecordBar, MicButton, canRecord } from './voice';
import { agentModeOpts, modeOf, modeLabel, setAgentMode } from './freiraum';
import { actionGroups, filterGroups, flat, ActionList, setActiveComposer, vw, type ComposerHook, type Act } from './g2-actions';
import { agentPath } from './threads';
import { lookOf, modelName, clockS } from './shell';
import { t, tn, locale } from './i18n';

/* Das Eingabefeld als Zentrale (breite Ansicht): @ für Agenten, / für Aktionen, Büroklammer für Dateien und Dienste,
   Chips für Empfänger, Freiraum und Modell. Arbeitet der Agent, läuft ein feiner Rand ums Feld; wartet eine Freigabe,
   wird das Feld zur Freigabe. Gleich im Chat und auf der Startseite. */

export type G2ComposerProps = {
  s: State;
  /** Empfänger: im Chat der Agent des Chats, auf der Startseite der gewählte (Standard: Koordination). */
  agent: AgentT;
  mode: 'chat' | 'home';
  busy?: boolean;
  busyHere?: boolean;
  elsewhere?: string;
  asks?: ApprovalT[];
  run?: RunT;
  api?: RefObject<ComposerApi | null>;
  onSend: (text: string, files: string[], voice?: Voice) => Promise<unknown>;
  /** Startseite: anderer Empfänger (null = zurück zur Koordination). */
  onTarget?: (id: string | null) => void;
  /** Startseite: mehrere Agenten mit @ gewählt → Gruppenchat mit ihnen anlegen. */
  onGroup?: (ids: string[], text: string) => void;
  /** Chat: vorbereitete Antwort auf eine Nachricht (steht über dem Feld, geht mit dem nächsten Senden raus). */
  reply?: ReplyT | null;
  clearReply?: () => void;
};

type Pop = { kind: 'at' | 'slash' | 'clip'; q: string; start: number };
type Menu = 'to' | 'mode' | 'model' | null;
const STL: Record<string, string> = { running: t('arbeitet'), waiting: t('braucht dich'), error: t('blockiert'), done: t('fertig'), idle: t('bereit') };

function useTick(on: boolean) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => setN(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return on ? n : Date.now();
}

/** Feiner Rand in der Akzentfarbe, der ums Feld läuft. Bei „Bewegung: Ruhig“ steht der Rand still. */
function Trace({ host, on }: { host: RefObject<HTMLDivElement | null>; on: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const rect = useRef<SVGRectElement>(null);
  useEffect(() => {
    const el = host.current, r = rect.current, sv = svg.current;
    if (!el || !r || !sv || !on) return;
    let anim: Animation | null = null;
    const size = () => {
      const w = el.offsetWidth, h = el.offsetHeight;
      sv.setAttribute('width', String(w)); sv.setAttribute('height', String(h)); sv.setAttribute('viewBox', `0 0 ${w} ${h}`);
      r.setAttribute('x', '.8'); r.setAttribute('y', '.8'); r.setAttribute('width', String(Math.max(0, w - 1.6))); r.setAttribute('height', String(Math.max(0, h - 1.6)));
      const rad = Math.min(24, (h - 1.6) / 2); r.setAttribute('rx', String(rad)); r.setAttribute('ry', String(rad));
      if (calm() || typeof r.animate !== 'function') { r.style.strokeDasharray = ''; anim?.cancel(); anim = null; return; }
      const len = r.getTotalLength(), seg = Math.max(70, len * 0.14);
      r.style.strokeDasharray = `${seg} ${len - seg}`;
      const t = anim?.currentTime ?? 0;
      anim?.cancel();
      anim = r.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -len }], { duration: 3200, iterations: Infinity });
      anim.currentTime = t;
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    return () => { ro.disconnect(); anim?.cancel(); };
  }, [on]);
  if (!on) return null;
  return <svg ref={svg} className="g2-trace" aria-hidden="true"><rect ref={rect} /></svg>;
}

export function G2Composer({ s, agent, mode, busy = false, busyHere = false, elsewhere, asks = [], run, api, onSend, onTarget, onGroup, reply, clearReply }: G2ComposerProps) {
  const home = mode === 'home';
  const [text, setText] = useState('');
  const [pop, setPop] = useState<Pop | null>(null);
  const [idx, setIdx] = useState(0);
  const [menu, setMenu] = useState<Menu>(null);
  /* Modell-Menü in zwei Stufen: erst der Anbieter, dann seine Modelle. null = Anbieter-Liste. */
  const [mProv, setMProv] = useState<string | null>(null);
  useEffect(() => { if (menu !== 'model') setMProv(null); }, [menu]);
  const [live, setLive] = useState(false);
  const [askI, setAskI] = useState(0);
  const [drag, setDrag] = useState(false);
  /** Startseite: mit @ gewählte Agenten. Einer = Empfänger, mehrere = Gruppenchat. */
  const [tags, setTags] = useState<string[]>([]);
  const att = useAttach(agent.id);
  const ta = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const now = useTick(busyHere && !!run);
  // Wechselt der Empfänger, liegen hochgeladene Dateien beim alten Agenten: verwerfen.
  const firstAgent = useRef(agent.id);
  useEffect(() => { if (firstAgent.current !== agent.id) { firstAgent.current = agent.id; att.reset(); } }, [agent.id]);
  useLayoutEffect(() => { const e = ta.current; if (e) { e.style.height = 'auto'; e.style.height = Math.min(e.scrollHeight, 200) + 'px'; } }, [text]);
  useEffect(() => { if (!busyHere) setLive(false); }, [busyHere]);

  const ask = asks.length ? asks[Math.min(askI, asks.length - 1)] : undefined;
  useEffect(() => { if (askI >= asks.length && asks.length) setAskI(asks.length - 1); }, [asks.length]);
  const working = busyHere && !!run && !ask;

  /* ---------- Sprachnachricht ---------- */
  // Zwei Bilder warten: das Feld kommt erst zurück, wenn die Aufnahmeleiste weg ist.
  const intoField = (txt: string) => { setText((x) => (x ? x.replace(/\s*$/, ' ') : '') + txt); requestAnimationFrame(() => requestAnimationFrame(() => ta.current?.focus())); };
  const voiceDone = (sendIt: boolean) => vr.finish(sendIt, async (v) => {
    if (!sendIt || !v.path) return intoField(v.text);
    const ok = await onSend(v.text, att.files.map((f) => f.path), { path: v.path, ms: v.ms });
    if (ok) att.clearSent(); else intoField(v.text);
  });
  const vr = useRecorder(agent.id, () => void voiceDone(false), () => void voiceDone(!busy));

  /* ---------- Senden ---------- */
  const closeAll = () => { setPop(null); setMenu(null); };
  const send = async (txt = text) => {
    const body = txt.trim();
    // Wartet hier eine Anfrage: leer + Enter gibt frei; Text ist bei Fragen die Antwort, sonst ein Änderungswunsch.
    if (ask) {
      if (!body) { if (ask.kind !== 'question') void decideApproval(ask, 'approve'); else ta.current?.focus(); return; }
      const r = await decideApproval(ask, ask.kind === 'question' ? 'approve' : 'deny', body);
      if (r) { setText(''); toast(ask.kind === 'question' ? t('Antwort an {name} geschickt.', { name: agent.name }) : t('{name} bekommt deinen Hinweis und macht es anders.', { name: agent.name })); }
      return;
    }
    if (!body) return;
    if (home && tags.length > 1) { onGroup?.(tags, body); return; }
    if (att.loading || vr.busy) { toast(vr.busy ? t('Die Sprachnachricht wird noch verschriftet.') : t('Warte kurz, die Datei lädt noch hoch.')); return; }
    // Arbeitet der Agent in diesem Chat: nachsteuern statt warten. Die Anweisung geht in den laufenden Auftrag.
    if (busyHere) {
      if (att.files.length) { toast(t('Dateien gehen erst mit dem nächsten Auftrag mit. Schick sie, sobald er fertig ist.')); return; }
      // Eine vorbereitete Antwort geht als Zitat mit, damit der Agent weiß, worauf sich das bezieht.
      const r = await act(call<{ how?: string }>('POST', `/agents/${agent.id}/instruct`, { text: reply ? `${reply.who === 'Du' ? t('Zu meiner Nachricht: „{text}“', { text: reply.text }) : t('Zu deiner Nachricht: „{text}“', { text: reply.text })}\n\n${body}` : body }));
      if (r) { setText(''); clearReply?.(); toast(r.how === 'live' ? t('{name} liest es beim nächsten Schritt.', { name: agent.name }) : t('Kommt dran, sobald {name} fertig ist.', { name: agent.name })); }
      return;
    }
    if (busy) { toast(elsewhere ? t('{name} arbeitet gerade in „{chat}“. Schick den Auftrag, sobald das fertig ist.', { name: agent.name, chat: elsewhere }) : t('{name} arbeitet gerade. Schick den Auftrag, sobald das fertig ist.', { name: agent.name })); return; }
    const ok = await onSend(body, att.files.map((f) => f.path));
    if (ok) { setText(''); att.clearSent(); closeAll(); if (home) setTags([]); }
  };
  const stop = () => act(call<{ dropped: number }>('POST', `/agents/${agent.id}/stop`)).then((r) => { if (r) toast(r.dropped ? tn(r.dropped, 'Angehalten. {n} wartender Auftrag verworfen.', 'Angehalten. {n} wartende Aufträge verworfen.') : t('{name} ist angehalten.', { name: agent.name })); });

  /* ---------- Schnittstellen nach außen ---------- */
  if (api) (api as { current: ComposerApi | null }).current = { fill: (x) => { setText(x); ta.current?.focus(); }, send: (x) => void send(x), upload: att.upload, drag: setDrag, focus: () => ta.current?.focus() };
  const hook = useRef<ComposerHook | null>(null);
  useEffect(() => {
    const h: ComposerHook = { agent, fill: (t) => { setText(t); requestAnimationFrame(() => { const e = ta.current; if (e) { e.focus(); e.setSelectionRange(t.length, t.length); } }); }, voice: () => void vr.start(), pick: () => picker.current?.click() };
    // Die Chatliste unter einem offenen Chat (App.tsx, .m-under) ist nicht das Feld, in das Befehle schreiben sollen.
    if (wrap.current?.closest('.m-under')) return;
    setActiveComposer(h);
    const prev = hook.current; hook.current = h;
    return () => setActiveComposer(null, h ?? prev);
  });
  // Klick daneben schließt Menüs und Listen.
  useEffect(() => {
    if (!pop && !menu) return;
    const f = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) closeAll(); };
    addEventListener('mousedown', f); return () => removeEventListener('mousedown', f);
  }, [!!pop, menu]);

  /* ---------- @ und / ---------- */
  const scan = (v: string, caret: number) => {
    const before = v.slice(0, caret);
    const at = before.match(/(?:^|\s)@([\p{L}\p{N}_-]{0,24})$/u);
    if (at) { setPop({ kind: 'at', q: at[1], start: caret - at[1].length - 1 }); setIdx(0); return; }
    const sl = before.match(/^\/([\p{L}\p{N} &-]{0,30})$/u);
    if (sl) { setPop({ kind: 'slash', q: sl[1], start: 0 }); setIdx(0); return; }
    if (pop && pop.kind !== 'clip') setPop(null);
  };
  const pickAgent = (a: AgentT) => {
    if (!pop) return;
    const caret = ta.current?.selectionStart ?? text.length;
    if (home) {
      // Startseite: das @ verschwindet aus dem Text, der Agent wird Empfänger (mehrere = Gruppenchat).
      const next = (text.slice(0, pop.start) + text.slice(caret)).replace(/\s{2,}/g, ' ');
      setText(next.trimStart());
      const list = tags.includes(a.id) ? tags : [...tags, a.id];
      setTags(list); onTarget?.(list[0]);
    } else {
      // Im Chat: @Name holt den Kollegen dazu, wie bisher.
      const ins = `@${a.name} `;
      const next = text.slice(0, pop.start) + ins + text.slice(caret);
      setText(next);
      requestAnimationFrame(() => { const e = ta.current; if (e) { e.focus(); const p = pop.start + ins.length; e.setSelectionRange(p, p); } });
    }
    setPop(null);
    ta.current?.focus();
  };
  const atItems: Act[] = !pop || pop.kind !== 'at' ? [] : [
    ...s.agents.filter((a) => (home || a.id !== agent.id) && (!pop.q || a.name.toLowerCase().includes(pop.q.toLowerCase()) || a.role.toLowerCase().includes(pop.q.toLowerCase()))).map((a): Act => {
      const look = lookOf(s, a);
      return { id: a.id, agent: a, label: a.name, sub: a.isChief ? t('Koordination · verteilt Aufträge') : a.role, badge: STL[look], tone: look === 'waiting' ? 'acc' : look === 'error' ? 'bad' : undefined, run: () => pickAgent(a) };
    }),
    ...(home ? (s.groups ?? []).filter((g) => !pop.q || g.title.toLowerCase().includes(pop.q.toLowerCase())).map((g): Act => ({ id: 'g:' + g.id, icon: 'chat', label: g.title, sub: t('Gruppenchat öffnen'), run: () => go('g/' + g.id) })) : []),
    ...(!pop.q ? [{ id: 'hire', icon: 'plus', label: t('Agent einstellen'), sub: t('Vorlage oder eigene Stelle'), run: () => go('hire') }] : []),
  ];
  const atGroups = atItems.length ? [{ title: home ? t('Agenten · wer soll ran? Mehrere = Gruppenchat') : t('Kollegen dazuholen'), items: atItems }] : [];
  const slashGroups = pop?.kind === 'slash' ? filterGroups(actionGroups(s, { agent: home ? undefined : agent }), pop.q) : [];
  const groups = pop?.kind === 'at' ? atGroups : slashGroups;
  const items = flat(groups);
  const runAct = (x: Act) => {
    if (pop?.kind === 'slash') setText('');
    setPop(null);
    x.run();
  };

  /* ---------- Büroklammer: Datei und Dienste ---------- */
  const admin = s.me?.role !== 'member';
  const conns = [...s.connectors].sort((a, b) => Number((a.status ?? 'ready') !== 'ready') - Number((b.status ?? 'ready') !== 'ready'));
  const toggleConn = (id: string) => act(call('PATCH', `/agents/${agent.id}`, { connectors: agent.connectors.includes(id) ? agent.connectors.filter((x) => x !== id) : [...agent.connectors, id] }));

  /* ---------- Darstellung ---------- */
  // iPhone: kurzer Platzhalter, der Rest steht in den Fenstern zu @ und /.
  const slim = useNarrow();
  const tagged = tags.map((id) => s.agents.find((a) => a.id === id)).filter((a): a is AgentT => !!a);
  const placeholder = ask ? (ask.kind === 'question' ? (ask.options?.length ? t('Oder eigene Antwort schreiben …') : t('Antwort an {name} …', { name: agent.name })) : t('Oder sag {name}, was anders sein soll …', { name: agent.name }))
    : working ? t('{name} arbeitet. Du kannst trotzdem schreiben und nachsteuern …', { name: agent.name })
      : slim ? (home ? t('Schreib deinem Team …') : t('Antwort an {name} …', { name: agent.name }))
        : home ? t('Schreib deinem Team … @ für Agenten, / für Aktionen') : t('Antwort an {name} … @ holt Kollegen dazu, / für Aktionen', { name: agent.name });
  const steps = run?.steps ?? [];
  const nav = asks.length > 1 ? (
    <span className="g2-asknav"><span className="faint">· {t('{i} von {n} offen', { i: Math.min(askI, asks.length - 1) + 1, n: asks.length })}</span>
      <button className="g2-ib sm" title={t('Vorige')} aria-label={t('Vorige Anfrage')} onClick={() => setAskI((askI - 1 + asks.length) % asks.length)}><Icon n="chev" size={14} /></button>
      <button className="g2-ib sm flip" title={t('Nächste')} aria-label={t('Nächste Anfrage')} onClick={() => setAskI((askI + 1) % asks.length)}><Icon n="chev" size={14} /></button>
    </span>) : null;
  const look = lookOf(s, agent);
  const others = s.agents.filter((a) => a.id !== agent.id && statusOf(s, a.id) === 'running');
  const nextRoutine = s.routines.filter((r) => r.enabled && r.nextAt && r.nextAt > Date.now()).sort((x, y) => x.nextAt! - y.nextAt!)[0];
  const chip = (id: Exclude<Menu, null>, body: ReactNode, title: string, disabled?: boolean) => (
    <button className={'g2-chip' + (menu === id ? ' on' : '')} title={title} disabled={disabled} aria-haspopup="menu" aria-expanded={menu === id} onClick={() => { setPop(null); setMenu(menu === id ? null : id); }}>{body}<Icon n="chev" size={12} /></button>
  );
  // Menü an den freien Platz im Fenster anpassen: zur Seite mit mehr Platz öffnen und Höhe begrenzen.
  const fitMenu = (el: HTMLDivElement | null) => {
    const box = el?.parentElement;
    if (!el || !box) return;
    const r = box.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 16, above = r.top - 16;
    const down = home ? below >= 260 || below >= above : above < 260 && below > above;
    el.style.top = down ? 'calc(100% + 8px)' : 'auto';
    el.style.bottom = down ? 'auto' : 'calc(100% + 8px)';
    // Lange Listen (Modelle mehrerer Anbieter) dürfen den freien Platz nutzen; das Gewählte ist beim Öffnen zu sehen.
    const cap = el.classList.contains('tall') ? 640 : 420;
    el.style.maxHeight = Math.max(160, Math.min(cap, (down ? below : above) - 8)) + 'px';
    const sel = el.querySelector<HTMLElement>('.g2-mi.sel');
    if (sel && sel.offsetTop + sel.offsetHeight > el.clientHeight) el.scrollTop = sel.offsetTop - el.clientHeight / 2;
  };
  const menuBox = (id: Exclude<Menu, null>, head: string, body: ReactNode, right = false) => menu === id && (
    <div ref={fitMenu} className={'g2-menu' + (home ? ' below' : '') + (right ? ' right' : '') + (id === 'model' ? ' tall compact' : '')} role="menu"><div className="g2-ph"><span>{head}</span></div>{body}</div>
  );
  const mi = (key: string, label: ReactNode, sub: string | undefined, sel: boolean, onClick: () => void, lead?: ReactNode) => (
    <button key={key} className={'g2-mi' + (sel ? ' sel' : '')} role="menuitemradio" aria-checked={sel} onClick={() => { setMenu(null); onClick(); }}>{lead}<span className="grow">{label}{sub && <small>{sub}</small>}</span>{sel && <Icon n="check" size={14} />}</button>
  );
  const curMode = agent.mode ?? '';

  return (
    <div className={'g2-dock' + (home ? ' start' : '')}>
      <div className="g2-cwrap" ref={wrap}>
        {working && live && (
          <div className="g2-livepanel">
            <div className="g2-lp-head">
              <Bot color={agent.color} seed={agent.id} size={28} status="running" />
              <div className="grow"><b>{agent.name} · {run!.title}</b><small>{t('läuft seit {time}', { time: clockS(now - run!.startedAt) })} · {t('Freiraum „{mode}“', { mode: modeLabel(modeOf(s, agent)) })} · {modelName(s, agent.model)}</small></div>
              {agent.tools.includes('computer') && <button className="g2-btn" onClick={() => go(`a/${agent.id}/screen`)}><Icon n="laptop" size={14} />{t('Bildschirm')}</button>}
              <button className="g2-btn" onClick={() => void stop()}><Icon n="stop" size={14} />{t('Anhalten')}</button>
            </div>
            <ul className="g2-lp-steps">
              {steps.slice(-6).map((x, i, arr) => {
                const cur = i === arr.length - 1;
                return <li key={x.ts + x.label} className={cur ? 'now' : 'done'}><span className="st">{cur ? <i className="g2-spin" /> : <Icon n={x.ok === false ? 'x' : 'check'} size={13} />}</span><span className="grow">{x.label}</span><time>{clockS(x.ts - run!.startedAt)}</time></li>;
              })}
              {!steps.length && <li className="now"><span className="st"><i className="g2-spin" /></span><span className="grow">{t('Fängt an …')}</span></li>}
            </ul>
            <div className="g2-lp-foot">
              {(others.length > 0 || nextRoutine) && <span>{t('Im Hintergrund außerdem:')}</span>}
              {others.slice(0, 3).map((a) => <button key={a.id} className="bg" onClick={() => go(agentPath(s, a.id))}><Bot color={a.color} seed={a.id} size={16} status="running" />{t('{name} arbeitet', { name: a.name })}</button>)}
              {nextRoutine && <button className="bg" onClick={() => vw('automationen')}><Icon n="clock" size={13} />{t('„{name}“', { name: nextRoutine.name })} {new Date(nextRoutine.nextAt!).toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</button>}
              <span className="grow" />
              <button className="g2-btn ghost" onClick={() => vw('laeufe/' + run!.id)}>{t('Lauf ansehen')} <Icon n="arrow" size={13} /></button>
            </div>
          </div>
        )}

        <div ref={box} className={'g2-composer' + (working ? ' is-busy' : '') + (ask ? ' is-ask' : '') + (drag ? ' is-drag' : '')}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
          onDrop={(e) => { setDrag(false); if (e.dataTransfer.files.length) { e.preventDefault(); att.upload(e.dataTransfer.files); } }}>
          <Trace host={box} on={working} />
          {drag && <div className="g2-drop" aria-hidden="true"><Icon n="file" size={18} /><b>{t('Loslassen zum Anhängen')}</b><span>{t('bis zu {n} Dateien, je 10 MB', { n: MAX_FILES })}</span></div>}
          {working && (
            <button className={'g2-live' + (live ? ' open' : '')} onClick={() => setLive(!live)} aria-expanded={live}>
              <i className="g2-spin" /><Bot color={agent.color} seed={agent.id} size={16} status="running" /><b>{agent.name}</b>
              <span className="g2-live-t">{steps.at(-1)?.label ?? t('fängt an …')}</span>
              <span className="faint">· {tn(steps.length, '{n} Schritt', '{n} Schritte')} · {clockS(now - run!.startedAt)}</span>
              <span className="grow" /><span className="faint">{t('Details')}</span><Icon n="chev" size={13} />
            </button>
          )}
          {ask && <div className="g2-askbox"><ApprovalCard key={ask.id} s={s} a={ask} inline active nav={nav} onEdit={() => ta.current?.focus()} /></div>}
          {reply && !ask && clearReply && <ReplyBar r={reply} onClose={clearReply} />}
          {(tagged.length > 0 || att.items.length > 0) && (
            <div className="g2-tags">
              {tagged.map((a) => <span key={a.id} className="g2-tag"><Bot color={a.color} seed={a.id} size={18} />@{a.name}<button aria-label={t('{name} entfernen', { name: a.name })} onClick={() => { const l = tags.filter((x) => x !== a.id); setTags(l); onTarget?.(l[0] ?? null); }}><Icon n="x" size={12} /></button></span>)}
              {tagged.length > 1 && <span className="g2-tagnote">{t('Mehrere Agenten · startet einen Gruppenchat mit Rollen')}</span>}
              {att.items.map((f) => <UpChip key={f.key} f={f} onRemove={() => att.drop(f)} />)}
            </div>
          )}
          {vr.show ? <RecordBar vr={vr} canSend={!busy} who={agent.name} onCancel={vr.cancel} onText={() => void voiceDone(false)} onSend={() => void voiceDone(true)} /> : <>
            <textarea ref={ta} rows={1} value={text} placeholder={placeholder} aria-label={home ? t('Nachricht an dein Team') : t('Nachricht an {name}', { name: agent.name })}
              onChange={(e) => { setText(e.target.value); scan(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
              onPaste={(e) => { const d = e.clipboardData; if (!d.files.length || (d.types.includes('text/html') && d.getData('text/plain').trim())) return; e.preventDefault(); att.upload(d.files); }}
              onKeyDown={(e) => {
                if (pop && pop.kind !== 'clip' && items.length) {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setIdx((idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length); return; }
                  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); runAct(items[Math.min(idx, items.length - 1)]); return; }
                }
                if (e.key === 'Escape' && (pop || menu)) { e.preventDefault(); e.stopPropagation(); closeAll(); return; }
                if (e.key === 'Escape' && reply && clearReply) { e.preventDefault(); e.stopPropagation(); clearReply(); return; }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
              }} />
            <div className="g2-bar">
              <input ref={picker} type="file" multiple hidden onChange={(e) => { if (e.target.files) att.upload(e.target.files); e.target.value = ''; }} />
              <button className={'g2-ib' + (pop?.kind === 'clip' ? ' on' : '')} title={t('Dateien und Dienste')} aria-label={t('Dateien und Dienste')} onClick={() => { setMenu(null); setPop(pop?.kind === 'clip' ? null : { kind: 'clip', q: '', start: 0 }); }}><Icon n="clip" size={17} /></button>
              <span className="g2-chipwrap">
                {chip('to', tagged.length > 1 ? <><span className="g2-stack">{tagged.map((a) => <Bot key={a.id} color={a.color} seed={a.id} size={16} />)}</span><span className="g2-chip-t">{t('Neuer Gruppenchat')}</span></> : <><Bot color={agent.color} seed={agent.id} size={16} /><span className="g2-chip-t">{home && !slim ? t('An {name}', { name: agent.name }) : agent.name}</span></>, home ? t('Wer bekommt die Nachricht (@)') : t('Zu einem anderen Agenten wechseln'))}
                {menuBox('to', home ? t('Geht an') : t('Chat wechseln'), s.agents.map((a) => mi(a.id, a.name, a.isChief ? t('Koordination') : a.role, a.id === agent.id, () => { if (home) { setTags([a.id]); onTarget?.(a.id); } else go(agentPath(s, a.id)); }, <Bot color={a.color} seed={a.id} size={20} />)))}
              </span>
              <span className="g2-chipwrap g2-modewrap">
                {chip('mode', <><Icon n="shield" size={14} /><span className="g2-chip-t">{modeLabel(modeOf(s, agent))}</span></>, admin ? t('Freiraum von {name}', { name: agent.name }) : t('Freiraum · das ändert ein Admin'), !admin)}
                {menuBox('mode', t('Freiraum von {name}', { name: agent.name }), <>{agentModeOpts(s).map((o) => mi(o.value || 'team', o.label, o.hint, o.value === curMode, () => void setAgentMode(agent, o.value)))}<div className="g2-msep" /><button className="g2-mi" onClick={() => { setMenu(null); vw('freiraum'); }}>{t('Standard für das Team und Regeln für den Prüfer …')}</button></>)}
              </span>
              <span className="grow" />
              <span className="g2-chipwrap g2-modelchip">
                {chip('model', <>{modelName(s, agent.model)}</>, t('Modell von {name}', { name: agent.name }))}
                {menuBox('model', t('Modell von {name}', { name: agent.name }), (() => {
                  const opts = modelOpts(s, true), cur = modelShown(s, agent.model);
                  const provs = [...new Map(opts.map((o) => [o.group ?? '', { name: o.group ?? '', logo: o.groupLogo, n: opts.filter((x) => x.group === o.group).length, on: opts.some((x) => x.group === o.group && x.value === cur) }])).values()];
                  const pick = provs.length > 1 ? mProv : provs[0]?.name ?? null;
                  const keys = <><div className="g2-msep" /><button className="g2-mi" onClick={() => { setMenu(null); vw('modelle'); }}>{t('Anbieter und Schlüssel …')}</button></>;
                  if (pick === null) return <>
                    {provs.map((p) => (
                      <button key={p.name} className={'g2-mi' + (p.on ? ' sel' : '')} role="menuitem" aria-haspopup="menu" onClick={() => setMProv(p.name)}>
                        {p.logo && <ProviderLogo id={p.logo} size={16} />}
                        <span className="grow">{p.name}<small>{tn(p.n, '{n} Modell', '{n} Modelle')}</small></span>
                        {p.on && <Icon n="check" size={14} />}<Icon n="chev" size={14} />
                      </button>))}
                    {keys}</>;
                  const prov = provs.find((p) => p.name === pick);
                  return <>
                    {provs.length > 1
                      ? <button className="g2-mback" onClick={() => setMProv(null)} aria-label={t('Zurück zu den Anbietern')}><Icon n="chevl" size={14} />{prov?.logo && <ProviderLogo id={prov.logo} size={14} />}<span>{pick}</span></button>
                      : prov?.logo ? <div className="g2-mgrp"><ProviderLogo id={prov.logo} size={14} /><span>{pick}</span></div> : null}
                    {opts.filter((o) => (o.group ?? '') === pick).map((o) => mi(o.value, o.label, o.hint, o.value === cur, () => void act(call('PATCH', `/agents/${agent.id}`, { model: o.value }))))}
                    {keys}</>;
                })(), true)}
              </span>
              {canRecord && <MicButton vr={vr} className="g2-ib" />}
              {busyHere && !text.trim() && !ask
                ? <button className="g2-send stop" title={t('Anhalten')} aria-label={t('Anhalten')} onClick={() => void stop()}><Icon n="stop" size={15} /></button>
                : <button className={'g2-send' + (text.trim() || (ask && ask.kind !== 'question') ? ' on' : '')} title={ask && !text.trim() ? t('Freigeben (Enter)') : t('Abschicken (Enter)')} aria-label={t('Abschicken')} disabled={att.loading > 0 || vr.busy} onClick={() => void send()}><Icon n={ask && !text.trim() ? 'check' : 'send'} size={16} /></button>}
            </div>
          </>}
        </div>

        {pop && (pop.kind === 'clip' ? (
          <div className={'g2-pop' + (home ? ' below' : '')}>
            <button className="g2-opt" onClick={() => { setPop(null); picker.current?.click(); }}><span className="g2-oic"><Icon n="file" size={15} /></span><span className="tx"><b>{t('Datei hochladen')}</b><small>{t('Oder ins Feld ziehen · PDF, Bilder, Tabellen · bis 10 MB')}</small></span></button>
            <div className="g2-ph"><span>{t('Dienste, die {name} nutzen darf', { name: agent.name })}</span><span>{t('{n} von {total}', { n: agent.connectors.length, total: conns.length })}</span></div>
            {conns.map((c) => {
              const login = (c.status ?? 'ready') !== 'ready';
              const on = agent.connectors.includes(c.id);
              return (
                <button key={c.id} className="g2-opt" disabled={!login && !admin} title={!admin ? t('Das ändert ein Admin.') : undefined} onClick={() => (login ? vw('verbindungen') : void toggleConn(c.id))}>
                  <span className="g2-oic"><Icon n="plug" size={15} /></span>
                  <span className="tx"><b>{c.name}</b><small>{login ? t('Braucht eine Anmeldung') : c.account || t('verbunden')}</small></span>
                  {login ? <span className="g2-rt acc">{t('Anmelden')}</span> : <span className={'g2-check' + (on ? ' on' : '')}>{on && <Icon n="check" size={12} />}</span>}
                </button>
              );
            })}
            {!conns.length && <div className="g2-ph"><span>{t('Noch keine Dienste verbunden.')}</span></div>}
            <div className="g2-pfoot"><button onClick={() => { setPop(null); vw('verbindungen'); }}><Icon n="plus" size={13} />{t('Dienst verbinden · rund 170 verfügbar')}</button><button onClick={() => { setPop(null); vw('tresor'); }}><Icon n="lock" size={13} />{t('Login aus dem Tresor freigeben')}</button></div>
          </div>
        ) : groups.length > 0 && (
          <div className={'g2-pop' + (home ? ' below' : '')}>
            <ActionList groups={groups} idx={Math.min(idx, items.length - 1)} setIdx={setIdx} pick={runAct}
              foot={<div className="g2-pfoot"><span>{t('↑↓ wählen')}</span><span>{t('Enter übernehmen')}</span><span>{t('Esc schließen')}</span>{pop.kind === 'slash' && <span>{t('⌘K öffnet diese Liste überall')}</span>}</div>} />
          </div>
        ))}
      </div>
      {home && <div className="g2-hint"><b>@</b> {t('Agenten')} · <b>/</b> {t('Aktionen')} · {t('Büroklammer für Dateien und Dienste')} · <b>⌘K</b> {t('öffnet alles')}</div>}
      {!home && look === 'error' && !working && !ask && <div className="g2-hint bad">{t('Der letzte Lauf von {name} ist mit einem Fehler beendet. Details in {runs}.', { name: agent.name }).split('{runs}').map((p, i) => (i ? <span key={i}><button onClick={() => vw('laeufe')}>{t('Läufe')}</button>{p}</span> : p))}</div>}
    </div>
  );
}
