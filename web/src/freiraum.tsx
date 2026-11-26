import { useEffect, useState } from 'react';
import { call, type State, type AgentT, type ModeT } from './api';
import { Bot, Icon } from './ui';
import { toast, act, agentName } from './bus';
import { Select, type Opt } from './select';
import { AdminOnly, canAdmin } from './members';
import './freiraum.css';

/**
 * Freiraum: how much an agent may do without you. Each mode allows everything of the one before it.
 * The table below mirrors TABLE in server/runtime.ts; the server enforces it, this only shows it.
 */
export const MODES: { id: ModeT; label: string; short: string; long: string }[] = [
  { id: 'ask', label: 'Fragen', short: 'Fragt vor jeder Änderung', long: 'Lesen und recherchieren laufen frei. Für Dateien, Befehle und alles andere holt sich der Agent dein Ja.' },
  { id: 'edits', label: 'Dateien frei', short: 'Arbeitet im eigenen Ordner frei', long: 'Dazu Dateien im eigenen Arbeitsordner anlegen und ändern. Befehle, Verbindungen und alles nach außen fragen dich.' },
  { id: 'auto', label: 'Auto', short: 'Ein Prüfer entscheidet nach deinen Regeln', long: 'Dazu entscheidet ein Prüfer nach deinen Regeln über Befehle, Verbindungen und Rückfragen. Was die Regeln nicht eindeutig abdecken, wartet auf dich.' },
  { id: 'full', label: 'Freie Hand', short: 'Alles ohne Rückfrage', long: 'Auch senden, posten, buchen und Agenten einstellen, ohne dich. Was passiert ist, siehst du danach in der Inbox.' },
];
export const modeLabel = (m: ModeT) => MODES.find((x) => x.id === m)?.label ?? m;
export const modeOf = (s: State, a: Pick<AgentT, 'mode'>): ModeT => a.mode ?? s.settings.mode;

type Cell = 'allow' | 'review' | 'human';
const A: Cell = 'allow', R: Cell = 'review', H: Cell = 'human';
const ROWS: [string, Cell[]][] = [
  ['Lesen und recherchieren', [A, A, A, A]],
  ['Dateien im eigenen Ordner', [H, A, A, A]],
  ['Befehle und Verbindungen', [H, H, R, A]],
  ['Dateien außerhalb des Ordners', [H, H, R, A]],
  ['Rückfragen beantworten', [H, H, R, R]],
  ['Senden, posten, buchen', [H, H, H, A]],
  ['Agenten einstellen', [H, H, H, A]],
  ['Befehle mit Tresor-Daten', [H, H, H, H]],
];
const CELL: Record<Cell, { label: string; icon: string }> = { allow: { label: 'frei', icon: 'check' }, review: { label: 'Prüfer', icon: 'spark' }, human: { label: 'fragt', icon: 'user' } };

/** Four steps on a ladder; the filled bars show how much freedom the mode gives. */
function Level({ n }: { n: number }) {
  return <span className="fr-level" aria-hidden="true">{[0, 1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>;
}

/** Options for an agent: follow the team, or one of the four modes. */
export const agentModeOpts = (s: State): Opt[] => [
  { value: '', label: `Wie das Team · ${modeLabel(s.settings.mode)}`, hint: 'Standard' },
  ...MODES.map((m) => ({ value: m.id, label: m.label, hint: m.short })),
];
export const setAgentMode = (a: AgentT, v: string) => act(call('PATCH', `/agents/${a.id}`, { mode: v || null }));

/** Shift+Tab in the chat: next mode, like Claude Code. Sets the agent's own mode. */
export const cycleMode = (s: State, a: AgentT) => {
  if (!canAdmin(s)) { toast('Den Freiraum können nur Admins ändern.'); return Promise.resolve(undefined); }
  const i = MODES.findIndex((m) => m.id === modeOf(s, a));
  const next = MODES[(i + 1) % MODES.length];
  return setAgentMode(a, next.id).then((r) => r && toast(`Freiraum von ${a.name}: ${next.label}`));
};

/** The mode chip in the chat composer. */
export function ModePicker({ s, agent }: { s: State; agent: AgentT }) {
  const m = modeOf(s, agent);
  if (!canAdmin(s)) return <span className={'fr-pick fr-ro m-' + m} title="Freiraum · nur Admins können ihn ändern"><Level n={MODES.findIndex((x) => x.id === m)} />{modeLabel(m)}{!agent.mode && <em className="fr-team">Team</em>}</span>;
  return (
    <span className={'fr-pick m-' + m} title="Freiraum · Shift+Tab schaltet weiter">
      <Select variant="bare" placement="up" label={`Freiraum von ${agent.name}`} value={agent.mode ?? ''} options={agentModeOpts(s)}
        render={(o) => { const id = (o.value || s.settings.mode) as ModeT; return <><Level n={MODES.findIndex((x) => x.id === id)} />{modeLabel(id)}{!o.value && <em className="fr-team">Team</em>}</>; }}
        onChange={(v) => setAgentMode(agent, v)} />
    </span>
  );
}

/** embedded: als Bereich in den Einstellungen, ohne eigene Seite und Kopfzeile. */
export function Freiraum({ s, embedded }: { s: State; embedded?: boolean }) {
  const team = s.settings.mode;
  const ti = MODES.findIndex((m) => m.id === team);
  const [sel, setSel] = useState<ModeT>(team);
  useEffect(() => setSel(team), [team]);
  const si = MODES.findIndex((m) => m.id === sel);
  const n = s.settings.notify ?? { telegram: false, chatId: '' };
  const tgReady = !!s.settings.hasTelegramToken && !!n.chatId;
  const [pop, setPop] = useState<'telegram' | null>(null);
  useEffect(() => {
    if (!pop) return;
    const f = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.hd-pop, .hd-chip')) setPop(null); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPop(null); } };
    addEventListener('mousedown', f); addEventListener('keydown', k, true);
    return () => { removeEventListener('mousedown', f); removeEventListener('keydown', k, true); };
  }, [pop]);
  const admin = canAdmin(s);
  const pick = (m: ModeT) => { if (admin && m !== team) act(call('PATCH', '/settings', { mode: m })).then((r) => r && toast(`Freiraum des Teams: ${modeLabel(m)}.`)); };
  const saveRules = (rules: string) => rules !== s.settings.rules && act(call('PATCH', '/settings', { rules })).then((r) => r && toast('Regeln gespeichert.'));
  const onAuto = s.agents.filter((a) => modeOf(s, a) === 'auto');
  const onFull = s.agents.filter((a) => modeOf(s, a) === 'full');
  const own = s.agents.filter((a) => a.mode).length;
  const done = s.approvals.filter((x) => x.decidedBy === 'Autopilot' || x.decidedBy === 'Freie Hand').sort((a, b) => (b.decidedAt ?? b.ts) - (a.decidedAt ?? a.ts)).slice(0, 12);
  const crew = [...s.agents].sort((a, b) => Number(b.isChief) - Number(a.isChief));

  return (
    <div className={embedded ? 'fr-embed' : 'page fr-page'}>
      <div className="hd ap fr">
        {!embedded && <header className="fr-head">
          <div className={'fr-badge' + (ti >= 2 ? ' on' : '')}><Icon n="shield" size={24} /></div>
          <div className="grow">
            <p className="hd-kicker mono">Freiraum · Team: {modeLabel(team)}{own ? ` · ${own} mit eigenem` : ''}</p>
            <h1>Wie viel darf dein Team allein?</h1>
          </div>
        </header>}

        <AdminOnly s={s} what="den Freiraum" />
        <div className={'fr-modes' + (admin ? '' : ' ro')} role="radiogroup" aria-label="Freiraum des Teams" onMouseLeave={() => setSel(team)} onBlur={() => setSel(team)}>
          {MODES.map((m, i) => (
            <button key={m.id} role="radio" aria-checked={team === m.id} aria-disabled={!admin || undefined} className={'fr-mode' + (team === m.id ? ' on' : '') + (m.id === 'full' ? ' hot' : '')} onMouseEnter={() => setSel(m.id)} onFocus={() => setSel(m.id)} onClick={() => pick(m.id)}>
              <Level n={i} />
              <b>{m.label}</b>
              <small>{m.short}</small>
            </button>
          ))}
        </div>
        <p className={'fr-long' + (sel === 'full' ? ' warn' : '')}>{sel === 'full' && <Icon n="bell" size={14} />}{MODES[si]?.long}</p>

        <div className="fr-grid">
        <section className="fr-table" aria-label="Was in welchem Modus ohne dich läuft">
          <div className="fr-tr fr-th"><span />{MODES.map((m, i) => <span key={m.id} className={i === si ? 'cur' : ''}>{m.label}</span>)}</div>
          {ROWS.map(([label, cells]) => (
            <div className="fr-tr" key={label}><span className="fr-rl">{label}</span>
              {cells.map((c, i) => <span key={i} className={`fr-c c-${c}` + (i === si ? ' cur' : '')} title={CELL[c].label}><Icon n={CELL[c].icon} size={12} /><em>{CELL[c].label}</em></span>)}
            </div>
          ))}
          <p className="fr-foot">Fest in jedem Modus: Teamwerks eigene Daten (Schlüssel, Datenbank, andere Arbeitsordner) sind für Agenten gesperrt. „Immer erlauben“ bei einer einzelnen Freigabe gilt zusätzlich.</p>
        </section>

        <div className="fr-side">
        <section className="fr-agents">
          <div className="hd-ideas-head"><span><Icon n="user" size={14} />Pro Agent</span><small className="faint">Ohne eigene Wahl gilt der Freiraum des Teams.</small></div>
          <div className="fr-list">
            {!crew.length && <p className="fr-none faint small">Noch keine Agenten im Team.</p>}
            {crew.map((a) => { const m = modeOf(s, a); return (
              <div className={'fr-row' + (a.mode ? ' own' : '')} key={a.id}>
                <Bot color={a.color} seed={a.id} size={30} />
                <span className="grow"><b>{a.name}</b><small>{a.isChief ? 'Koordination' : `Team ${a.box}`}</small></span>
                <Level n={MODES.findIndex((x) => x.id === m)} />
                {admin ? <Select label={`Freiraum von ${a.name}`} value={a.mode ?? ''} options={agentModeOpts(s)} onChange={(v) => setAgentMode(a, v)} />
                  : <span className="fr-ro">{a.mode ? modeLabel(a.mode) : `Wie das Team · ${modeLabel(team)}`}</span>}
              </div>); })}
          </div>
        </section>

        <div className={'hd-compose fr-rules' + (onAuto.length ? '' : ' idle')}>
          <p className="fr-rules-h"><Icon n="spark" size={14} />Regeln für den Prüfer<small>{onAuto.length ? `gilt für ${onAuto.length === s.agents.length ? 'alle Agenten' : onAuto.map((a) => a.name).join(', ')}` : 'greift nur im Modus Auto'}</small></p>
          <div className="hd-area">
            <textarea key={s.settings.rules} rows={3} defaultValue={s.settings.rules} readOnly={!admin} aria-label="Regeln für den Prüfer" placeholder="Was darf der Prüfer ohne dich freigeben?" onBlur={(e) => admin && saveRules(e.target.value)} />
          </div>
          <div className="hd-bar">
            <div className="hd-anchor">
              <button type="button" className={'hd-chip' + (tgReady && n.telegram ? ' set' : '') + (pop === 'telegram' ? ' open' : '')} aria-expanded={pop === 'telegram'} disabled={!admin} onClick={() => setPop(pop === 'telegram' ? null : 'telegram')}><Icon n="chat" size={14} />{!tgReady ? 'Telegram verbinden' : n.telegram ? 'Telegram an' : 'Telegram aus'}</button>
              {pop === 'telegram' && <TelegramPop s={s} />}
            </div>
            <span className="grow" />
            <small className="faint">Was offen bleibt, landet in der Inbox{tgReady && n.telegram ? ' und auf dem Handy' : ''}.</small>
          </div>
        </div>
        </div>
        </div>

        <section className="hd-ideas">
          <div className="hd-ideas-head"><span><Icon n="spark" size={14} />Ohne dich entschieden</span>{onFull.length > 0 && <small className="faint">Freie Hand: {onFull.map((a) => a.name).join(', ')}</small>}</div>
          {done.length ? (
            <div className="hd-tpls fr-log">
              {done.map((x) => { const ag = s.agents.find((y) => y.id === x.agentId); return (
                <div className="hd-tpl" key={x.id}>
                  {ag ? <Bot color={ag.color} seed={ag.id} size={28} /> : <Icon n="dot" size={15} />}
                  <span className="grow"><b>{x.title}</b><small>{agentName(s, x.agentId)} · {x.decidedBy === 'Autopilot' ? 'Prüfer' : 'Freie Hand'}{x.reason && x.decidedBy === 'Autopilot' ? ` · ${x.reason}` : ''}</small></span>
                  <span className={'pill ' + (x.status === 'denied' ? '' : 'ok')}>{x.status === 'denied' ? 'Abgelehnt' : x.status === 'answered' ? 'Beantwortet' : 'Freigegeben'}</span>
                </div>); })}
            </div>
          ) : <p className="hd-tip">Noch nichts ohne dich entschieden.</p>}
        </section>
      </div>
    </div>
  );
}

function TelegramPop({ s }: { s: State }) {
  const n = s.settings.notify ?? { telegram: false, chatId: '' };
  const has = !!s.settings.hasTelegramToken;
  const [tok, setTok] = useState('');
  const [busy, setBusy] = useState('');
  const [found, setFound] = useState<{ chatId: string; name: string } | null>(null);
  const set = (b: any) => act(call('PATCH', '/settings', b));
  const findChat = () => { setBusy('chat'); setFound(null); call<{ chatId?: string; name?: string; error?: string }>('POST', '/notify/telegram/chat').then((r) => { if (r.chatId) setFound({ chatId: r.chatId, name: r.name || 'Unbekannt' }); else toast(r.error || 'Kein Chat gefunden.'); }, (e) => toast(e.message)).finally(() => setBusy('')); };
  const test = () => { setBusy('test'); call<{ ok: boolean; error?: string }>('POST', '/notify/test').then((r) => toast(r.ok ? 'Testnachricht gesendet.' : r.error || 'Das hat nicht geklappt.'), (e) => toast(e.message)).finally(() => setBusy('')); };
  const ready = has && !!n.chatId;
  return (
    <div className="hd-pop ap-tg" role="dialog" aria-label="Telegram">
      <button type="button" role="menuitemcheckbox" aria-checked={n.telegram} disabled={!ready} className={'hd-opt' + (n.telegram ? ' on' : '')} onClick={() => set({ notify: { telegram: !n.telegram } })}>
        <i className="check"><Icon n="check" size={12} /></i><span><b>Freigaben aufs Handy</b><small>{ready ? 'Ja/Nein direkt in Telegram' : 'Erst Bot und Chat verbinden'}</small></span>
      </button>
      <div className={'ap-step' + (has ? ' done' : '')}>
        <span className="ap-n">{has ? <Icon n="check" size={11} /> : 1}</span>
        <div className="grow"><b>Bot-Token</b><small>von <code>@BotFather</code> → <code>/newbot</code></small>
          <form className="ap-row" onSubmit={(e) => { e.preventDefault(); if (tok.trim()) set({ telegramToken: tok.trim() }).then((r) => { if (r) { setTok(''); toast('Bot-Token gespeichert.'); } }); }}>
            <input type="password" autoComplete="off" value={tok} onChange={(e) => setTok(e.target.value)} placeholder={has ? `Gespeichert ${s.settings.telegramTokenTail ?? ''}` : '123456:ABC…'} aria-label="Telegram-Bot-Token" /><button className="btn small" disabled={!tok.trim()}>Speichern</button>
          </form>
        </div>
      </div>
      <div className={'ap-step' + (n.chatId ? ' done' : '')}>
        <span className="ap-n">{n.chatId ? <Icon n="check" size={11} /> : 2}</span>
        <div className="grow"><b>Chat</b><small>{n.chatId ? 'Verbunden' : 'Bot anschreiben, dann suchen'}</small>
          {found ? <div className="ap-row"><span className="grow"><b>{found.name}</b>, bist du das?</span><button className="btn small" onClick={() => set({ notify: { chatId: found.chatId } }).then((r) => { if (r) { setFound(null); toast('Chat verbunden.'); } })}>Ja</button><button className="btn ghost small" onClick={() => setFound(null)}>Nein</button></div>
            : <div className="ap-row"><button className="btn ghost small" disabled={!has || busy === 'chat'} onClick={findChat}>{busy === 'chat' ? 'Sucht …' : n.chatId ? 'Neu verbinden' : 'Chat finden'}</button><button className="btn ghost small" disabled={!ready || busy === 'test'} onClick={test}>{busy === 'test' ? 'Sendet …' : 'Test senden'}</button></div>}
        </div>
      </div>
      <p className="hd-pop-note">In Gruppen kann jedes Mitglied freigeben.</p>
    </div>
  );
}
