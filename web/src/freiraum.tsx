import { call, type State, type AgentT, type ModeT } from './api';
import { Bot } from './ui';
import { toast, act } from './bus';
import { Select, type Opt } from './select';
import { AdminOnly, canAdmin } from './members';
import './freiraum.css';

/**
 * Freiraum: how much an agent may do without you. Each mode allows everything of the one before it.
 * The server enforces the modes (TABLE in server/runtime.ts); this only shows and sets them.
 */
export const MODES: { id: ModeT; label: string; short: string; long: string }[] = [
  { id: 'ask', label: 'Fragen', short: 'Fragt vor jeder Änderung', long: 'Lesen und recherchieren laufen frei. Für Dateien, Befehle und alles andere holt sich der Agent dein Ja.' },
  { id: 'edits', label: 'Dateien frei', short: 'Arbeitet im eigenen Ordner frei', long: 'Dazu Dateien im eigenen Arbeitsordner anlegen und ändern. Befehle, Verbindungen und alles nach außen fragen dich.' },
  { id: 'auto', label: 'Auto', short: 'Ein Prüfer entscheidet nach deinen Regeln', long: 'Dazu entscheidet ein Prüfer nach deinen Regeln über Befehle, Verbindungen und Rückfragen. Was die Regeln nicht eindeutig abdecken, wartet auf dich.' },
  { id: 'full', label: 'Freie Hand', short: 'Alles ohne Rückfrage', long: 'Auch senden, posten, buchen und Agenten einstellen, ohne dich. Was passiert ist, siehst du danach in der Inbox.' },
];
export const modeLabel = (m: ModeT) => MODES.find((x) => x.id === m)?.label ?? m;
export const modeOf = (s: State, a: Pick<AgentT, 'mode'>): ModeT => a.mode ?? s.settings.mode;

/** Options for an agent: follow the team, or one of the four modes. */
export const agentModeOpts = (s: State): Opt[] => [
  { value: '', label: `Wie das Team · ${modeLabel(s.settings.mode)}`, hint: 'Standard' },
  ...MODES.map((m) => ({ value: m.id, label: m.label, hint: m.short })),
];
export const setAgentMode = (a: AgentT, v: string) => act(call('PATCH', `/agents/${a.id}`, { mode: v || null }));

/** Bereich „Freiraum“ in den Einstellungen: Modus des Teams, Ausnahmen pro Agent, Regeln für den Prüfer. */
export function Freiraum({ s }: { s: State }) {
  const team = s.settings.mode;
  const admin = canAdmin(s);
  const pick = (m: ModeT) => { if (admin && m !== team) act(call('PATCH', '/settings', { mode: m })).then((r) => r && toast(`Freiraum des Teams: ${modeLabel(m)}.`)); };
  const saveRules = (rules: string) => rules !== s.settings.rules && act(call('PATCH', '/settings', { rules })).then((r) => r && toast('Regeln gespeichert.'));
  const onAuto = s.agents.filter((a) => modeOf(s, a) === 'auto');
  const crew = [...s.agents].sort((a, b) => Number(b.isChief) - Number(a.isChief));

  return (
    <>
      <section className="card">
        <h3>Für das ganze Team</h3>
        <AdminOnly s={s} what="den Freiraum" />
        <div className="fr-modes" role="radiogroup" aria-label="Freiraum des Teams">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={team === m.id} disabled={!admin} className={'fr-mode' + (team === m.id ? ' on' : '') + (m.id === 'full' ? ' hot' : '')} onClick={() => pick(m.id)}>
              <i className="radio" aria-hidden="true" />
              <span className="grow"><b>{m.label}</b><small>{m.long}</small></span>
            </button>
          ))}
        </div>
        <p className="faint small">Teamwerks eigene Daten (Schlüssel, Datenbank, andere Arbeitsordner) sind für Agenten in jedem Modus gesperrt.</p>
      </section>

      <section className="card">
        <h3>Pro Agent <small className="faint">Ohne eigene Wahl gilt der Freiraum des Teams.</small></h3>
        {!crew.length && <p className="faint small">Noch keine Agenten im Team.</p>}
        <div className="fr-list">
          {crew.map((a) => (
            <div className="fr-row" key={a.id}>
              <Bot color={a.color} seed={a.id} size={26} />
              <span className="grow"><b>{a.name}</b><small>{a.isChief ? 'Koordination' : a.role}</small></span>
              {admin ? <Select label={`Freiraum von ${a.name}`} value={a.mode ?? ''} options={agentModeOpts(s)} onChange={(v) => setAgentMode(a, v)} />
                : <span className="fr-ro">{a.mode ? modeLabel(a.mode) : `Wie das Team · ${modeLabel(team)}`}</span>}
            </div>))}
        </div>
      </section>

      {onAuto.length > 0 && (
        <section className="card">
          <h3>Regeln für den Prüfer <small className="faint">gilt für {onAuto.length === s.agents.length ? 'alle Agenten' : onAuto.map((a) => a.name).join(', ')}</small></h3>
          <div className="form flat">
            <label>Was darf der Prüfer ohne dich freigeben?
              <textarea key={s.settings.rules} rows={4} defaultValue={s.settings.rules} readOnly={!admin} placeholder="z. B. Mails an Bestandskunden ja, Zahlungen nie" onBlur={(e) => admin && saveRules(e.target.value)} />
            </label>
          </div>
          <p className="faint small">Was die Regeln nicht eindeutig abdecken, wartet in der Inbox auf dich.</p>
        </section>
      )}
    </>
  );
}
