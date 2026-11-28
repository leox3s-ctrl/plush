import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { call, varNames, statusOf, cadence, type State, type AgentT, type VaultT } from './api';
import { Bot, Icon } from './ui';
import { go, toast, act, modelOpts, modelShown, takePanelView } from './bus';
import { Select } from './select';
import { Glyph, signIn } from './connections';
import { MODES, modeOf, agentModeOpts, setAgentMode } from './freiraum';

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const NAMES: Record<string, string> = { ember: 'Glut', amber: 'Bernstein', lime: 'Limette', mint: 'Minze', teal: 'Petrol', sky: 'Himmel', violet: 'Violett', rose: 'Rose', clay: 'Ton', slate: 'Schiefer' };
const TOOLS: [string, string, string, string][] = [
  ['web', 'Web', 'Suchen und Seiten lesen.', 'globe'],
  ['files', 'Dateien', 'Im eigenen Arbeitsordner lesen und schreiben.', 'file'],
  ['shell', 'Befehle', 'Programme ausführen. Ob er vorher fragt, regelt der Freiraum.', 'term'],
  ['computer', 'Eigener Rechner', 'Linux-Rechner mit Browser und Shell, getrennt von diesem Server. Ersetzt „Befehle“. Braucht Docker.', 'laptop'],
];
type View = 'main' | 'tools' | 'conns' | 'instr' | 'routines' | 'vault' | 'look';

/** Eine Zeile mit Schalter: Icon (oder Dienst-Logo), Name, kurze Erklärung, Schalter rechts. */
function SwitchRow({ icon, glyph, name, hint, on, warn, disabled, onClick }: { icon?: string; glyph?: ReactNode; name: string; hint?: ReactNode; on: boolean; warn?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button className={'ap-sw' + (on ? ' on' : '')} role="switch" aria-checked={on} disabled={disabled} onClick={onClick}>
      {glyph ?? <span className="ap-ic"><Icon n={icon ?? 'plug'} size={15} /></span>}
      <span className="grow"><b>{name}{warn && <i className="dot warn" title="Braucht erst eine Anmeldung" />}</b>{hint && <small>{hint}</small>}</span>
      <i className={'switch sm' + (on ? ' on' : '')} />
    </button>
  );
}

/** Label for an alwaysAllow entry: a single tool, or a whole connection (con:<id> / con:<id>:read). */
function allowLabel(t: string, cons: { id: string; name: string }[]): string {
  const m = /^con:([^:]+)(:read)?$/.exec(t);
  if (!m) return t.replace(/^mcp__/, '').replace(/__/g, ' · ');
  const name = cons.find((c) => c.id === m[1])?.name ?? 'Entfernte Verbindung';
  return m[2] ? `${name} · alles Lesen` : `${name} · alles außer Löschen`;
}

/**
 * Agent-Details als Panel rechts neben dem Chat (Vorbild: Rerun).
 * Oben wer er ist, dann vier Kacheln, dann Zeilen; jede Kachel/Zeile öffnet eine Unteransicht im Panel.
 */
export function AgentPanel({ s, agent, close }: { s: State; agent: AgentT; close: () => void }) {
  const [view, setView] = useState<View>(() => (takePanelView(agent.id) as View | null) ?? 'main');
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail?.id === agent.id) { const v = takePanelView(agent.id); if (v) setView(v as View); } };
    addEventListener('tw-panel-view', f); return () => removeEventListener('tw-panel-view', f);
  }, [agent.id]);
  const [sure, setSure] = useState('');
  const patch = (b: Partial<AgentT>) => act(call('PATCH', `/agents/${agent.id}`, b));
  const toggle = (key: 'tools' | 'connectors', v: string) => patch({ [key]: agent[key].includes(v) ? agent[key].filter((x) => x !== v) : [...agent[key], v] });
  const vault = s.vault ?? [];
  const vaultOn = vault.filter((e) => e.sharedWithAll || e.agentIds.includes(agent.id));
  const vaultPatch = (e: VaultT, on: boolean) => act(call('PATCH', `/vault/${e.id}`, { agentIds: on ? [...e.agentIds, agent.id] : e.agentIds.filter((x) => x !== agent.id) }));
  const routines = s.routines.filter((r) => r.agentId === agent.id);
  const conns = [...s.connectors].sort((a, b) => Number((a.status ?? 'ready') !== 'ready') - Number((b.status ?? 'ready') !== 'ready'));
  const connsOn = s.connectors.filter((c) => agent.connectors.includes(c.id)).length;
  const toolsOn = TOOLS.filter(([id]) => agent.tools.includes(id)).length;
  const mode = modeOf(s, agent);
  const mi = MODES.findIndex((x) => x.id === mode);
  const st = statusOf(s, agent.id);
  /** Werkzeuge, Verbindungen, Freiraum, Tresor und Entfernen lässt der Server nur Admins ändern. */
  const admin = s.me?.role !== 'member';
  const lockHint = admin ? undefined : 'Das ändert ein Admin.';
  const chief = s.agents.find((a) => a.isChief);
  const mailSuffix = s.settings.agentMailSuffix;
  const address = mailSuffix && agent.mailName ? agent.mailName + mailSuffix : '';
  const saveMail = async (el: HTMLInputElement) => {
    const v = el.value.trim().toLowerCase();
    if (!v || v === agent.mailName) { el.value = agent.mailName ?? ''; return; }
    if (!(await act(call('PATCH', `/agents/${agent.id}`, { mailName: v })))) el.value = agent.mailName ?? '';
  };

  const tile = (icon: string, label: string, n: string, v: View | (() => void)) => (
    <button className="ap-tile" onClick={() => (typeof v === 'function' ? v() : setView(v))}><Icon n={icon} size={17} /><b>{label}</b><small>{n}</small></button>
  );
  const row = (icon: string, label: string, value: ReactNode, v: View | (() => void)) => (
    <button className="ap-row" onClick={() => (typeof v === 'function' ? v() : setView(v))}><Icon n={icon} size={16} /><span className="grow">{label}</span><small>{value}</small><Icon n="chev" size={14} /></button>
  );
  const TITLES: Record<View, string> = { main: '', tools: 'Werkzeuge', conns: 'Verbindungen', instr: 'Arbeitsanweisung', routines: 'Automationen', vault: 'Tresor', look: agent.isChief ? 'Aussehen' : 'Aussehen & Team' };

  return (
    <aside className={`apanel c-${agent.isChief ? 'chief' : agent.color}`} aria-label={`Details zu ${agent.name}`}>
      <div className="ap-bar">
        {view === 'main'
          ? <span className="ap-crumb"><span className={'pill ' + st}>{st === 'running' ? 'arbeitet' : st === 'waiting' ? 'wartet auf dich' : 'bereit'}</span></span>
          : <button className="ap-back" onClick={() => setView('main')}><Icon n="chev" size={14} /><span>{TITLES[view]}</span></button>}
        <button className="mini" title="Schließen" aria-label="Details schließen" onClick={close}><Icon n="x" size={16} /></button>
      </div>

      <div className="ap-scroll" key={view}>
        {view === 'main' && <>
          <header className="ap-id">
            <button className="ap-av" title="Aussehen ändern" onClick={() => setView('look')}><Bot color={agent.color} seed={agent.id} status={st} size={72} /></button>
            <input className="ap-name" defaultValue={agent.name} key={'n' + agent.name} disabled={agent.isChief} aria-label="Name" maxLength={40}
              title={agent.isChief ? 'Die Koordination behält ihren Namen.' : 'Name ändern'}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = agent.name; else if (v !== agent.name) patch({ name: v }); }} />
            {agent.isChief && <small className="ap-box">Koordination</small>}
          </header>

          <div className="ap-tiles">
            {tile('grid', 'Werkzeuge', `${toolsOn} an`, 'tools')}
            {tile('plug', 'Verbindungen', `${connsOn} an`, 'conns')}
            {tile('brain', 'Wissen', `${s.pages?.length ?? 0} Seiten`, () => go('brain'))}
            {tile('clock', 'Automationen', routines.length ? `${routines.filter((r) => r.enabled).length} aktiv` : 'keine', 'routines')}
          </div>

          <div className="ap-rows">
            {row('book', 'Arbeitsanweisung', agent.instructions.trim() ? `${agent.instructions.trim().split(/\s+/).length} Wörter` : 'leer', 'instr')}
            <div className="ap-row ap-inline"><Icon n="shield" size={16} /><span className="grow">Freiraum</span>
              {admin ? <Select variant="bare" label={`Freiraum von ${agent.name}`} value={agent.mode ?? ''} options={agentModeOpts(s)} onChange={(v) => setAgentMode(agent, v)} />
                : <small title={lockHint}>{agentModeOpts(s).find((o) => o.value === (agent.mode ?? ''))?.label}</small>}</div>
            <div className="ap-row ap-inline"><Icon n="cpu" size={16} /><span className="grow">Modell</span>
              <Select variant="bare" label="Modell" value={modelShown(s, agent.model)} options={modelOpts(s, true)} onChange={(v) => patch({ model: v })} /></div>
            {row('lock', 'Tresor', vaultOn.length ? `${vaultOn.length} freigegeben` : 'nichts', 'vault')}
            {address && <div className="ap-row ap-inline ap-mail"><Icon n="mail" size={16} /><span className="grow">E-Mail</span>
              {admin
                ? <span className="ap-addr" title={address}><input defaultValue={agent.mailName} key={'m' + agent.mailName} aria-label={`E-Mail-Adresse von ${agent.name}`} maxLength={40} spellCheck={false} autoComplete="off"
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} onBlur={(e) => void saveMail(e.target)} /><small>{mailSuffix}</small></span>
                : <small>{address}</small>}
              <button className="mini" title="Adresse kopieren" aria-label="Adresse kopieren" onClick={() => void navigator.clipboard?.writeText(address).then(() => toast('Adresse kopiert'), () => toast(address))}><Icon n="copy" size={14} /></button>
            </div>}
          </div>
          <p className={'ap-mode' + (mode === 'full' ? ' warn' : '')}><span className="fr-level" aria-hidden="true">{[0, 1, 2, 3].map((k) => <i key={k} className={k <= mi ? 'on' : ''} />)}</span>{MODES[mi]?.long}</p>

          {agent.tools.includes('computer') && (
            <button className="ap-screen" onClick={() => go(`a/${agent.id}/screen`)}><span><Icon n="laptop" size={15} />Sein Rechner</span><Icon n="chev" size={14} /></button>
          )}
        </>}

        {view === 'tools' && <div className="ap-list">
          <p className="ap-hint">Fragen, Freigaben holen, übergeben und notieren kann jeder Agent.{lockHint && ` ${lockHint}`}</p>
          {TOOLS.map(([id, name, hint, ic]) => <SwitchRow key={id} icon={ic} name={name} hint={hint} on={agent.tools.includes(id)} disabled={!admin} onClick={() => toggle('tools', id)} />)}
          {agent.alwaysAllow.length > 0 && (
            <div className="ap-allow"><small>Fragt nicht mehr nach bei</small>
              <div className="chips">{agent.alwaysAllow.map((t) => <button key={t} className="chip" title={admin ? 'Wieder nachfragen' : lockHint} disabled={!admin} onClick={() => patch({ alwaysAllow: agent.alwaysAllow.filter((x) => x !== t) })}>{allowLabel(t, s.connectors)}<Icon n="x" size={12} /></button>)}</div>
            </div>
          )}
        </div>}

        {view === 'conns' && <div className="ap-list">
          {lockHint && conns.length > 0 && <p className="ap-hint">{lockHint}</p>}
          {conns.length ? conns.map((c) => {
            const login = (c.status ?? 'ready') !== 'ready';
            const entry = s.catalog?.find((x) => x.id === c.catalogId);
            const hint = login ? 'Braucht erst eine Anmeldung' : c.account && c.account !== c.name ? c.account : entry?.name !== c.name ? entry?.name : undefined;
            const on = agent.connectors.includes(c.id);
            // Einschalten ohne Anmeldung: gleich zur Anmeldung, sonst steht der Schalter an und nichts geht.
            const flip = () => { toggle('connectors', c.id); if (!on && login) signIn(s, c); };
            return <SwitchRow key={c.id} glyph={<Glyph name={c.name} tone="slate" logo={entry?.logo ?? entry?.id} />} name={c.name} warn={login} hint={hint} on={on} disabled={!admin} onClick={flip} />;
          }) : <p className="ap-hint">Noch keine Verbindung im Team.</p>}
          {admin && <button className="btn ghost small ap-more" onClick={() => go('connections')}><Icon n="plus" size={13} />Dienst verbinden</button>}
        </div>}

        {view === 'instr' && <Instructions agent={agent} saveRole={(t) => patch({ role: t })} save={(t) => patch({ instructions: t }).then((r) => r && toast('Arbeitsanweisung gespeichert.'))} />}

        {view === 'routines' && <div className="ap-list">
          {routines.length ? routines.map((r) => (
            <SwitchRow key={r.id} icon="clock" name={r.name} hint={cadence(r)} on={r.enabled} onClick={() => act(call('PATCH', `/routines/${r.id}`, { enabled: !r.enabled }))} />
          )) : <p className="ap-hint">{agent.name} hat noch keine Automation. Sag im Chat einfach, was regelmäßig passieren soll.</p>}
          <button className="btn ghost small ap-more" onClick={() => go('routines')}><Icon n="clock" size={13} />Alle Automationen</button>
        </div>}

        {view === 'vault' && <div className="ap-list">
          <p className="ap-hint">Zugangsdaten, die {agent.name} in Befehlen benutzen darf, ohne sie zu sehen.{lockHint && ` ${lockHint}`}</p>
          {vault.length ? vault.map((e) => {
            const on = e.sharedWithAll || e.agentIds.includes(agent.id);
            return <SwitchRow key={e.id} icon="key" name={e.name} disabled={e.sharedWithAll || !admin} on={on} hint={<span className="mono">{varNames(e).map((v) => '$' + v).join(' · ')}{e.sharedWithAll ? ' · für alle' : ''}</span>} onClick={() => vaultPatch(e, !on)} />;
          }) : <p className="ap-hint">Noch nichts im Tresor.</p>}
          {vaultOn.length > 0 && !agent.tools.includes('shell') && !agent.tools.includes('computer') && <p className="hint">Tresor-Einträge wirken nur mit dem Werkzeug „Befehle“.</p>}
          <button className="btn ghost small ap-more" onClick={() => go('vault')}><Icon n="lock" size={13} />Tresor öffnen</button>
        </div>}

        {view === 'look' && <div className="ap-list">
          {agent.isChief
            ? <div className="ap-field"><small>Aussehen</small><p className="ap-hint">Die Koordination hat als Einzige den Stern und leuchtet weiß, damit sie sich vom farbigen Team abhebt.</p></div>
            : <div className="ap-field"><small>Farbe</small>
              <div className="aset-colors" role="radiogroup" aria-label="Farbe">
                {COLORS.map((c) => <button key={c} role="radio" aria-checked={agent.color === c} aria-label={NAMES[c]} title={NAMES[c]} className={`c-${c}` + (agent.color === c ? ' on' : '')} onClick={() => patch({ color: c })} />)}
              </div>
            </div>}
        </div>}
      </div>

      {view === 'main' && (
        <footer className="ap-foot">
          <div className="ap-pair">
            <button className="btn ghost small" onClick={() => go('runs')}><Icon n="runs" size={14} />Aktivität</button>
            <button className="btn ghost small" onBlur={() => setSure('')} onClick={() => (sure === 'reset' ? (setSure(''), act(call('POST', `/agents/${agent.id}/reset`)).then((r) => r && toast('Verlauf geleert. Das Wissen bleibt.'))) : setSure('reset'))}>
              <Icon n="shuffle" size={14} />{sure === 'reset' ? 'Wirklich leeren?' : 'Verlauf leeren'}</button>
          </div>
          {/* Nach dem Entfernen geht es zurück in den Chat mit der Koordination, nur bei Erfolg. */}
          {!agent.isChief && admin && (
            <button className="ap-del" onBlur={() => setSure('')} onClick={() => (sure === 'del' ? (setSure(''), act(call('DELETE', `/agents/${agent.id}`)).then((r) => r && go(chief ? 'a/' + chief.id : 'chats'))) : setSure('del'))}>
              <Icon n="trash" size={14} />{sure === 'del' ? 'Wirklich entfernen? Samt Automationen' : 'Agent entfernen'}</button>
          )}
        </footer>
      )}
    </aside>
  );
}

/** Aufgabe (ein Satz, steht im Chat-Kopf) und Arbeitsanweisung. Die Aufgabe stand früher unter dem Namen im Panel. */
function Instructions({ agent, save, saveRole }: { agent: AgentT; save: (t: string) => Promise<unknown>; saveRole: (t: string) => void }) {
  const [instr, setInstr] = useState(agent.instructions);
  const ta = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const e = ta.current; if (!e) return; e.style.height = 'auto'; e.style.height = Math.max(220, e.scrollHeight + 2) + 'px'; }, [instr]);
  const dirty = instr !== agent.instructions;
  return (
    <div className="ap-list">
      <label className="ap-lbl">
        <span>Aufgabe in einem Satz</span>
        <textarea className="ap-role" rows={1} defaultValue={agent.role} key={'r' + agent.role} maxLength={160} placeholder="Was macht dieser Agent?"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }}
          onBlur={(e) => { const v = e.target.value.trim(); if (v !== agent.role) saveRole(v); }} />
      </label>
      <label className="ap-lbl">
        <span>Arbeitsanweisung</span>
        <textarea ref={ta} className="ap-instr" value={instr} autoFocus onChange={(e) => setInstr(e.target.value)}
          placeholder="Wie soll dieser Agent arbeiten? Was soll er nie tun?" onBlur={() => dirty && save(instr)} />
      </label>
      <small className={'ap-count ' + (dirty ? 'live' : 'faint')}>{dirty ? 'Nicht gespeichert · speichert beim Verlassen des Felds' : `${instr.trim() ? instr.trim().split(/\s+/).length : 0} Wörter · gespeichert · liest ${agent.name} vor jedem Auftrag`}</small>
    </div>
  );
}
