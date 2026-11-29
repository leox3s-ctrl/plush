/**
 * Menüleisten-Fenster der Desktop-App unter /app/tray. Läuft versteckt weiter, solange die App offen ist:
 * Es hält die Live-Verbindung, setzt die Zahl neben dem Menüleisten-Symbol und schickt Mitteilungen.
 * Anmeldung teilt es mit dem Hauptfenster (gleiche Adresse, gleicher Speicher).
 */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { boot, call, currentStep, useDenied, useLicenseLock, useLiveText, useOffline, useStore, type State } from './api';
import { authEnabled, useAuth } from './auth';
import { setToastSink } from './bus';
import { ApprovalCard } from './chat';
import { desk, inDesktop } from './desktop';
import { KIND, useNativeSync } from './native-sync';
import { Bot, Icon } from './ui';
import { t, tn } from './i18n';
import './g2.css';
import './tray.css';

const openMain = (route?: string) => desk('open_main', { route: route ?? null });

/** Meldet der App die Höhe, damit das Fenster genau so groß ist wie der Inhalt. */
function useFit(ref: React.RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !inDesktop) return;
    let last = 0;
    const ro = new ResizeObserver(() => { const h = Math.ceil(el.scrollHeight) + 2; if (h !== last) { last = h; void desk('tray_resize', { height: h }); } });
    ro.observe(el);
    return () => ro.disconnect();
  });
}

function Shell({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFit(ref);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') void desk('hide_tray'); };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
  return <div className="tr" ref={ref}>{children}</div>;
}

export function TrayRoot() {
  const a = useAuth();
  const denied = useDenied();
  const lock = useLicenseLock();
  const signedIn = !authEnabled || !!a.session;
  useEffect(() => { if (signedIn) boot(); }, [signedIn]);
  // Die Anmeldung passiert im Hauptfenster. Danach liegt die Sitzung im gemeinsamen Speicher: beim nächsten Öffnen neu laden.
  useEffect(() => {
    if (signedIn) return;
    const f = () => location.reload();
    addEventListener('focus', f); return () => removeEventListener('focus', f);
  }, [signedIn]);

  if (authEnabled && !a.ready) return <Shell><section className="tr-msg"><i className="g2-spin" aria-hidden="true" /><span>{t('Plush startet …')}</span></section></Shell>;
  if (!signedIn) return (
    <Shell>
      <section className="tr-msg">
        <span className="g2-mark tr-mark" aria-hidden="true" />
        <b>{t('Noch nicht angemeldet')}</b>
        <span>{t('Melde dich einmal im Hauptfenster an, dann siehst du hier, was dein Team tut.')}</span>
        <button className="g2-btn" onClick={() => openMain()}>{t('Hauptfenster öffnen')}</button>
      </section>
    </Shell>
  );
  if (denied) return <Shell><section className="tr-msg"><span className="g2-mark tr-mark" aria-hidden="true" /><b>{t('Kein Zugang')}</b><span>{denied}</span><button className="g2-btn" onClick={() => openMain()}>{t('Hauptfenster öffnen')}</button></section></Shell>;
  if (lock) return <Shell><section className="tr-msg"><span className="g2-mark tr-mark" aria-hidden="true" /><b>{t('Plush ist noch nicht freigeschaltet')}</b><span>{t('Schalte Plush im Hauptfenster frei, dann geht es hier sofort weiter.')}</span><button className="g2-btn" onClick={() => openMain()}>{t('Hauptfenster öffnen')}</button></section></Shell>;
  return <Tray />;
}

function Tray() {
  const s = useStore();
  const offline = useOffline();
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setToastSink((t) => setNote(t.text)); }, []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 4000); return () => clearTimeout(t); }, [note]);
  useNativeSync(s, offline, inDesktop);

  if (!s) return <Shell><section className="tr-msg"><i className="g2-spin" aria-hidden="true" /><span>{offline ? t('Server nicht erreichbar. Neuer Versuch läuft …') : t('Verbinde …')}</span></section></Shell>;

  const open = s.approvals.filter((a) => a.status === 'open').reverse();
  const [first, ...rest] = open;
  const busy = s.agents.filter((a) => a.id in s.live);
  const today = s.runs.filter((r) => r.startedAt > Date.now() - 864e5).length;
  return (
    <Shell>
      <section className="tr-head">
        <span className="g2-mark" aria-hidden="true" />
        <div className="grow"><b>{s.settings.workspace}</b><small className="tr-host" title={t('Verbunden mit {origin}', { origin: location.origin })}>{location.host}</small></div>
        <span className={'tr-state' + (offline ? ' off' : '')}><i aria-hidden="true" />{offline ? t('getrennt') : t('verbunden')}</span>
      </section>

      {first && (
        <section className="tr-wait">
          <div className="tr-wait-h"><i aria-hidden="true" /><b>{t('Wartet auf dich')}</b><span className="grow" /><button onClick={() => openMain('arbeit/postfach')}>{open.length > 1 ? t('{n} im Postfach', { n: open.length }) : t('Postfach')}</button></div>
          <ApprovalCard key={first.id} s={s} a={first} compact />
          {rest.slice(0, 3).map((a) => {
            const ag = s.agents.find((x) => x.id === a.agentId);
            return (
              <button key={a.id} className="tr-row" onClick={() => openMain('arbeit/postfach')}>
                {ag && <Bot color={ag.color} seed={ag.id} size={30} />}
                <span className="tr-who"><b>{a.title}</b><small>{ag?.name ?? t('Agent')} · {a.kind === 'question' ? t('Frage') : t('Freigabe')}</small></span>
                <Icon n="chev" size={13} />
              </button>
            );
          })}
          {rest.length > 3 && <button className="tr-more" onClick={() => openMain('arbeit/postfach')}>{t('{n} weitere im Postfach', { n: rest.length - 3 })}</button>}
        </section>
      )}

      <section>
        <div className="tr-h">{t('Gerade dabei')}</div>
        {busy.length ? busy.map((a) => (
          <button key={a.id} className="tr-agent" onClick={() => openMain('a/' + a.id)}>
            <span className="g2-av" data-st="running"><Bot color={a.color} seed={a.id} status="running" size={34} /></span>
            <span className="tr-who"><span className="tr-line"><b>{a.name}</b> {currentStep(s, a.id) ?? <TrayLive id={a.id} />}</span><i className="tr-bar" aria-hidden="true" /></span>
          </button>
        )) : <p className="tr-quiet">{t('Gerade arbeitet niemand.')}{today ? ' ' + tn(today, 'Heute {n} Lauf.', 'Heute {n} Läufe.') : ''}</p>}
      </section>

      <section>
        <Ask s={s} onSent={setNote} />
        {note ? <p className="tr-note" role="status">{note}</p> : <p className="tr-keys"><kbd>⌥</kbd><kbd>⌘</kbd><kbd>T</kbd> {t('öffnet das hier von überall')}</p>}
      </section>

      <section className="tr-foot">
        <button className="g2-btn" onClick={() => openMain()}>{t('Plush öffnen')}</button>
        <span className="grow" />
        <button className="g2-ib" title={t('Einstellungen der App')} aria-label={t('Einstellungen der App')} onClick={() => void desk('open_settings')}><Icon n="gear" size={16} /></button>
        <button className="g2-ib" title={t('Plush beenden')} aria-label={t('Plush beenden')} onClick={() => void desk('quit')}><Icon n="x" size={16} /></button>
      </section>
    </Shell>
  );
}

/** Auftrag an die Teamleitung, mit @Name an jemand anderen. */
function Ask({ s, onSent }: { s: State; onSent: (t: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  const at = text.match(/^@(\S+)/)?.[1]?.toLowerCase();
  const target = (at && s.agents.find((a) => a.name.toLowerCase().startsWith(at))) || chief;
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !target || busy) return;
    const body = target === chief ? text.trim() : text.replace(/^@\S+\s*/, '').trim() || text.trim();
    setBusy(true);
    try { await call('POST', `/agents/${target.id}/message`, { text: body }); setText(''); onSent(t('Ist bei {name}.', { name: target.name })); }
    catch (err: any) { onSent(err.message); }
    finally { setBusy(false); }
  };
  if (!target) return null;
  return (
    <form className="tr-ask" onSubmit={send}>
      <Bot color={target.color} seed={target.id} size={26} />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={chief ? t('Auftrag an {name} …', { name: chief.name }) : t('Auftrag an dein Team …')} aria-label={t('Auftrag an {name}', { name: target.name })} autoFocus />
      <button className={'g2-send' + (text.trim() ? ' on' : '')} disabled={!text.trim() || busy} title={target !== chief ? t('An {name}', { name: target.name }) : t('Abschicken')} aria-label={target !== chief ? t('An {name} schicken', { name: target.name }) : t('Abschicken')}><Icon n="send" size={15} /></button>
    </form>
  );
}

/** Mitlaufender Text, falls der Agent noch keinen Schritt gemeldet hat. Eigenes Abo, damit nicht das ganze Fenster pro Stück neu zeichnet. */
function TrayLive({ id }: { id: string }) {
  const live = useLiveText(id);
  return <>{live?.slice(0, 80) || t('arbeitet …')}</>;
}
