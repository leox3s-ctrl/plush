import { useEffect, useRef, useState, type CSSProperties, type FocusEvent as RFE, type FormEvent, type PointerEvent as RPE, type RefObject } from 'react';
import { call, currentStep, openAsks, statusOf, threadsOf, when, type AgentT, type State } from './api';
import { Bot, Icon } from './ui';
import { Chat } from './chat';
import { act, calm, go, toast, typing } from './bus';
import './werkstatt.css';

/* Werkstatt (#/werkstatt): die zweite Ansicht neben den Chats. Draufsicht auf eine Werkbank:
   jedes Team ist eine Schale, die Koordination sitzt in der Mitte und ist mit jeder Schale verbunden.
   Klick auf einen Agenten öffnet seinen Chat als Panel rechts. */

type Team = { name: string; lead?: AgentT; members: AgentT[]; x: number; y: number; w: number; h: number };
type Box = { x: number; y: number; w: number; h: number };
/* UNIT: feste Breite eines Agenten in der Schale (werkstatt.css) plus Abstand. Ab COLS Plätzen bricht die Schale um. */
const UNIT = 120, PAD = 34, COLS = 6, ROW = 154, HEAD = 56, PANEL = 460;
const HUB: Box = { x: 0, y: 0, w: 210, h: 210 };

/** Teams um die Mitte verteilen: gleichmäßig auf einer Ellipse, die so weit wächst, dass sich keine Schalen überdecken. */
function layout(s: State, gone: (id: string) => boolean): Team[] {
  const crew = s.agents.filter((a) => !a.isChief && !gone(a.id));
  // Auch Teams, die nur noch an einem Agenten hängen: sonst wäre der in der Werkstatt unsichtbar.
  const names = [...new Set([...s.settings.boxes, ...crew.map((a) => a.box)])];
  const n = names.length;
  const teams = names.map((name) => {
    const members = crew.filter((a) => a.box === name);
    const lead = members.find((a) => a.id === s.settings.leads?.[name]) ?? members[0];
    const slots = members.length + 1;
    return { name, lead, members: lead ? [lead, ...members.filter((a) => a !== lead)] : [], w: Math.max(240, Math.min(slots, COLS) * UNIT + PAD), h: HEAD + Math.ceil(slots / COLS) * ROW };
  });
  const widest = Math.max(0, ...teams.map((t) => t.w));
  let rx = Math.max(380, widest / 2 + 260, n * 95), ry = Math.max(250, n * 60);
  const place = () => teams.map((t, i) => {
    const ang = ((-90 - 180 / Math.max(n, 1) + (360 / Math.max(n, 1)) * i) * Math.PI) / 180;
    return { ...t, x: Math.round(Math.cos(ang) * rx), y: Math.round(Math.sin(ang) * ry) };
  });
  const hit = (a: Box, b: Box) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 24 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 24;
  let out = place();
  for (let i = 0; i < 40 && out.some((a, j) => hit(a, HUB) || out.some((b, m) => m > j && hit(a, b))); i++) { rx *= 1.08; ry *= 1.08; out = place(); }
  return out;
}

/** gone: Agenten, die gerade gelöscht werden (Rückgängig läuft noch). */
export function Werkstatt({ s, wrap, gone }: { s: State; wrap: RefObject<HTMLDivElement>; gone: (id: string) => boolean }) {
  const chief = s.agents.find((a) => a.isChief);
  const teams = layout(s, gone);
  const [cam, setCam] = useState({ x: 0, y: 0, k: 0.9 });
  const [open, setOpen] = useState<string | null>(null);
  const [grab, setGrab] = useState(false);
  const [glow, setGlow] = useState<string | null>(null);
  const [founding, setFounding] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; on: boolean } | null>(null);
  const moved = useRef(false);
  const glowT = useRef<ReturnType<typeof setTimeout>>();
  const openRef = useRef(open);
  openRef.current = open;
  const admin = s.me?.role !== 'member';

  /** Zoomen um einen Punkt (dx, dy relativ zur Mitte der freien Fläche), damit der unter dem Zeiger bleibt. */
  const zoom = (r: number, dx = 0, dy = 0) => setCam((c) => { const k = clamp(c.k * r), q = k / c.k; return { k, x: dx - (dx - c.x) * q, y: dy - (dy - c.y) * q }; });

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.ws-panel, .ws-float')) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const b = el.getBoundingClientRect(), pw = openRef.current ? sideOf(el.clientWidth) : 0;
        zoom(1 - Math.max(-0.5, Math.min(0.5, e.deltaY * 0.01)), e.clientX - b.left - (el.clientWidth - pw) / 2, e.clientY - b.top - el.clientHeight / 2);
      } else setCam((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    // Escape schließt das Panel, aber nicht beim Tippen und nicht, wenn ein Dialog darüber liegt (z. B. Agent einstellen).
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !typing(e) && !document.querySelector('[aria-modal="true"]')) setOpen(null); };
    addEventListener('keydown', key);
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel); removeEventListener('keydown', key); clearTimeout(glowT.current); };
  }, []);
  useEffect(() => { if (open && (!s.agents.some((a) => a.id === open) || gone(open))) setOpen(null); }, [s.agents, open, gone]);

  const side = open ? sideOf(size.w) : 0;
  const k = open ? cam.k * 0.8 : cam.k;
  const ox = (size.w - side) / 2 + cam.x, oy = size.h / 2 + cam.y;

  /** Alles zeigen: Kamera so setzen, dass Koordination und alle Teams in die freie Fläche passen. */
  const fit = () => {
    const aw = size.w - side - 60, ah = size.h - 150;
    if (aw <= 0 || ah <= 0) return;
    const all = [HUB, ...teams];
    const x0 = Math.min(...all.map((t) => t.x - t.w / 2)), x1 = Math.max(...all.map((t) => t.x + t.w / 2));
    const y0 = Math.min(...all.map((t) => t.y - t.h / 2)), y1 = Math.max(...all.map((t) => t.y + t.h / 2));
    const f = open ? 0.8 : 1, kk = clamp(Math.min(1, aw / (x1 - x0), ah / (y1 - y0)) / f);
    setCam({ k: kk, x: (-(x0 + x1) / 2) * kk * f, y: (-(y0 + y1) / 2) * kk * f });
  };
  // Beim ersten Öffnen und wenn ein Team dazukommt oder wegfällt: alles ins Bild holen.
  useEffect(() => { if (size.w && size.h) fit(); }, [size.w > 0 && size.h > 0, teams.length]);

  /* Ziehen erst ab ein paar Pixeln: Ein normaler Klick auf einen Agenten bleibt ein Klick, ein Ziehen über ihm verschiebt die Werkbank. */
  const down = (e: RPE) => {
    moved.current = false;
    if (e.button !== 0 || (e.target as HTMLElement).closest('input, textarea, form')) return;
    drag.current = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, on: false };
  };
  const move = (e: RPE) => {
    const d = drag.current; if (!d) return;
    if (!d.on) {
      if (!e.buttons) { drag.current = null; return; } // losgelassen, ohne dass wir es mitbekommen haben
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      d.on = true; moved.current = true; setGrab(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setCam((c) => ({ ...c, x: d.cx + e.clientX - d.x, y: d.cy + e.clientY - d.y }));
  };
  const up = () => { drag.current = null; setGrab(false); };
  // Den Klick nach einem Ziehen schluckt onClickCapture. Tastatur-Klicks (detail 0) nie: Kam nach dem Ziehen kein Klick, stünde moved sonst noch.
  /** Tab auf einen Agenten außerhalb des Bildes: Werkbank dorthin schieben statt den Ausschnitt zu verscrollen. */
  const reveal = (e: RFE<HTMLDivElement>) => {
    const v = e.currentTarget, el = e.target as HTMLElement;
    v.scrollLeft = v.scrollTop = 0;
    if (!el.matches(':focus-visible')) return;
    const r = el.getBoundingClientRect(), b = v.getBoundingClientRect();
    const L = b.left + 30, R = b.right - side - 30, T = b.top + 70, B = b.bottom - 70;
    const dx = r.left < L ? L - r.left : r.right > R ? R - r.right : 0, dy = r.top < T ? T - r.top : r.bottom > B ? B - r.bottom : 0;
    if (dx || dy) setCam((c) => ({ ...c, x: c.x + dx, y: c.y + dy }));
  };

  const flash = (name: string) => { setGlow(name); clearTimeout(glowT.current); glowT.current = setTimeout(() => setGlow(null), 1600); };
  const asks = openAsks(s).filter((x) => !x.groupId && !gone(x.a.agentId));
  const busy = s.agents.filter((a) => !gone(a.id) && statusOf(s, a.id) === 'running').length;
  /* Wer am längsten wartet: dessen Chat geht auf (dort liegt die Karte), die Werkbank rückt sein Team in die Mitte. */
  const toWaiting = () => {
    const id = asks[0]?.a.agentId; if (!id) return;
    const t = teams.find((x) => x.members.some((a) => a.id === id));
    setOpen(id);
    if (t) { setCam((c) => ({ ...c, x: -t.x * c.k * 0.8, y: -t.y * c.k * 0.8 })); flash(t.name); }
  };

  /* Auftrag oben rechts: an die Koordination, mit @Name direkt an jemanden. Danach geht dessen Chat auf. */
  const [text, setText] = useState('');
  const head = text.trimStart();
  const named = head.startsWith('@')
    ? s.agents.filter((a) => !gone(a.id)).sort((a, b) => b.name.length - a.name.length)
      .find((a) => head.slice(1, a.name.length + 1).toLowerCase() === a.name.toLowerCase() && !/[\p{L}\p{N}_-]/u.test(head.charAt(a.name.length + 1)))
    : undefined;
  const target = named ?? chief;
  const send = (e: FormEvent) => {
    e.preventDefault(); if (!text.trim() || sending) return;
    // Vertippt (@Miaxyz) oder gerade gelöscht: nicht stillschweigend samt @ an die Koordination schicken.
    const who = head.slice(1).split(/\s/)[0];
    if (head.startsWith('@') && !named) return toast(who ? `Keinen Agenten namens „${who}“ gefunden.` : 'Schreib nach dem @ den Namen des Agenten.');
    if (!target) return toast('Schreib @Name davor, damit klar ist, wer den Auftrag bekommt.');
    const body = named ? head.slice(named.name.length + 1).trim() : text.trim();
    if (!body) return toast(`Schreib nach @${target.name}, was zu tun ist.`);
    setSending(true);
    act(call('POST', `/agents/${target.id}/message`, { text: body })).then((r) => { setSending(false); if (r) { setText(''); setOpen(target.id); } });
  };
  const found = (e: FormEvent) => {
    e.preventDefault(); const v = founding?.trim(); if (!v || saving) return;
    const dup = teams.find((t) => t.name.toLowerCase() === v.toLowerCase());
    if (dup) { flash(dup.name); return toast(`Das Team „${dup.name}“ gibt es schon.`); }
    const boxes = [...new Set([...s.settings.boxes, ...s.agents.filter((a) => !a.isChief).map((a) => a.box)]), v];
    setSaving(true);
    act(call('PATCH', '/settings', { boxes })).then((r) => { setSaving(false); if (r) { setFounding(null); flash(v); toast(`Team „${v}“ gegründet. Hol jetzt Agenten hinein.`); } });
  };

  const sel = open && !gone(open) ? s.agents.find((a) => a.id === open) : undefined;
  const gs = 24 * k;
  // Freie Breite neben dem Panel: Bei wenig Platz rutscht das Auftragsfeld unter den Umschalter, die Pillen über die Leiste unten.
  const avail = size.w - side, low = avail < 560;
  const cmdW = Math.max(160, low ? Math.min(420, avail - 76) : Math.min(360, avail - 290));

  return (
    <div className="ws" ref={wrap}>
      <div className={'ws-vp' + (grab ? ' grabbing' : '')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
        onClickCapture={(e) => { if (moved.current) { moved.current = false; if (e.detail) { e.stopPropagation(); e.preventDefault(); } } }}
        onFocus={reveal} onScroll={(e) => { const v = e.currentTarget; if (v.scrollLeft || v.scrollTop) v.scrollLeft = v.scrollTop = 0; }}
        style={{ backgroundSize: `${gs}px ${gs}px`, backgroundPosition: `${ox}px ${oy}px` } as CSSProperties}>
        <div className="ws-stage" style={{ transform: `translate(${ox}px, ${oy}px) scale(${k})` }}>
          <svg className="ws-links" width="4000" height="3000" viewBox="-2000 -1500 4000 3000" aria-hidden="true">
            {teams.map((t, i) => {
              const live = t.members.some((a) => statusOf(s, a.id) === 'running');
              const d = `M0 0 C ${t.x * 0.35} ${t.y * 0.05}, ${t.x * 0.7} ${t.y * 0.9}, ${t.x} ${t.y}`;
              return (
                <g key={t.name} className={live ? 'live' : ''}>
                  <path id={'ws-l-' + i} d={d} />
                  {live && !calm() && <circle r="4"><animateMotion dur="2.4s" repeatCount="indefinite"><mpath href={'#ws-l-' + i} /></animateMotion></circle>}
                </g>
              );
            })}
          </svg>

          {chief ? (
            <div className="ws-hub">
              <Unit s={s} a={chief} hub on={open === chief.id} pick={() => setOpen(open === chief.id ? null : chief.id)} />
            </div>
          ) : (
            <div className="ws-hub ws-nohub">{teams.length ? 'Keine Koordination' : 'Noch keine Agenten. Stell unten deinen ersten ein.'}</div>
          )}

          {teams.map((t) => (
            <section key={t.name} className={'ws-tray' + (glow === t.name ? ' glow' : '')} style={{ left: t.x, top: t.y, width: t.w }} aria-label={`Team ${t.name}`}>
              <header><b title={t.name}>{t.name}</b><small>{t.members.length ? `${t.members.length} ${t.members.length === 1 ? 'Agent' : 'Agenten'}` : 'noch leer'}</small></header>
              <div className="ws-units">
                {t.members.map((a) => <Unit key={a.id} s={s} a={a} lead={a === t.lead && t.members.length > 1} on={open === a.id} pick={() => setOpen(open === a.id ? null : a.id)} />)}
                <button className="ws-unit add" title={`Agent für ${t.name} einstellen`} aria-label={`Agent für ${t.name} einstellen`} onClick={() => go('hire/' + encodeURIComponent(t.name))}><span><Icon n="plus" size={16} /></span>{!t.members.length && <small>Agent einstellen</small>}</button>
              </div>
            </section>
          ))}
        </div>
      </div>

      {/* Schwebende Bedienung */}
      <div className="ws-float ws-tl">
        <div className="seg ws-view" role="tablist" aria-label="Ansicht">
          <button role="tab" aria-selected="false" onClick={() => go(chief ? 'a/' + chief.id : 'start')}><Icon n="chat" size={14} />Chats</button>
          <button role="tab" aria-selected="true" className="on"><Icon n="grid" size={14} />Werkstatt</button>
        </div>
      </div>
      <div className="ws-float ws-tr" style={{ right: side + 16, top: low ? 58 : 14 }}>
        <form className="ws-cmd" onSubmit={send} style={{ width: cmdW }}>
          {target && <Bot color={target.color} seed={target.id} size={22} status={statusOf(s, target.id)} />}
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && text && setText('')} maxLength={8000}
            placeholder={chief ? `Auftrag an ${chief.name} · @Name direkt` : 'Auftrag mit @Name an einen Agenten'} aria-label={`Auftrag an ${target?.name ?? 'einen Agenten'}`} />
          {text.trim() ? <button className="btn small relief" disabled={sending}>{named && named !== chief ? `An ${named.name}` : 'Los'}</button> : null}
        </form>
        <div className="ws-zoom">
          <button onClick={() => zoom(1.15)} aria-label="Näher" title="Näher"><Icon n="plus" size={15} /></button>
          <button onClick={() => zoom(1 / 1.15)} aria-label="Weiter weg" title="Weiter weg"><svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M5 12h14" /></svg></button>
          <button onClick={fit} aria-label="Alles zeigen" title="Alles zeigen"><Icon n="target" size={15} /></button>
        </div>
      </div>
      <div className="ws-float ws-bl" style={{ bottom: avail < 960 ? 64 : 14 }}>
        {asks.length > 0 && <button className="ws-pill warn" onClick={toWaiting} title="Zum Chat, der am längsten wartet"><i />{asks.length} {asks.length === 1 ? 'wartet' : 'warten'} auf dich</button>}
        <span className={'ws-pill' + (busy ? '' : ' calm')} role="status"><i className={busy ? 'live' : 'ok'} />{busy ? `${busy} ${busy === 1 ? 'arbeitet' : 'arbeiten'}` : 'Alle bereit'}</span>
      </div>
      <div className="ws-float ws-bc" style={{ marginLeft: -side / 2 }}>
        {founding === null ? (
          <>
            <button onClick={() => go('hire')}><Icon n="plus" size={14} />Agent einstellen</button>
            {admin && <><i /><button onClick={() => setFounding('')}><Icon n="user" size={14} />Team gründen</button></>}
          </>
        ) : (
          <form onSubmit={found} className="ws-found">
            <input autoFocus value={founding} onChange={(e) => setFounding(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setFounding(null)} placeholder="Name, z. B. Recruiting" maxLength={40} aria-label="Name des Teams" />
            <button className="btn small" disabled={!founding.trim() || saving}>Gründen</button>
            <button type="button" className="mini" onClick={() => setFounding(null)} aria-label="Abbrechen"><Icon n="x" size={14} /></button>
          </form>
        )}
      </div>

      {sel && <Panel s={s} a={sel} admin={admin} lead={teams.find((t) => t.name === sel.box)?.lead} close={() => setOpen(null)} key={sel.id} />}
    </div>
  );
}

const clamp = (k: number) => Math.min(1.6, Math.max(0.3, k));
/** Breite, die das Panel belegt: auf schmalen Fenstern liegt es über allem (werkstatt.css, max-width: 760px). */
const sideOf = (w: number) => (innerWidth <= 760 ? w : PANEL);

/** Ein Agent auf der Werkbank: Chip mit dem, was gerade ist, darunter der Bot und sein Name. */
function Unit({ s, a, hub, lead, on, pick }: { s: State; a: AgentT; hub?: boolean; lead?: boolean; on: boolean; pick: () => void }) {
  const st = statusOf(s, a.id);
  const ask = s.approvals.filter((x) => x.agentId === a.id && x.status === 'open');
  const next = s.routines.filter((r) => r.enabled && r.agentId === a.id && r.nextAt).sort((x, y) => x.nextAt! - y.nextAt!)[0];
  const chip = st === 'waiting'
    ? <span className="ws-chip waiting"><Icon n="bell" size={11} />{ask.length > 1 ? `${ask.length} offen` : ask[0]?.kind === 'question' ? 'Frage' : 'Freigabe'}</span>
    : st === 'running' ? <span className="ws-chip running" title={currentStep(s, a.id)}>{(currentStep(s, a.id) ?? 'arbeitet').slice(0, 28)}</span>
    : next ? <span className="ws-chip idle" title="Nächster geplanter Lauf"><Icon n="clock" size={11} />{when(next.nextAt!).replace('heute ', '')}</span>
    : <span className="ws-chip ghost" />;
  const say = st === 'waiting' ? 'wartet auf dich' : st === 'running' ? 'arbeitet' : '';
  return (
    <button className={`ws-unit s-${st}` + (hub ? ' hub' : '') + (on ? ' on' : '')} data-agent={a.id} onClick={pick} aria-pressed={on} title={a.name}
      aria-label={[a.name, hub ? 'Koordination' : lead ? 'Leitung' : '', say].filter(Boolean).join(', ')}>
      {hub && <span className="ws-plate" />}
      {chip}
      <Bot color={a.color} seed={a.id} size={hub ? 80 : lead ? 58 : 48} status={st} />
      <b>{a.name}</b>
      {hub ? <small>verteilt an die Teams</small> : lead ? <em className="ws-lead">Leitung</em> : <em className="ws-lead ghost" />}
    </button>
  );
}

/** Rechts: der echte Chat des Agenten, dazu Team, Leitung und der Weg in die volle Ansicht. */
function Panel({ s, a, admin, lead, close }: { s: State; a: AgentT; admin: boolean; lead?: AgentT; close: () => void }) {
  const st = statusOf(s, a.id);
  const ask = openAsks(s).find((x) => x.a.agentId === a.id && !x.groupId);
  const thread = ask?.threadId ?? threadsOf(s, a.id)[0].id;
  const isLead = !a.isChief && lead?.id === a.id;
  const [busy, setBusy] = useState(false);
  const makeLead = () => { if (busy) return; setBusy(true); act(call('PATCH', '/settings', { lead: { team: a.box, agentId: a.id } })).then((r) => { setBusy(false); if (r) toast(`${a.name} leitet jetzt Team „${a.box}“.`); }); };
  return (
    <aside className="ws-panel" aria-label={`Chat mit ${a.name}`}>
      <header>
        <Bot color={a.color} seed={a.id} size={34} status={st} />
        <div className="grow">
          <b>{a.name}</b>
          <small>{a.isChief ? 'Koordination · verteilt an die Teams' : `Team ${a.box}${isLead ? ' · Leitung' : ''}`}</small>
        </div>
        {admin && !a.isChief && !isLead && <button className="btn ghost small" onClick={makeLead} disabled={busy} title={`${a.name} zur Leitung von ${a.box} machen`}>Zur Leitung</button>}
        <button className="mini" onClick={() => go(`a/${a.id}${ask && thread !== threadsOf(s, a.id)[0].id ? '/' + thread : ''}`)} title="Im großen Chat öffnen" aria-label="Im großen Chat öffnen"><Icon n="arrow" size={15} /></button>
        <button className="mini" onClick={() => go(`a/${a.id}/setup`)} title="Einstellungen" aria-label="Einstellungen"><Icon n="gear" size={15} /></button>
        <button className="mini" onClick={close} title="Schließen" aria-label="Schließen"><Icon n="x" size={16} /></button>
      </header>
      <div className="ws-chat"><Chat s={s} agent={a} threadId={thread} key={thread} /></div>
    </aside>
  );
}
