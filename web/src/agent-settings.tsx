import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { call, varNames, statusOf, type State, type AgentT, type VaultT } from './api';
import { Bot, Icon } from './ui';
import { go, toast, act, modelOpts, modelShown } from './bus';
import { Select } from './select';
import { Glyph, signIn } from './connections';
import { MODES, modeOf, agentModeOpts, setAgentMode } from './freiraum';
import { LookEditor } from './look-editor';
import { TOOLS, allowLabel } from './agent-setup';
import { Row, Toggle } from './settings';
import { softDelete } from './softdel';
import { shortRole } from './shell';
import { vw } from './g2-actions';
import { t, tn } from './i18n';

/**
 * Settings of one agent as a window, in the same shape as the team settings (Verwaltung in g2.tsx, slim-settings.css):
 * flat nav on the left, title and X on the right, cards with title/description left and control right.
 * Knowledge and automations live in the team settings, not here.
 */
export type AgentSec = 'allgemein' | 'aussehen' | 'berechtigungen' | 'verbindungen' | 'tresor';

/** Sub-views of the former agent panel (openPanelView in bus.ts) → section here. Automations open the team settings. */
export function secOfView(view: string): AgentSec | 'routines' {
  switch (view) {
    case 'tools': return 'berechtigungen';
    case 'conns': return 'verbindungen';
    case 'vault': return 'tresor';
    case 'look': return 'aussehen';
    case 'routines': return 'routines';
    default: return 'allgemein';
  }
}

const words = (x: string) => (x.trim() ? x.trim().split(/\s+/).length : 0);

export function AgentSettings({ s, agent, sec, setSec, close }: { s: State; agent: AgentT; sec: AgentSec; setSec: (v: AgentSec) => void; close: () => void }) {
  const [sure, setSure] = useState(false);
  const admin = s.me?.role !== 'member';
  const chief = s.agents.find((a) => a.isChief);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      // Esc first closes menus and dialogs inside the window, then a focused field, then the window.
      if (e.key !== 'Escape' || document.querySelector('.sheet-veil, .hd-veil, .g2-palette, .sel-menu, .wsm')) return;
      if ((e.target as HTMLElement | null)?.closest?.('.agw input, .agw textarea')) { (e.target as HTMLElement).blur(); return; }
      close();
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, [close]);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [sec]);
  const NAV: [AgentSec, string, string][] = [
    ['allgemein', 'gear', t('Allgemein')],
    ['berechtigungen', 'shield', t('Berechtigungen')],
    ['verbindungen', 'plug', t('Verbindungen')],
    ['tresor', 'lock', t('Tresor')],
  ];
  const navOn = sec === 'aussehen' ? 'allgemein' : sec;
  const title = sec === 'aussehen' ? t('Aussehen') : NAV.find((x) => x[0] === sec)?.[2] ?? '';
  /** Leaves the window for a page of the team settings. */
  const team = (where: string) => { close(); vw(where); };
  const reset = () => {
    if (!sure) { setSure(true); return; }
    setSure(false);
    void act(call('POST', `/agents/${agent.id}/reset`)).then((r) => r && toast(t('Verlauf geleert. Das Wissen bleibt.')));
  };
  const fire = () => {
    close();
    go(chief ? 'a/' + chief.id : 'home');
    softDelete(agent.id, `/agents/${agent.id}`, t('„{name}“', { name: agent.name }));
  };
  return (
    <div className="g2-veil vw" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`g2-vw agw c-${agent.isChief ? 'chief' : agent.color}`} role="dialog" aria-modal="true" aria-label={t('Einstellungen von {name}', { name: agent.name })}>
        <nav className="g2-vw-nav" aria-label={t('Bereiche')}>
          <div className="agw-me"><Bot color={agent.color} seed={agent.id} size={28} status="idle" /><b>{agent.name}</b></div>
          <div className="g2-vw-list">
            {NAV.map(([id, ic, label]) => (
              <button key={id} className={navOn === id ? 'on' : ''} aria-current={navOn === id ? 'page' : undefined} onClick={() => setSec(id)}>
                <Icon n={ic} size={16} /><span>{label}</span>
              </button>
            ))}
          </div>
          <div className="agw-foot">
            <button onClick={reset} onBlur={() => setSure(false)}><Icon n="shuffle" size={15} /><span>{sure ? t('Wirklich leeren?') : t('Verlauf löschen')}</span></button>
            {admin && !agent.isChief && <button className="agw-bad" onClick={fire}><Icon n="trash" size={15} /><span>{t('Entlassen')}</span></button>}
          </div>
        </nav>
        <div className="g2-vw-content">
          <header className="g2-vw-head">
            {sec === 'aussehen' && <button className="g2-ib agw-back" onClick={() => setSec('allgemein')} title={t('Zurück')} aria-label={t('Zurück zu Allgemein')}><Icon n="chevl" size={16} /></button>}
            <h1>{title}</h1>
            <button className="g2-ib" onClick={close} title={t('Schließen (Esc)')} aria-label={t('Einstellungen schließen')}><Icon n="x" size={17} /></button>
          </header>
          <div className="g2-vw-main" ref={body} key={sec}>
            {sec === 'allgemein' && <General s={s} agent={agent} admin={admin} look={() => setSec('aussehen')} />}
            {sec === 'aussehen' && <div className="agw-look"><LookEditor agent={agent} status={statusOf(s, agent.id)} /></div>}
            {sec === 'berechtigungen' && <Permissions s={s} agent={agent} admin={admin} />}
            {sec === 'verbindungen' && <Connections s={s} agent={agent} admin={admin} team={team} />}
            {sec === 'tresor' && <VaultSec s={s} agent={agent} admin={admin} team={team} />}
          </div>
        </div>
      </div>
    </div>
  );
}

const patchOf = (agent: AgentT) => (b: Partial<AgentT>) => act(call('PATCH', `/agents/${agent.id}`, b));
const lockHintOf = (admin: boolean) => (admin ? undefined : t('Das ändert ein Admin.'));

/* ---------------- Allgemein ---------------- */
function General({ s, agent, admin, look }: { s: State; agent: AgentT; admin: boolean; look: () => void }) {
  const patch = patchOf(agent);
  const mailSuffix = s.settings.agentMailSuffix;
  const address = mailSuffix && agent.mailName ? agent.mailName + mailSuffix : '';
  const saveMail = async (el: HTMLInputElement) => {
    const v = el.value.trim().toLowerCase();
    if (!v || v === agent.mailName) { el.value = agent.mailName ?? ''; return; }
    if (!(await act(call('PATCH', `/agents/${agent.id}`, { mailName: v })))) el.value = agent.mailName ?? '';
  };
  const copy = () => void navigator.clipboard?.writeText(address).then(() => toast(t('Adresse kopiert')), () => toast(address));
  return (
    <div className="gen">
      <section className="card gen-acct">
        <button className="gen-face" onClick={look} title={t('Aussehen ändern')} aria-label={t('Aussehen ändern')}><Bot color={agent.color} seed={agent.id} size={40} status="idle" /></button>
        <span className="gen-who">
          <input className="gen-name" defaultValue={agent.name} key={'n' + agent.name} disabled={agent.isChief} aria-label={t('Name')} maxLength={40}
            title={agent.isChief ? t('Die Koordination behält ihren Namen.') : t('Name ändern')}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = agent.name; else if (v !== agent.name) void patch({ name: v }); }} />
          <small>{agent.isChief ? t('Koordination') : shortRole(agent) || t('Agent')}</small>
        </span>
      </section>

      <section className="card">
        <div className="prow"><button className="prow-main agw-link" onClick={look}>
          <span className="grow"><b>{t('Aussehen')}</b><small>{t('Farbe und Form')}</small></span>
          <Bot color={agent.color} seed={agent.id} size={26} status="idle" /><Icon n="chev" size={14} />
        </button></div>
        <Row title={t('Rolle')} sub={t('Aufgabe in einem Satz')}>
          <input className="set-in" defaultValue={agent.role} key={'r' + agent.role} maxLength={160} placeholder={t('Was macht dieser Agent?')} aria-label={t('Rolle')}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== agent.role) void patch({ role: v }); }} />
        </Row>
        <Row title={t('Modell')}>
          <Select label={t('Modell')} value={modelShown(s, agent.model)} options={modelOpts(s, true)} onChange={(v) => void patch({ model: v })} />
        </Row>
        {address && <Row title={t('E-Mail-Adresse')} sub={admin ? t('Der Teil vor dem @ lässt sich ändern.') : undefined}>
          <span className="agw-mail">
            {admin
              ? <span className="agw-addr" title={address}><input defaultValue={agent.mailName} key={'m' + agent.mailName} aria-label={t('E-Mail-Adresse von {name}', { name: agent.name })} maxLength={40} spellCheck={false} autoComplete="off"
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => void saveMail(e.target)} /><small>{mailSuffix}</small></span>
              : <span className="set-val">{address}</span>}
            <button className="g2-ib sm" title={t('Adresse kopieren')} aria-label={t('Adresse kopieren')} onClick={copy}><Icon n="copy" size={14} /></button>
          </span>
        </Row>}
      </section>

      <Instructions agent={agent} save={(v) => patch({ instructions: v }).then((r) => { if (r) toast(t('Arbeitsanweisung gespeichert.')); })} />
    </div>
  );
}

/** Instructions: one row with the word count; „Bearbeiten“ opens the text right in the card. Saves when the field loses focus. */
function Instructions({ agent, save }: { agent: AgentT; save: (v: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [instr, setInstr] = useState(agent.instructions);
  // Follow changes from elsewhere while nothing is being typed here.
  useEffect(() => { if (!open) setInstr(agent.instructions); }, [agent.instructions, open]);
  const ta = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const e = ta.current; if (!e) return; e.style.height = 'auto'; e.style.height = Math.max(200, e.scrollHeight + 2) + 'px'; }, [instr, open]);
  const dirty = instr !== agent.instructions;
  const n = words(agent.instructions);
  return (
    <section className="card">
      <div className="prow"><div className="prow-main static">
        <span className="grow"><b>{t('Anweisungen')}</b><small>{n ? tn(n, '{n} Wort · liest {name} vor jedem Auftrag', '{n} Wörter · liest {name} vor jedem Auftrag', { name: agent.name }) : t('Noch leer. Wie soll {name} arbeiten?', { name: agent.name })}</small></span>
        <button className="btn" onClick={() => setOpen(!open)}>{open ? t('Fertig') : t('Bearbeiten')}</button>
      </div>
      {open && <div className="prow-extra">
        <textarea ref={ta} className="agw-instr" value={instr} autoFocus onChange={(e) => setInstr(e.target.value)} aria-label={t('Anweisungen')}
          placeholder={t('Wie soll dieser Agent arbeiten? Was soll er nie tun?')} onBlur={() => { if (dirty) void save(instr); }} />
        <small className="agw-note">{dirty ? t('Nicht gespeichert · speichert beim Verlassen des Felds') : tn(words(instr), '{n} Wort · gespeichert', '{n} Wörter · gespeichert')}</small>
      </div>}
      </div>
    </section>
  );
}

/* ---------------- Berechtigungen ---------------- */
function Permissions({ s, agent, admin }: { s: State; agent: AgentT; admin: boolean }) {
  const patch = patchOf(agent);
  const lockHint = lockHintOf(admin);
  const mode = modeOf(s, agent);
  const opts = agentModeOpts(s);
  const toggle = (v: string) => void patch({ tools: agent.tools.includes(v) ? agent.tools.filter((x) => x !== v) : [...agent.tools, v] });
  return (
    <div className="gen">
      <section className="card">
        <Row title={t('Freiraum')} sub={t('Wie viel {name} ohne Rückfrage tun darf.', { name: agent.name })}>
          {admin ? <Select label={t('Freiraum von {name}', { name: agent.name })} value={agent.mode ?? ''} options={opts} onChange={(v) => void setAgentMode(agent, v)} />
            : <span className="set-val" title={lockHint}>{opts.find((o) => o.value === (agent.mode ?? ''))?.label}</span>}
        </Row>
        {mode === 'full' && <p className="agw-note">{MODES.find((x) => x.id === 'full')?.long}</p>}
      </section>

      <h3 className="gen-k">{t('Werkzeuge')}</h3>
      <section className="card">
        {TOOLS.map(([id, name, hint, ic]) => <Toggle key={id} icon={ic} title={name} sub={hint} on={agent.tools.includes(id)} disabled={!admin} onClick={() => toggle(id)} />)}
        <p className="agw-note">{t('Fragen, Freigaben holen, übergeben und notieren kann jeder Agent.')}{lockHint && ` ${lockHint}`}</p>
      </section>

      {agent.alwaysAllow.length > 0 && <>
        <h3 className="gen-k">{t('Fragt nicht mehr nach bei')}</h3>
        <section className="card">
          <div className="chips agw-chips">{agent.alwaysAllow.map((k) => (
            <button key={k} className="chip" title={admin ? t('Wieder nachfragen') : lockHint} disabled={!admin} onClick={() => void patch({ alwaysAllow: agent.alwaysAllow.filter((x) => x !== k) })}>{allowLabel(k, s.connectors)}<Icon n="x" size={12} /></button>
          ))}</div>
        </section>
      </>}
    </div>
  );
}

/** Row with a service logo (or icon), title, hint and a switch on the right; same markup as Toggle in settings.tsx. */
function SwitchRow({ glyph, title, sub, on, disabled, onClick }: { glyph: ReactNode; title: string; sub?: ReactNode; on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <div className="prow">
      <button className="prow-main agw-sw" role="switch" aria-checked={on} disabled={disabled} onClick={onClick}>
        {glyph}
        <span className="grow"><b>{title}</b>{sub && <small>{sub}</small>}</span>
        <i className={'switch sm' + (on ? ' on' : '')} />
      </button>
    </div>
  );
}

/* ---------------- Verbindungen ---------------- */
function Connections({ s, agent, admin, team }: { s: State; agent: AgentT; admin: boolean; team: (where: string) => void }) {
  const lockHint = lockHintOf(admin);
  const conns = [...s.connectors].sort((a, b) => Number((a.status ?? 'ready') !== 'ready') - Number((b.status ?? 'ready') !== 'ready'));
  const toggle = (id: string) => act(call('PATCH', `/agents/${agent.id}`, { connectors: agent.connectors.includes(id) ? agent.connectors.filter((x) => x !== id) : [...agent.connectors, id] }));
  return (
    <div className="gen">
      <p className="agw-lead">{t('Welche Dienste des Teams {name} benutzen darf.', { name: agent.name })}{lockHint && ` ${lockHint}`}</p>
      {conns.length ? (
        <section className="card">
          {conns.map((c) => {
            const login = (c.status ?? 'ready') !== 'ready';
            const entry = s.catalog?.find((x) => x.id === c.catalogId);
            const hint = login ? t('Braucht erst eine Anmeldung') : c.account && c.account !== c.name ? c.account : entry?.name !== c.name ? entry?.name : undefined;
            const on = agent.connectors.includes(c.id);
            // Turning on without a login: go straight to the login, otherwise the switch is on and nothing works.
            const flip = () => { void toggle(c.id); if (!on && login) signIn(s, c); };
            return <SwitchRow key={c.id} glyph={<span className="agw-glyph"><Glyph name={c.name} tone="slate" logo={entry?.logo ?? entry?.id} /></span>} title={c.name} sub={hint} on={on} disabled={!admin} onClick={flip} />;
          })}
        </section>
      ) : <section className="card"><p className="mut">{t('Noch keine Verbindung im Team.')}</p></section>}
      {admin && <div className="agw-more"><button className="btn" onClick={() => team('verbindungen')}><Icon n="plus" size={13} />{t('Dienst verbinden')}</button></div>}
    </div>
  );
}

/* ---------------- Tresor ---------------- */
function VaultSec({ s, agent, admin, team }: { s: State; agent: AgentT; admin: boolean; team: (where: string) => void }) {
  const lockHint = lockHintOf(admin);
  const vault = s.vault ?? [];
  const vaultOn = vault.filter((e) => e.sharedWithAll || e.agentIds.includes(agent.id));
  const flip = (e: VaultT, on: boolean) => act(call('PATCH', `/vault/${e.id}`, { agentIds: on ? [...e.agentIds, agent.id] : e.agentIds.filter((x) => x !== agent.id) }));
  return (
    <div className="gen">
      <p className="agw-lead">{t('Zugangsdaten, die {name} in Befehlen benutzen darf, ohne sie zu sehen.', { name: agent.name })}{lockHint && ` ${lockHint}`}</p>
      {vault.length ? (
        <section className="card">
          {vault.map((e) => {
            const on = e.sharedWithAll || e.agentIds.includes(agent.id);
            const vars = varNames(e).map((v) => '$' + v).join(' · ');
            return <SwitchRow key={e.id} glyph={<span className={'prow-ic' + (on ? ' on' : '')}><Icon n="key" size={16} /></span>} title={e.name} on={on} disabled={e.sharedWithAll || !admin}
              sub={<><span className="mono">{vars}</span>{e.sharedWithAll && <> · {t('für alle Agenten freigegeben, änderbar im Tresor')}</>}</>} onClick={() => void flip(e, !on)} />;
          })}
        </section>
      ) : <section className="card"><p className="mut">{t('Noch nichts im Tresor.')}</p></section>}
      {vaultOn.length > 0 && !agent.tools.includes('shell') && !agent.tools.includes('computer') && <p className="agw-lead">{t('Tresor-Einträge wirken nur mit dem Werkzeug „Befehle“.')}</p>}
      <div className="agw-more"><button className="btn" onClick={() => team('tresor')}><Icon n="lock" size={13} />{t('Tresor öffnen')}</button></div>
    </div>
  );
}
