/**
 * „Verbinden“-Karte unter einer Agentenantwort (offer_connection, server/offer.ts).
 * Ein Klick meldet den Dienst an und gibt ihn gleich für den Agenten frei, ohne Umweg über „Verbindungen“.
 * Dienste, die erst ein Formular brauchen (eigene App, Zugangsdaten, Postfach), öffnen dort genau dieses Formular.
 * Der Zustand kommt immer aus den aktuellen Verbindungen, nicht aus der Nachricht: Was inzwischen verbunden ist, steht als verbunden da.
 */
import { useEffect, useRef, useState } from 'react';
import { call, type State, type AgentT, type Attachment, type ConnectorT, type CatalogT } from './api';
import { Icon } from './ui';
import { act, toast } from './bus';
import { vw } from './g2-actions';
import { Glyph, area, firstLogin, popup } from './connections';
import { t, lang } from './i18n';
import './widgets.css';

type Att = Extract<Attachment, { kind: 'connect' }>;
const ready = (c: ConnectorT) => (c.status ?? 'ready') === 'ready';

export function ConnectCards({ s, agent, atts, last, busy, send }: { s: State; agent: AgentT; atts?: Attachment[]; last: boolean; busy: boolean; send: (text: string) => void }) {
  const list = (atts ?? []).filter((a): a is Att => a.kind === 'connect');
  if (!list.length) return null;
  return <div className="wgs">{list.map((a) => <ConnectCard key={a.catalogId ?? a.name} s={s} agent={agent} a={a} last={last} busy={busy} send={send} />)}</div>;
}

function ConnectCard({ s, agent, a, last, busy, send }: { s: State; agent: AgentT; a: Att; last: boolean; busy: boolean; send: (text: string) => void }) {
  const entry: CatalogT | undefined = a.catalogId ? s.catalog.find((e) => e.id === a.catalogId) : undefined;
  const cons = a.catalogId ? s.connectors.filter((c) => c.catalogId === a.catalogId) : [];
  const granted = cons.find((c) => ready(c) && agent.connectors.includes(c.id));
  const loose = cons.find((c) => ready(c) && !agent.connectors.includes(c.id));
  const admin = s.me?.role !== 'member';
  const [wait, setWait] = useState(false);
  /** Verbindungen vor der Anmeldung: die neue ist die, die danach dazukommt. */
  const before = useRef<Set<string> | null>(null);
  const grant = (id: string) => act(call('PATCH', `/agents/${agent.id}`, { connectors: [...new Set([...agent.connectors, id])] }));

  // Google und Composio legen die Verbindung erst im Rücksprung an; sobald sie im Stand auftaucht, für den Agenten freigeben.
  useEffect(() => {
    if (!before.current) return;
    const fresh = cons.find((c) => ready(c) && !before.current!.has(c.id));
    if (!fresh) return;
    before.current = null;
    setWait(false);
    void grant(fresh.id);
  }, [s.connectors]);
  // Popup zu ohne Anmeldung: nicht ewig „wartet“ zeigen.
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => { setWait(false); before.current = null; }, 10 * 60_000);
    return () => clearTimeout(t);
  }, [wait]);

  const connect = async () => {
    if (!entry) return vw('verbindungen/neu:eigene');
    if (entry.auth === 'mailbox' || entry.auth === 'app' || entry.auth === 'fields' || entry.auth === 'cookie' || entry.native) {
      toast(t('Richte {name} ein und gib es danach hier im Chat für {agent} frei.', { name: entry.name, agent: agent.name }));
      return vw(`verbindungen/neu:${entry.id}`);
    }
    if (entry.auth === 'google' || entry.auth === 'composio') {
      before.current = new Set(cons.map((c) => c.id));
      setWait(true);
      return popup(() => call<{ url: string }>('POST', '/connectors', { catalogId: entry.id }));
    }
    // oauth (Anmeldung beim Dienst) oder none (öffentlich): Verbindung anlegen, anmelden, freigeben.
    const pre = entry.auth === 'oauth' ? window.open('', 'tw-oauth', 'width=560,height=760') : null;
    setWait(true);
    try {
      const con = await act(call<ConnectorT>('POST', '/connectors', { catalogId: entry.id }));
      if (!con) { pre?.close(); return; }
      if (con.status === 'login') {
        const r = await firstLogin(con, pre);
        if (r === 'app') { toast(t('{name} erlaubt keine automatische Anmeldung. Trag deine eigene App ein.', { name: entry.name })); vw(`verbindungen/neu:${entry.id}`); }
        if (r !== 'ok') return;
      } else pre?.close();
      if (con.status === 'setup') { toast(t('{name} braucht noch Angaben.', { name: entry.name })); return vw(`verbindungen/${con.id}`); }
      await grant(con.id);
    } finally { setWait(false); }
  };

  const name = entry?.name ?? a.name;
  const done = !!granted;
  const sub = done ? (granted!.account ? t('verbunden · {account} · für {agent} freigegeben', { account: granted!.account, agent: agent.name }) : t('verbunden · für {agent} freigegeben', { agent: agent.name }))
    : !entry && a.catalogId ? t('auf diesem Server gerade nicht verfügbar')
      : !entry ? t('kein fertiger Dienst · eigene MCP-Adresse')
        : loose ? t('verbunden, aber nicht für {agent} freigegeben', { agent: agent.name }) : a.why || entry.short;
  return (
    <div className={'wg cc' + (done ? ' done' : '')}>
      <span className="wg-head">
        <Glyph name={name} tone={area(entry?.cat)[0]} logo={entry ? entry.logo ?? entry.id : undefined} />
        <span className="wg-t"><b>{done ? t('{name} ist verbunden', { name }) : t('{name} verbinden', { name })}</b><small>{sub}</small></span>
        {done ? <span className="wg-st ok"><Icon n="check" size={13} /></span>
          : !admin ? <span className="wg-st" title={t('Verbindungen richtet ein Admin ein.')}>{t('Admin')}</span>
            : loose ? <button className="btn small" onClick={() => void grant(loose.id)}>{lang === 'en' ? 'Allow' : 'Freigeben'}</button>
              : !entry && a.catalogId ? null
                : <button className="btn small" disabled={wait} onClick={() => void connect()}>{wait ? t('Wartet auf Anmeldung …') : entry ? t('Verbinden') : t('Adresse eintragen')}</button>}
      </span>
      {done && last && <div className="cc-go"><button className="chip reply" disabled={busy} onClick={() => send(t('{name} ist verbunden. Mach weiter.', { name }))}>{t('Weitermachen')}</button></div>}
    </div>
  );
}
