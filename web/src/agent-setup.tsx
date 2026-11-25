import { useLayoutEffect, useRef, useState } from 'react';
import { call, varNames, statusOf, type State, type AgentT, type VaultT } from './api';
import { Bot, Icon } from './ui';
import { go, toast, act, modelOpts, modelShown } from './bus';
import { Select } from './select';
import { Toggle } from './settings';
import { MODES, modeOf, agentModeOpts, setAgentMode } from './freiraum';

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const NAMES: Record<string, string> = { ember: 'Glut', amber: 'Bernstein', lime: 'Limette', mint: 'Minze', teal: 'Petrol', sky: 'Himmel', violet: 'Violett', rose: 'Rose', clay: 'Ton', slate: 'Schiefer' };
const TOOLS: [string, string, string, string][] = [
  ['web', 'Web', 'Suchen und Seiten lesen.', 'globe'],
  ['files', 'Dateien', 'Im eigenen Arbeitsordner lesen und schreiben.', 'file'],
  ['shell', 'Befehle', 'Programme ausführen. Ob er vorher fragt, regelt der Freiraum.', 'term'],
  ['computer', 'Eigener Rechner', 'Linux-Rechner mit Browser und Shell, getrennt von diesem Server. Ersetzt „Befehle“. Braucht Docker.', 'laptop'],
];
// Icon je Verbindung: bekannte Dienste direkt, sonst nach Katalog-Kategorie.
const CONN_IC: Record<string, string> = { gmail: 'inbox', gcal: 'clock', gdrive: 'cloud', notion: 'book', slack: 'chat', calendly: 'clock', stripe: 'tag', paypal: 'tag', zoom: 'mic', zapier: 'shuffle' };
const CAT_IC: Record<string, string> = { 'Büro & Kalender': 'clock', Nachrichten: 'chat', 'Kunden & Vertrieb': 'user', Recruiting: 'user', 'Finanzen & Verträge': 'tag', 'Aufgaben & Projekte': 'check', 'Marketing & Newsletter': 'send', 'Social Media': 'chat', 'Design & Video': 'spark', 'Website & Shop': 'globe', Meetings: 'mic', Automatisierung: 'shuffle', 'Reisen & Alltag': 'pin', 'Gesundheit & Sport': 'play' };
const connIcon = (s: State, catalogId?: string) => (catalogId && (CONN_IC[catalogId] ?? CAT_IC[s.catalog?.find((x) => x.id === catalogId)?.cat ?? ''])) || 'plug';

/** One-line tool switch: icon, name, switch. The explanation lives in the tooltip. */
function ToolChip({ icon, name, hint, on, warn, onClick }: { icon: string; name: string; hint: string; on: boolean; warn?: boolean; onClick: () => void }) {
  return (
    <button className={'tchip' + (on ? ' on' : '') + (warn ? ' warn' : '')} role="switch" aria-checked={on} aria-label={`${name}: ${hint}`} title={`${name}: ${hint}`} onClick={onClick}>
      <Icon n={icon} size={15} /><b>{name}</b>{warn && <i className="dot warn" />}<i className={'switch sm' + (on ? ' on' : '')} />
    </button>
  );
}

/** Agent settings as one calm column: who it is, what it follows, what it may use. */
export function AgentSetup({ s, agent }: { s: State; agent: AgentT }) {
  const [sure, setSure] = useState('');
  const patch = (b: Partial<AgentT>) => act(call('PATCH', `/agents/${agent.id}`, b));
  const toggle = (key: 'tools' | 'connectors', v: string) => patch({ [key]: agent[key].includes(v) ? agent[key].filter((x) => x !== v) : [...agent[key], v] });
  const vaultPatch = (e: VaultT, on: boolean) => act(call('PATCH', `/vault/${e.id}`, { agentIds: on ? [...e.agentIds, agent.id] : e.agentIds.filter((x) => x !== agent.id) }));
  const vault = s.vault ?? [];
  const usesVault = vault.some((e) => e.sharedWithAll || e.agentIds.includes(agent.id));

  const [instr, setInstr] = useState(agent.instructions);
  const ta = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const e = ta.current; if (!e) return; e.style.height = 'auto'; const cap = Math.max(160, Math.round(window.innerHeight * 0.32)); const h = Math.max(96, e.scrollHeight + 2); e.style.height = Math.min(h, cap) + 'px'; e.style.overflowY = h > cap ? 'auto' : 'hidden'; }, [instr]);
  const dirty = instr !== agent.instructions;

  return (
    <div className="page aset">
      {/* identity */}
      <section className={`aset-id c-${agent.color}`}>
        <div className="aset-av"><Bot color={agent.color} seed={agent.id} status={statusOf(s, agent.id)} size={54} /></div>
        <div className="aset-who">
          <input className="aset-name" defaultValue={agent.name} disabled={agent.isChief} aria-label="Name" maxLength={40}
            title={agent.isChief ? 'Die Teamleitung behält ihren Namen.' : 'Name ändern'}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== agent.name && patch({ name: e.target.value.trim() })} />
          <input className="aset-role" defaultValue={agent.role} placeholder="Aufgabe in einem Satz" aria-label="Aufgabe in einem Satz" maxLength={160}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            onBlur={(e) => e.target.value !== agent.role && patch({ role: e.target.value })} />
          <div className="aset-meta">
            <div className="aset-field"><span>Bereich</span><Select variant="bare" label="Bereich" value={agent.box} options={s.settings.boxes.map((b) => ({ value: b, label: b }))} newLabel="Neuer Bereich" onChange={(v) => v.trim() && v !== agent.box && patch({ box: v.trim() })} /></div>
            <div className="aset-field"><span>Modell</span><Select variant="bare" label="Modell" value={modelShown(s, agent.model)} options={modelOpts(s, true)} onChange={(v) => patch({ model: v })} /></div>
            <div className="aset-field"><span>Farbe</span>
              <div className="aset-colors" role="radiogroup" aria-label="Farbe">
                {COLORS.map((c) => <button key={c} role="radio" aria-checked={agent.color === c} aria-label={NAMES[c]} title={NAMES[c]} className={`c-${c}` + (agent.color === c ? ' on' : '')} onClick={() => patch({ color: c })} />)}
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="aset-grid">
      <div className="aset-col">
      {/* instructions */}
      <section className="card aset-card aset-main">
        <header className="aset-h"><h3>Arbeitsanweisung</h3><small>Liest {agent.name} vor jedem Auftrag, zusammen mit dem Wissen.</small></header>
        <textarea ref={ta} className="aset-instr" value={instr} onChange={(e) => setInstr(e.target.value)} aria-label="Arbeitsanweisung"
          placeholder="Wie soll dieser Agent arbeiten? Was soll er nie tun?"
          onBlur={() => dirty && patch({ instructions: instr }).then((r) => r && toast('Arbeitsanweisung gespeichert.'))} />
        <footer className="aset-foot"><small className="mono faint">{instr.trim() ? instr.trim().split(/\s+/).length : 0} Wörter</small><span className="grow" /><small className={dirty ? 'live' : 'faint'}>{dirty ? 'Nicht gespeichert · speichert beim Verlassen' : 'Gespeichert'}</small></footer>
      </section>

      {/* tools */}
      <section className="card aset-card">
        <header className="aset-h"><h3>Werkzeuge</h3><small>Fragen, Freigaben holen, übergeben und notieren kann jeder Agent.</small></header>
        <div className="aset-sub">Eingebaut</div>
        <div className="aset-tools">
        {TOOLS.map(([id, name, hint, ic]) => <ToolChip key={id} icon={ic} on={agent.tools.includes(id)} name={name} hint={hint} onClick={() => toggle('tools', id)} />)}
        </div>
        {s.connectors.length > 0 && <>
          <div className="aset-sub">Verbindungen</div>
          <div className="aset-tools">
          {[...s.connectors].sort((a, b) => Number((a.status ?? 'ready') !== 'ready') - Number((b.status ?? 'ready') !== 'ready')).map((c) => {
            const login = (c.status ?? 'ready') !== 'ready';
            return <ToolChip key={c.id} icon={connIcon(s, c.catalogId)} on={agent.connectors.includes(c.id)} name={c.name} warn={login} hint={login ? 'Braucht erst eine Anmeldung unter Verbindungen.' : 'Fragt je nach Freiraum.'} onClick={() => toggle('connectors', c.id)} />;
          })}
          </div>
        </>}
        <p className="aset-note">{s.connectors.length ? <>Weitere Dienste wie Gmail, Stripe oder Canva findest du unter <a href="#/connections">Verbindungen</a>.</> : <>Dienste wie Gmail, Kalender, CRM oder Canva bindest du unter <a href="#/connections">Verbindungen</a> an.</>}</p>
        {agent.alwaysAllow.length > 0 && (
          <div className="aset-allow"><small>Fragt nicht mehr nach bei</small>
            <div className="chips">{agent.alwaysAllow.map((t) => <button key={t} className="chip" title="Wieder nachfragen" onClick={() => patch({ alwaysAllow: agent.alwaysAllow.filter((x) => x !== t) })}>{t.replace(/^mcp__/, '').replace(/__/g, ' · ')}<Icon n="x" size={12} /></button>)}</div>
          </div>
        )}
      </section>
      </div>

      <div className="aset-col">
      {/* freedom */}
      <section className="card aset-card aset-mode">
        <header className="aset-h row"><span className="grow"><h3>Freiraum</h3><small>Wie viel {agent.name} ohne dich tun darf.</small></span>
          <button className="btn ghost small" onClick={() => go('settings/freiraum')}><Icon n="shield" size={13} />Übersicht</button></header>
        <Select label={`Freiraum von ${agent.name}`} value={agent.mode ?? ''} options={agentModeOpts(s)} onChange={(v) => setAgentMode(agent, v)} />
        {(() => { const m = modeOf(s, agent), i = MODES.findIndex((x) => x.id === m); return (
          <p className={'fr-modeline' + (m === 'full' ? ' warn' : '')}><span className="fr-level" aria-hidden="true">{[0, 1, 2, 3].map((k) => <i key={k} className={k <= i ? 'on' : ''} />)}</span>{MODES[i]?.long}</p>); })()}
      </section>

      {/* vault */}
      <section className="card aset-card">
        <header className="aset-h row"><span className="grow"><h3>Tresor</h3><small>Zugangsdaten, die {agent.name} in Befehlen benutzen darf, ohne sie zu sehen.</small></span>
          <button className="btn ghost small" onClick={() => go('vault')}><Icon n="lock" size={13} />Tresor öffnen</button></header>
        {vault.length ? vault.map((e) => {
          const on = e.sharedWithAll || e.agentIds.includes(agent.id);
          return <Toggle key={e.id} icon="key" on={on} disabled={e.sharedWithAll} title={e.name} sub={<span className="mono">{varNames(e).map((v) => '$' + v).join(' · ')}{e.sharedWithAll ? ' · für alle Agenten' : ''}</span>} onClick={() => vaultPatch(e, !on)} />;
        }) : <p className="aset-note">Noch nichts im Tresor.</p>}
        {usesVault && !agent.tools.includes('shell') && !agent.tools.includes('computer') && <p className="hint">Tresor-Einträge wirken nur mit dem Werkzeug „Befehle“.</p>}
      </section>
      {/* reset */}
      <section className="aset-danger">
        <div className="row"><span className="grow"><b>Verlauf leeren</b><small>Neues Gespräch ohne Erinnerung. Das Wissen bleibt.</small></span>
          <button className="btn ghost small" onBlur={() => setSure('')} onClick={() => (sure === 'reset' ? (setSure(''), act(call('POST', `/agents/${agent.id}/reset`)).then(() => toast('Verlauf geleert.'))) : setSure('reset'))}>{sure === 'reset' ? 'Wirklich leeren?' : 'Leeren'}</button></div>
        {!agent.isChief && (
          <div className="row"><span className="grow"><b>Agent entfernen</b><small>Samt Automationen. Lässt sich nicht rückgängig machen.</small></span>
            <button className="btn danger small" onBlur={() => setSure('')} onClick={() => (sure === 'del' ? act(call('DELETE', `/agents/${agent.id}`)).then(() => go('board')) : setSure('del'))}>{sure === 'del' ? 'Wirklich entfernen?' : 'Entfernen'}</button></div>
        )}
      </section>

      </div>
      </div>

    </div>
  );
}
