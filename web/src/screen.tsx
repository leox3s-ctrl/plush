import { useEffect, useRef, useState } from 'react';
import RFB from '@novnc/novnc';
import { call, statusOf, currentStep, type State, type AgentT } from './api';
import { withToken } from './auth';
import { Icon } from './ui';
import { act, toast } from './bus';
import { t } from './i18n';
import './screen.css';

type Pc = 'none' | 'stopped' | 'running' | 'unavailable' | 'starting';

/**
 * Live-Ansicht des eigenen Rechners (noVNC über den WebSocket-Proxy in server/vnc.ts).
 * Standard ist Zuschauen; „Eingreifen“ schickt Maus und Tastatur an den Rechner, etwa um dich selbst
 * irgendwo anzumelden, ohne dem Agenten ein Passwort zu geben.
 */
export function Screen({ s, agent }: { s: State; agent: AgentT }) {
  const [pc, setPc] = useState<Pc | null>(null);
  const [conn, setConn] = useState<'off' | 'connecting' | 'on'>('off');
  const [control, setControl] = useState(false);
  const [tick, setTick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const rfb = useRef<RFB | null>(null);
  const working = statusOf(s, agent.id) !== 'idle';
  const step = working ? currentStep(s, agent.id) : undefined;

  // State of the container; it starts and stops by itself, so poll gently.
  useEffect(() => {
    let live = true;
    const poll = () => call<{ state: Pc }>('GET', `/agents/${agent.id}/computer`)
      .then((r) => live && setPc((p) => (p === 'starting' && r.state !== 'running' ? p : r.state)))
      .catch(() => live && setPc('unavailable'));
    poll();
    const tm = setInterval(poll, 4000);
    return () => { live = false; clearInterval(tm); };
  }, [agent.id]);

  const running = pc === 'running';
  useEffect(() => {
    if (!running || !box.current) return;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}` + withToken(`/api/agents/${agent.id}/computer/vnc`);
    const r = new RFB(box.current, url, { shared: true });
    r.viewOnly = !control; r.scaleViewport = true; r.focusOnClick = true; r.background = 'transparent';
    let gone = false, closed = false, retry: ReturnType<typeof setTimeout> | undefined;
    setConn('connecting');
    r.addEventListener('connect', () => setConn('on'));
    r.addEventListener('disconnect', () => { closed = true; rfb.current = null; setConn('off'); if (!gone) retry = setTimeout(() => setTick((n) => n + 1), 2500); });
    rfb.current = r;
    return () => { gone = true; clearTimeout(retry); rfb.current = null; if (!closed) r.disconnect(); };
    // control is applied below without reconnecting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, tick, agent.id]);
  useEffect(() => { if (rfb.current) { rfb.current.viewOnly = !control; if (control) rfb.current.focus(); } }, [control]);
  // Hält der Rechner von selbst an, startet die nächste Sitzung wieder im Zuschauen.
  useEffect(() => { if (!running) setControl(false); }, [running]);

  const [stopping, setStopping] = useState(false);
  const start = async () => {
    setPc('starting');
    const ok = await act(call('POST', `/agents/${agent.id}/computer/start`));
    setPc(ok ? 'running' : 'stopped');
  };
  const stop = async () => {
    if (stopping) return;
    setStopping(true);
    const ok = await act(call('POST', `/agents/${agent.id}/computer/stop`));
    setStopping(false);
    if (ok) { setControl(false); setPc('stopped'); toast(t('Rechner angehalten.')); }
  };

  // Anweisungen beim Zuschauen: gehen in den laufenden Auftrag (ab dem nächsten Schritt), sonst als neuer Auftrag.
  const [say, setSay] = useState('');
  const [sending, setSending] = useState(false);
  const instruct = async () => {
    const text = say.trim();
    if (!text || sending) return;
    setSending(true);
    const r = await act(call<{ how: 'live' | 'queued' | 'started' }>('POST', `/agents/${agent.id}/instruct`, { text }));
    setSending(false);
    if (!r) return;
    setSay('');
    toast(r.how === 'live' ? t('Angekommen. {name} berücksichtigt es ab dem nächsten Schritt.', { name: agent.name })
      : r.how === 'queued' ? t('{name} ist gleich fertig und macht danach damit weiter.', { name: agent.name }) : t('Auftrag an {name} gestartet.', { name: agent.name }));
  };

  const label = !pc ? '…' : pc === 'running' ? (conn === 'on' ? t('Live') : t('Verbindet …')) : pc === 'starting' ? t('Startet …') : pc === 'unavailable' ? t('Nicht erreichbar') : t('Aus');
  const tone = pc === 'running' ? (conn === 'on' ? 'running' : 'waiting') : pc === 'unavailable' ? 'bad' : '';
  const hint = control ? t('Du steuerst. Maus und Tastatur gehen direkt an den Rechner, gut für eine Anmeldung, die der Agent nicht sehen soll.')
    : step ? `${agent.name}: ${step}` : running ? t('Du schaust zu. {name} ist gerade nicht dran.', { name: agent.name }) : '';

  return (
    <div className="screen">
      <div className="screen-bar">
        <span className={'pill ' + tone}>{label}</span>
        <p className="grow">{hint}</p>
        {running && <button className={'btn small' + (control ? '' : ' ghost')} aria-pressed={control} onClick={() => setControl((c) => !c)}>
          <Icon n={control ? 'x' : 'edit'} size={13} />{control ? t('Nur zuschauen') : t('Eingreifen')}</button>}
        {running && <button className="btn ghost small" disabled={working || stopping} title={working ? t('{name} arbeitet gerade darauf.', { name: agent.name }) : t('Hält an; startet beim nächsten Befehl von selbst.')} onClick={stop}>
          <Icon n="stop" size={13} />{t('Anhalten')}</button>}
      </div>
      {running
        ? <div className={'screen-view' + (control ? ' control' : '')} ref={box} />
        : <div className="screen-off">
            <Icon n="laptop" size={28} />
            {pc === 'unavailable' ? <><b>{t('Der Rechner ist nicht erreichbar')}</b><p>{t('Läuft Docker auf dem Server? Das Image baust du mit')} <code>docker build -t teamwerk-computer computer/</code>.</p></>
              : pc === 'starting' ? <><b>{t('Startet …')}</b><p>{t('Der Bildschirm ist gleich da.')}</p></>
              : <><b>{pc === 'none' ? t('Noch kein Rechner angelegt') : t('Der Rechner ist aus')}</b>
                  <p>{t('Er startet von selbst, sobald {name} ihn braucht, und hält nach ein paar Minuten ohne Arbeit wieder an.', { name: agent.name })}</p>
                  {pc && <button className="btn small" onClick={start}><Icon n="play" size={13} />{t('Jetzt starten')}</button>}</>}
          </div>}
      <form className="screen-say" onSubmit={(e) => { e.preventDefault(); void instruct(); }}>
        <input value={say} onChange={(e) => setSay(e.target.value)} maxLength={4000} disabled={sending}
          placeholder={working ? t('Anweisung an {name}, z. B. „Nimm lieber das zweite Ergebnis“', { name: agent.name }) : t('Auftrag an {name}, du schaust dabei zu', { name: agent.name })}
          aria-label={t('Anweisung an {name}', { name: agent.name })} />
        <button className="round" type="submit" disabled={!say.trim() || sending} aria-label={t('Senden')}><Icon n="send" size={15} /></button>
      </form>
    </div>
  );
}
