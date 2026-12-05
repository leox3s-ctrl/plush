import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { call, type State, type ConnectorT, type CatalogT } from './api';
import { Bot, Icon } from './ui';
import { act, go, toast } from './bus';
import { TelegramCard } from './telegram';
import { PhoneCard } from './phone';
import { MailForm } from './mailbox';
import { QuietSection } from './settings';
import { LinkedInPanel } from './linkedin';
import { t, tn } from './i18n';
import { canAdmin } from './members';
import './connections.css';

/** Chips in the bar. The rest of the catalog sits behind „Mehr“. Labels are translated at render. */
const CHIP_DEFS: [string, string][] = [
  ['all', 'Alle'], ['Büro & Kalender', 'Büro'], ['Nachrichten', 'Nachrichten'], ['Kunden & Vertrieb', 'Vertrieb'],
  ['Aufgaben & Projekte', 'Projekte'], ['Finanzen & Verträge', 'Finanzen'], ['Marketing & Newsletter', 'Marketing'],
];
const MORE_SHORT: Record<string, string> = { 'Design & Video': 'Design & Medien', 'Gesundheit & Sport': 'Gesundheit' };
/** Shown first, in this order, as „Für dich empfohlen“. The bar reveals the first six; „Alle anzeigen“ the rest. */
const FEATURED = ['notion', 'slack', 'gmail-imap', 'outlook', 'gcal', 'teams', 'todoist', 'linear', 'hubspot', 'stripe', 'gdrive', 'whatsapp'];
/** Each area gets one colour and one icon, so a missing logo still reads as that area. */
const AREA: Record<string, [string, string]> = {
  'Büro & Kalender': ['sky', 'inbox'], 'Nachrichten': ['mint', 'chat'], 'Kunden & Vertrieb': ['teal', 'user'], 'Recruiting': ['mint', 'user'], 'Finanzen & Verträge': ['amber', 'tag'],
  'Aufgaben & Projekte': ['violet', 'check'], 'Marketing & Newsletter': ['ember', 'send'], 'Social Media': ['rose', 'bell'],
  'Design & Video': ['violet', 'spark'], 'Website & Shop': ['teal', 'globe'], 'Meetings': ['sky', 'mic'],
  'Automatisierung': ['ember', 'shuffle'], 'Reisen & Alltag': ['teal', 'sun'], 'Gesundheit & Sport': ['lime', 'clock'],
};
/* The server delivers the areas in German or English depending on the language: match both spellings. */
const AREA_ANY: Record<string, [string, string]> = { ...AREA, ...Object.fromEntries(Object.entries(AREA).map(([k, v]) => [t(k), v])) };
export const area = (cat?: string) => AREA_ANY[cat ?? ''] ?? ['slate', 'plug'];
const initials = (n: string) => n.replace(/[^A-Za-zÄÖÜäöü0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || n.slice(0, 2);
/** The service's own app icon (web/public/logos, fetched once and stored locally): PNG, else SVG (Composio logos), else initials. */
const LOGO_EXT = ['png', 'svg'];
export function Glyph({ name, tone, logo }: { name: string; tone: string; logo?: string }) {
  const [tries, setTries] = useState(0);
  if (logo && tries < LOGO_EXT.length) return <span className="cx-glyph logo" aria-hidden="true"><img key={tries} src={`/logos/${logo}.${LOGO_EXT[tries]}`} alt="" loading="lazy" decoding="async" onError={() => setTries((n) => n + 1)} /></span>;
  return <span className={`cx-glyph c-${tone}`} aria-hidden="true">{initials(name)}</span>;
}
const ready = (c: ConnectorT) => (c.status ?? 'ready') === 'ready';
/** Can the login start right away as a popup? Otherwise it needs a form on the connections page (LinkedIn account, mailbox, own app, access data). */
export function directLogin(s: State, c: ConnectorT) {
  const entry = s.catalog.find((e) => e.id === c.catalogId);
  if (viaComposio(c, entry)) return !ready(c);
  return c.status === 'login' && entry?.native !== 'linkedin-session' && (c.kind !== 'imap' || c.mail?.oauth === 'google');
}
/** Via Composio: new connections, and old ones with their own app whose service the catalog now offers through Composio. Then never ask for client ID and secret. */
const viaComposio = (c: ConnectorT, entry?: CatalogT) => c.auth === 'composio' || (c.auth === 'app' && entry?.auth === 'composio');
/** Takes a connection that is not logged in yet to its login: a popup if possible, otherwise the connections page with this connection expanded. */
export function signIn(s: State, c: ConnectorT) {
  if (directLogin(s, c)) return void login(c);
  go('connections/' + c.id);
}
/** Google tiles while the server has no Google client: same wording as GOOGLE_SOON in server/google.ts. */
const SOON = t('Die Anmeldung mit Google ist hier noch nicht freigeschaltet. Bis dahin klappt Gmail über „E-Mail-Postfach“ mit einem App-Passwort.');

/** Login addresses come from foreign metadata: only https (http only for localhost), never javascript: or data:. Throws otherwise. */
export function safeLoginUrl(url: unknown): string {
  let u: URL | null = null;
  try { u = new URL(String(url)); } catch { /* invalid */ }
  if (u && (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))) return u.toString();
  throw new Error(t('Der Dienst nennt eine unsichere Anmeldeadresse (nur https ist erlaubt).'));
}

/** Opens the service's login in a popup. The popup is opened synchronously so blockers let it through. */
export async function popup(getUrl: () => Promise<{ url: string }>) {
  const w = window.open('', 'tw-oauth', 'width=560,height=760');
  try {
    const url = safeLoginUrl((await getUrl()).url);
    if (w) w.location.href = url; else location.href = url;
  } catch (e: any) { w?.close(); toast(e.message); }
}
export const login = (con: ConnectorT) => popup(() => call<{ url: string }>('POST', `/connectors/${con.id}/login`));
/** First login of a new connection. Closed, failed or abandoned: the connection is removed again, so only working ones stay in the list.
 *  'app' means the service wants your own OAuth app first. */
export function firstLogin(con: ConnectorT, pre?: Window | null): Promise<'ok' | 'app' | 'off'> {
  return new Promise((resolve) => {
    // pre: popup opened right on the click, before the connection was created, so blockers let it through.
    const w = pre ?? window.open('', 'tw-oauth', 'width=560,height=760');
    let done = false;
    const finish = async (r: 'ok' | 'app' | 'off') => {
      if (done) return;
      done = true; clearInterval(t); removeEventListener('message', onMsg);
      if (r !== 'ok') await call('DELETE', `/connectors/${con.id}?ifDraft=1`).catch(() => {});
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.type === 'teamwerk-oauth' && e.data.ok) finish('ok'); };
    addEventListener('message', onMsg);
    // The callback page reports success before it closes; a popup closed without that report was cancelled.
    const t = setInterval(() => { if (w?.closed) setTimeout(() => finish('off'), 400); }, 500);
    call<{ url: string }>('POST', `/connectors/${con.id}/login`).then((r) => {
      const url = safeLoginUrl(r.url);
      if (w) w.location.href = url;
      else { done = true; clearInterval(t); removeEventListener('message', onMsg); location.href = url; }
    }).catch((e: any) => {
      w?.close();
      if (e.data?.status === 'app') return finish('app');
      toast(e.message); finish('off');
    });
  });
}

const isCat = (value: string, id: string) => value === id || value === t(id);

export function Connections({ s, focus }: { s: State; focus?: string }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [showAll, setShowAll] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [linkedOpen, setLinkedOpen] = useState(false);
  const moreBox = useRef<HTMLDivElement>(null);
  // „neu:<Katalog-ID>“ / „neu:eigene“ comes from the connect card in the chat: open the form for this service.
  const add = focus?.startsWith('neu:') ? focus.slice(4) : undefined;
  if (add) focus = undefined;
  const [open, setOpen] = useState<string | null>(focus && focus !== 'telegram' && focus !== 'telefon' ? focus : null);
  // Sent here from the agent panel (#/connections/<id>): expand this connection and scroll to it.
  useEffect(() => {
    if (!focus) return;
    if (focus === 'telegram' || focus === 'telefon') { setCat('Nachrichten'); return; }
    setLinkedOpen(true);
    setOpen(focus);
    const timer = setTimeout(() => document.getElementById('cx-' + focus)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    return () => clearTimeout(timer);
  }, [focus]);
  useEffect(() => {
    if (!moreOpen) return;
    const down = (e: MouseEvent) => { if (!moreBox.current?.contains(e.target as Node)) setMoreOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    addEventListener('mousedown', down); addEventListener('keydown', key);
    return () => { removeEventListener('mousedown', down); removeEventListener('keydown', key); };
  }, [moreOpen]);
  const [custom, setCustom] = useState(false);
  /** Catalog entry of the mailbox being added (imap), or null. */
  const [mailNew, setMailNew] = useState<CatalogT | null>(null);
  /** Catalog entry being set up (own OAuth app or access data). Nothing is saved until the form is sent. */
  const [setup, setSetup] = useState<CatalogT | null>(null);
  const showSetup = (e: CatalogT) => { setSetup(e); setTimeout(() => document.getElementById('cx-setup')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30); };
  useEffect(() => {
    const f = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.type === 'teamwerk-oauth' && e.data.ok) toast(t('Verbunden. Gib die Verbindung jetzt einem Agenten frei.')); };
    addEventListener('message', f); return () => removeEventListener('message', f);
  }, []);

  const mine = new Set(s.connectors.map((c) => c.catalogId).filter(Boolean));
  const waiting = s.connectors.filter((c) => !ready(c)).length;
  const n = q.trim().toLowerCase();
  /** Connected services: the ones that still need something from you come first. */
  const connected = useMemo(() => s.connectors
    .slice()
    .sort((a, b) => Number(ready(a)) - Number(ready(b))), [s.connectors]);
  /** The catalog only offers what is not connected yet. Mail, Google and Composio can be added more than once. */
  const list = useMemo(() => s.catalog.filter((e) => (!mine.has(e.id) || e.auth === 'mailbox' || e.auth === 'google' || e.auth === 'composio')
    && (cat === 'all' || isCat(e.cat, cat))
    && (!n || `${e.name} ${e.short} ${e.does} ${e.cat}`.toLowerCase().includes(n))), [s.catalog, s.connectors, n, cat]);
  const browsing = cat === 'all' && !n;
  const featuredAll = FEATURED.map((id) => list.find((e) => e.id === id)).filter((e): e is CatalogT => !!e);
  const featured = browsing ? featuredAll.slice(0, showAll ? featuredAll.length : 6) : [];
  const shown = new Set(featured.map((e) => e.id));
  const rest = browsing ? list.filter((e) => !shown.has(e.id)) : list;
  // Telegram and calls: not Composio services, but built-in ways to reach you (and your team).
  const tg = (cat === 'all' || isCat(cat, 'Nachrichten')) && (!n || 'telegram chat bot messenger handy freigaben'.includes(n));
  const tel = (cat === 'all' || isCat(cat, 'Nachrichten')) && (!n || `twilio telefon anrufe anruf handy freigaben ${t('Anrufe über Twilio')}`.toLowerCase().includes(n));
  const ownHit = !n || 'mcp eigene adresse server token'.includes(n);
  /** Closed catalog: six recommendations plus Office. Chips, search and „Alle anzeigen“ open the rest. */
  const expanded = !browsing || showAll;
  const own = ownHit && (cat === 'eigene' || (expanded && cat === 'all'));
  const office = s.categories.find((c) => isCat(c, 'Büro & Kalender'));
  const groups = (expanded ? s.categories.filter((c) => cat === 'all' || isCat(c, cat)) : office ? [office] : [])
    .map((c) => {
      const items = rest.filter((e) => e.cat === c);
      return [c, expanded ? items : items.slice(0, 6)] as const;
    })
    .filter(([c, l]) => l.length || (isCat(c, 'Nachrichten') && (tg || tel) && expanded));
  const moreCats = [...s.categories.filter((c) => !CHIP_DEFS.some(([id]) => isCat(c, id))), 'eigene'];
  const moreOn = cat !== 'all' && !CHIP_DEFS.some(([id]) => id !== 'all' && (cat === id || isCat(cat, id)));
  const pickCat = (id: string) => { setCat(id); setMoreOpen(false); setShowAll(false); };

  useEffect(() => {
    if (!add) return;
    if (add === 'eigene') { setCustom(true); setTimeout(() => document.querySelector('.cx-custom, .cx-own')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); return; }
    const e = s.catalog.find((x) => x.id === add);
    if (e && (e.auth === 'mailbox' || e.auth === 'app' || e.auth === 'fields')) void pick(e);
  }, [add]);

  /** Tile whose connection is being created: a second click must not create a second connection. */
  const [adding, setAdding] = useState<string | null>(null);
  const pick = async (e: CatalogT) => {
    if (e.auth === 'mailbox') { setMailNew(e); setTimeout(() => document.getElementById('cx-mailnew')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30); return; }
    // Every other tile can end in the shared tw-oauth popup: while one login is open, a second must not take it over.
    if (adding) return void toast(adding === e.id ? t('{name} wird gerade verbunden.', { name: e.name }) : t('Schließ zuerst die laufende Anmeldung ab.'));
    // Gmail via Google login: straight to Google; the connection appears once the login worked.
    if (e.auth === 'google' || e.auth === 'composio') return popup(() => call<{ url: string }>('POST', '/connectors', { catalogId: e.id }));
    // Own app or access data: open the form here first; the connection only appears once it is set up.
    if (e.auth === 'app' || e.auth === 'fields') return showSetup(e);
    setAdding(e.id);
    const pre = e.auth === 'oauth' ? window.open('', 'tw-oauth', 'width=560,height=760') : null;
    try {
      const con = await act(call<ConnectorT>('POST', '/connectors', { catalogId: e.id }));
      if (!con) { pre?.close(); return; }
      if (con.status === 'login') {
        const r = await firstLogin(con, pre);
        if (r === 'ok') { setLinkedOpen(true); setOpen(con.id); scrollTo({ top: 0, behavior: 'smooth' }); }
        else if (r === 'app') { toast(t('{name} erlaubt keine automatische Anmeldung. Trag deine eigene App ein.', { name: e.name })); showSetup({ ...e, auth: 'app' }); }
        return;
      }
      pre?.close();
      setLinkedOpen(true);
      setOpen(con.id);
      if (con.status === 'setup') scrollTo({ top: 0, behavior: 'smooth' });
      else toast(t('{name} ist verbunden.', { name: e.name }));
    } finally { setAdding(null); }
  };
  /** Setup form sent: create the connection with its app or access data in one go, then log in if needed. */
  const created = async (con: ConnectorT) => {
    setSetup(null);
    if (con.status === 'login') { const r = await firstLogin(con); if (r === 'ok') { setLinkedOpen(true); setOpen(con.id); scrollTo({ top: 0, behavior: 'smooth' }); } return; }
    setLinkedOpen(true);
    setOpen(con.id);
    toast(t('{name} ist eingerichtet. Gib die Verbindung jetzt einem Agenten frei.', { name: con.name }));
    scrollTo({ top: 0, behavior: 'smooth' });
  };

  const moreLabel = moreOn
    ? (cat === 'eigene' ? t('Eigene') : (s.categories.find((c) => isCat(c, cat)) ?? t(MORE_SHORT[cat] ?? cat)))
    : t('Mehr');

  return (
    <div className="page cx">
      <header className="cx-top">
        <h1>{t('Apps verbinden')}</h1>
        {connected.length > 0 && (
          <button type="button" className={'cx-linked' + (linkedOpen ? ' on' : '')} aria-expanded={linkedOpen} onClick={() => setLinkedOpen((v) => !v)}>
            <span className="cx-faces">
              {connected.slice(0, 4).map((c) => {
                const entry = s.catalog.find((e) => e.id === c.catalogId);
                return <span key={c.id} className="cx-face"><Glyph name={c.name} tone={area(entry?.cat)[0]} logo={entry?.logo ?? entry?.id} /></span>;
              })}
            </span>
            <span>{t('{n} verbunden', { n: connected.length })}</span>
            {waiting > 0 && <i className="dot warn" title={tn(waiting, '{n} braucht noch Einrichtung', '{n} brauchen noch Einrichtung')} />}
            <Icon n="chev" size={13} />
          </button>
        )}
      </header>

      {linkedOpen && (
        <div className="card cx-mine">
          {connected.map((c) => <Row key={c.id} s={s} c={c} open={open === c.id} toggle={() => setOpen(open === c.id ? null : c.id)} />)}
        </div>
      )}

      <label className="cx-search"><Icon n="search" size={15} /><input value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value.trim()) setCat('all'); }} placeholder={t('Apps durchsuchen')} aria-label={t('Apps durchsuchen')} /></label>

      <div className="cx-chips">
        {CHIP_DEFS.map(([id, label]) => (
          <button key={id} type="button" className={'cx-chip' + (cat === id || (id !== 'all' && isCat(cat, id)) ? ' on' : '')} aria-pressed={cat === id || (id !== 'all' && isCat(cat, id))} onClick={() => pickCat(id)}>{t(label)}</button>
        ))}
        <div className="cx-morebox" ref={moreBox}>
          <button type="button" className={'cx-chip' + (moreOn ? ' on' : '')} aria-expanded={moreOpen} aria-haspopup="menu" onClick={() => setMoreOpen((v) => !v)}>
            {moreLabel}<Icon n="chev" size={12} />
          </button>
          {moreOpen && (
            <div className="cx-menu" role="menu">
              {moreCats.map((c) => (
                <button key={c} type="button" role="menuitem" className={c === 'eigene' ? (cat === 'eigene' ? 'on' : '') : (isCat(c, cat) || c === cat ? 'on' : '')} onClick={() => pickCat(c === 'eigene' ? 'eigene' : c)}>{c === 'eigene' ? t('Eigene') : t(MORE_SHORT[c] ?? c)}</button>
              ))}
            </div>
          )}
        </div>
      </div>

      <ComposioCard s={s} />

      {mailNew && (
        <section className="cx-sec" id="cx-mailnew">
          <h2>{t('E-Mail-Postfach verbinden')}</h2>
          <MailForm key={mailNew.id} entry={mailNew} done={(con) => { setMailNew(null); setLinkedOpen(true); setOpen(con.id); }} cancel={() => setMailNew(null)} />
        </section>
      )}

      {setup && (
        <section className="cx-sec" id="cx-setup">
          <h2>{t('{name} einrichten', { name: setup.name })}</h2>
          <Setup key={setup.id + setup.auth} entry={setup} done={created} cancel={() => setSetup(null)} />
        </section>
      )}

      {featured.length > 0 && (
        <section className="cx-sec">
          <div className="cx-sh">
            <h2>{t('Für dich empfohlen')}</h2>
            {featuredAll.length > 6 && <button type="button" className="cx-all" onClick={() => setShowAll((v) => !v)}>{showAll ? t('Weniger') : t('Alle anzeigen')}</button>}
          </div>
          <div className="cx-grid">
            {featured.map((e) => <AppItem key={e.id} e={e} busy={adding === e.id} onPick={pick} />)}
          </div>
        </section>
      )}

      {groups.map(([name, items]) => (
        <section key={name} className="cx-sec">
          <h2>{t(name)}</h2>
          <div className="cx-grid">
            {items.map((e) => <AppItem key={e.id} e={e} desc busy={adding === e.id} onPick={pick} />)}
            {isCat(name, 'Nachrichten') && (tg || tel) && (
              <div className="cx-span">
                <div className="cx-own-list">
                  {tg && <TelegramCard s={s} focus={focus === 'telegram'} />}
                  {tel && <PhoneCard s={s} focus={focus === 'telefon'} />}
                </div>
                <QuietSection s={s} />
              </div>
            )}
          </div>
        </section>
      ))}

      {own && (
        <section className="cx-sec">
          <h2>{t('Eigene')}</h2>
          {custom ? <Custom done={(con) => { setCustom(false); setLinkedOpen(true); setOpen(con.id); }} cancel={() => setCustom(false)} />
            : (
              <div className="cx-grid">
                <div className="cx-item">
                  <span className="cx-glyph c-slate"><Icon n="plus" size={15} /></span>
                  <span className="cx-tt"><b>{t('MCP-Adresse')}</b><small>{t('Jeder Server, mit Token oder Anmeldung')}</small></span>
                  <button type="button" className="cx-connect" onClick={() => setCustom(true)}>{t('Eintragen')}</button>
                </div>
              </div>
            )}
        </section>
      )}

      {!featured.length && !groups.length && !own && !mailNew && !setup && <p className="mut cx-none">{n ? t('Nichts gefunden.') : t('Hier ist schon alles verbunden.')}</p>}
    </div>
  );
}

/** One catalog app: icon, name, and a connect button. Category rows also carry the short line. */
function AppItem({ e, desc, busy, onPick }: { e: CatalogT; desc?: boolean; busy: boolean; onPick: (e: CatalogT) => void }) {
  const [tone] = area(e.cat);
  const needs = e.auth === 'app' ? t('Braucht eine eigene OAuth-App.') : e.auth === 'fields' ? t('Braucht Zugangsdaten aus dem Entwicklerportal.') : e.auth === 'cookie' ? t('Anmeldung mit deinem LinkedIn-Konto (E-Mail-Code).') : '';
  return (
    <div className={'cx-item' + (e.soon ? ' soon' : '')}>
      <Glyph name={e.name} tone={tone} logo={e.logo ?? e.id} />
      <span className="cx-tt"><b>{e.name}</b>{desc && <small>{e.short}</small>}</span>
      <button type="button" className="cx-connect" disabled={!!e.soon || busy} aria-busy={busy || undefined} title={e.soon ? SOON : [e.does, needs].filter(Boolean).join('\n')} onClick={() => onPick(e)}>
        {e.soon ? t('Bald') : busy ? t('Verbinde…') : t('Verbinden')}
      </button>
    </div>
  );
}

/** Own OAuth app or access data for a catalog service, before the connection exists. */
function Setup({ entry, done, cancel }: { entry: CatalogT; done: (c: ConnectorT) => void; cancel: () => void }) {
  const redirect = `${location.origin}/api/oauth/callback`;
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    const con = await act(call<ConnectorT>('POST', '/connectors', entry.auth === 'fields' ? { catalogId: entry.id, fields: f } : { catalogId: entry.id, clientId: f.clientId, clientSecret: f.clientSecret }));
    setBusy(false);
    if (con) done(con);
  };
  return (
    <form className="cx-app" onSubmit={submit}>
      <p>{entry.note ?? (entry.auth === 'app' ? t('Dieser Dienst verlangt eine eigene OAuth-App.') : entry.does)}</p>
      {entry.auth === 'fields' && entry.fields ? (
        <>
          {entry.setup && <div className="cx-redirect"><a href={entry.setup} target="_blank" rel="noreferrer">{t('Entwicklerportal öffnen ↗')}</a></div>}
          <div className="cx-fields">
            {entry.fields.map((f) => <input key={f.key} name={f.key} type={f.secret ? 'password' : 'text'} autoComplete="off" required={!f.optional} placeholder={f.label + (f.optional ? ' ' + t('(optional)') : '')} aria-label={f.label} />)}
          </div>
        </>
      ) : (
        <>
          <div className="cx-redirect">
            <code>{redirect}</code>
            <button type="button" className="mini" title={t('Weiterleitungsadresse kopieren')} aria-label={t('Weiterleitungsadresse kopieren')} onClick={() => navigator.clipboard.writeText(redirect).then(() => toast(t('Adresse kopiert.')))}><Icon n="copy" size={14} /></button>
            {entry.setup && <a href={entry.setup} target="_blank" rel="noreferrer">{t('App anlegen ↗')}</a>}
          </div>
          <div className="cx-pair">
            <input name="clientId" required autoComplete="off" placeholder={t('Client-ID')} aria-label={t('Client-ID')} />
            <input name="clientSecret" type="password" autoComplete="off" placeholder={t('Client-Secret')} aria-label={t('Client-Secret')} />
          </div>
        </>
      )}
      <div className="actions"><button className="btn small" disabled={busy}>{entry.auth === 'fields' ? t('Einrichten') : t('Anmelden')}</button><button type="button" className="btn ghost small" onClick={cancel}>{t('Abbrechen')}</button></div>
    </form>
  );
}

function Custom({ done, cancel }: { done: (c: ConnectorT) => void; cancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    const con = await act(call<ConnectorT>('POST', '/connectors', { name: f.name, url: f.url, token: f.token, header: f.header, oauth: f.mode === 'oauth' }));
    setBusy(false);
    if (!con) return;
    done(con);
    if (con.status === 'login') await login(con);
  };
  return (
    <form className="card form cx-form" onSubmit={submit}>
      <label>{t('Name')}<input name="name" placeholder={t('z. B. CRM')} required autoFocus /></label>
      <label>{t('Adresse')}<input name="url" placeholder="https://…/mcp" required /></label>
      <label>{t('Token')}<input name="token" type="password" autoComplete="off" placeholder={t('optional')} /></label>
      <label title={t('Die meisten Server erwarten den Token als „Authorization: Bearer …“. Manche wollen einen eigenen Header, Composio zum Beispiel x-api-key.')}>{t('Header für den Token')}<input name="header" autoComplete="off" spellCheck={false} placeholder="Authorization: Bearer" /></label>
      <label className="wide cx-check"><input type="checkbox" name="mode" value="oauth" />{t('Ohne Token per OAuth anmelden')}</label>
      <div className="wide actions"><button className="btn small" disabled={busy}>{busy ? t('Lege an…') : t('Anlegen')}</button><button type="button" className="btn ghost small" onClick={cancel}>{t('Abbrechen')}</button></div>
    </form>
  );
}

/** One connection: status light, agents as figures, details on demand. */
function Row({ s, c, open, toggle }: { s: State; c: ConnectorT; open: boolean; toggle: () => void }) {
  const entry = s.catalog.find((e) => e.id === c.catalogId);
  const [sure, setSure] = useState(false);
  const [tokOpen, setTokOpen] = useState(false);
  const [tok, setTok] = useState('');
  const [hdr, setHdr] = useState(c.tokenHeader ?? '');
  const users = s.agents.filter((a) => a.connectors.includes(c.id));
  const redirect = `${location.origin}/api/oauth/callback`;
  /** Via Composio (server/composio.ts): login at the service, no token. */
  const composio = viaComposio(c, entry);
  const canLogin = c.auth === 'oauth' || c.auth === 'app' || composio;
  const native = !composio && (c.url ?? '').startsWith('native:');
  /** LinkedIn account: own panel with login, rules per action and waking on replies. */
  const li = entry?.native === 'linkedin-session';
  const mailbox = c.kind === 'imap';
  /** Gmail via Google login: a mailbox, but it logs in at Google instead of with a password. */
  const gmail = mailbox && c.mail?.oauth === 'google';
  const [mailEdit, setMailEdit] = useState(false);
  const [testing, setTesting] = useState(false);
  const test = async () => { setTesting(true); const r = await act(call('POST', `/connectors/${c.id}/test`)); setTesting(false); if (r) toast(t('Zugang funktioniert.')); };
  const ok = ready(c);
  const setAgent = (id: string, on: boolean) => {
    const a = s.agents.find((x) => x.id === id)!;
    act(call('PATCH', `/agents/${id}`, { connectors: on ? [...a.connectors, c.id] : a.connectors.filter((x) => x !== c.id) }));
  };
  const saveApp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const r = await act(call<ConnectorT>('PATCH', `/connectors/${c.id}`, { clientId: f.clientId, clientSecret: f.clientSecret }));
    if (r) await login(r);
  };
  const saveFields = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
    act(call('PATCH', `/connectors/${c.id}`, { fields })).then((r) => {
      if (!r) return;
      form.querySelectorAll<HTMLInputElement>('input[type=password]').forEach((i) => { i.value = ''; });
      toast(t('{name} ist eingerichtet. Gib die Verbindung jetzt einem Agenten frei.', { name: c.name }));
    });
  };
  const [removing, setRemoving] = useState(false);
  const remove = async () => {
    if (!sure) return setSure(true);
    setRemoving(true);
    const r = await act(call<{ warning?: string }>('DELETE', `/connectors/${c.id}`));
    setRemoving(false); setSure(false);
    if (r) toast(r.warning ?? t('{name} ist entfernt.', { name: c.name }));
  };
  const saveTok = (e: FormEvent) => { e.preventDefault(); if (tok.trim()) act(call('PATCH', `/connectors/${c.id}`, { token: tok, ...(c.catalogId ? {} : { header: hdr }) })).then((r) => r && (setTok(''), setTokOpen(false), toast(t('Token gespeichert.')))); };

  return (
    <div id={'cx-' + c.id} className={'cx-row' + (open ? ' open' : '')}>
      <div className="cx-line">
        <Glyph name={c.name} tone={area(entry?.cat)[0]} logo={entry?.logo ?? entry?.id} />
        <button className="grow cx-name" onClick={toggle} aria-expanded={open}>
          <b>{c.name}</b>
          {users.length
            ? <span className="cx-crew">{users.slice(0, 5).map((a) => <Bot key={a.id} color={a.color} seed={a.id} size={18} />)}<small>{users.length === 1 ? users[0].name : t('{n} Agenten', { n: users.length })}</small></span>
            : <small className="faint">{t('für keinen Agenten frei')}</small>}
        </button>
        <span className={'cx-light ' + (ok ? 'ok' : 'warn')}><i />{ok ? t('bereit') : li ? (c.status === 'login' ? t('angehalten') : t('nicht angemeldet')) : mailbox && !gmail ? t('Zugang prüfen') : c.status === 'app' && !composio ? t('App fehlt') : c.status === 'setup' ? t('Einrichtung fehlt') : t('Anmeldung nötig')}</span>
        {(c.status === 'login' || (composio && !ok)) && !li && (!mailbox || gmail) && <button className="btn small" onClick={() => login(c)}>{t('Anmelden')}</button>}
        <button className="mini cx-chev" title={t('Details')} aria-label={t('{name} Details', { name: c.name })} onClick={toggle}><Icon n="chev" size={15} /></button>
      </div>
      {open && (
        <div className="cx-more">
          <div className="chips">
            {s.agents.map((a) => {
              const on = a.connectors.includes(c.id);
              return <button key={a.id} className={'chip cx-agent' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setAgent(a.id, !on)}><Bot color={a.color} seed={a.id} size={18} />{a.name}</button>;
            })}
          </div>

          {c.auth === 'app' && !composio && (
            <form className="cx-app" onSubmit={saveApp}>
              <p>{entry?.note ?? t('Dieser Dienst verlangt eine eigene OAuth-App.')}</p>
              <div className="cx-redirect">
                <code>{redirect}</code>
                <button type="button" className="mini" title={t('Weiterleitungsadresse kopieren')} aria-label={t('Weiterleitungsadresse kopieren')} onClick={() => navigator.clipboard.writeText(redirect).then(() => toast(t('Adresse kopiert.')))}><Icon n="copy" size={14} /></button>
                {entry?.setup && <a href={entry.setup} target="_blank" rel="noreferrer">{t('App anlegen ↗')}</a>}
              </div>
              <div className="cx-pair">
                <input name="clientId" required autoComplete="off" placeholder={t('Client-ID')} aria-label={t('Client-ID')} />
                <input name="clientSecret" type="password" autoComplete="off" placeholder={t('Client-Secret')} aria-label={t('Client-Secret')} />
                <button className="btn small">{t('Anmelden')}</button>
              </div>
            </form>
          )}
          {c.auth === 'fields' && entry?.fields && (
            <form className="cx-app" onSubmit={saveFields}>
              <p>{entry.note}{entry.setup && <> <a href={entry.setup} target="_blank" rel="noreferrer">{t('Meta-App öffnen ↗')}</a></>}</p>
              <div className="cx-fields">
                {entry.fields.map((f) => f.secret
                  ? <input key={f.key} name={f.key} type="password" autoComplete="off" required={!c.hasToken && !f.optional} placeholder={c.hasToken ? t('{label} · gespeichert', { label: f.label }) : f.label} aria-label={f.label} />
                  : <input key={f.key} name={f.key} autoComplete="off" required={!f.optional} defaultValue={c.config?.[f.key] ?? ''} placeholder={f.label + (f.optional ? ' ' + t('(optional, für Vorlagen)') : '')} aria-label={f.label} />)}
                <button className="btn small">{ok ? t('Speichern') : t('Einrichten')}</button>
              </div>
            </form>
          )}
          {li && <LinkedInPanel s={s} c={c} />}
          {mailbox && mailEdit && <MailForm con={c} done={() => setMailEdit(false)} cancel={() => setMailEdit(false)} />}
          {entry?.note && !li && (c.auth !== 'app' || composio) && c.auth !== 'fields' && (!mailbox || gmail) && <p className="cx-hint">{entry.note}</p>}
          {c.error && !li && <p className="cx-hint bad">{c.error}</p>}

          {tokOpen && (
            <form className="keyrow flat" onSubmit={saveTok}>
              <input type="password" autoComplete="off" autoFocus value={tok} onChange={(e) => setTok(e.target.value)} placeholder={t('Token oder API-Key')} aria-label={t('Token')} />
              {!c.catalogId && <input className="cx-hdr" autoComplete="off" spellCheck={false} value={hdr} onChange={(e) => setHdr(e.target.value)} placeholder="Authorization: Bearer" aria-label={t('Header für den Token')} title={t('Leer lassen für Authorization: Bearer. Composio braucht x-api-key.')} />}
              <button className="btn small ghost" disabled={!tok.trim()}>{t('Speichern')}</button>
              <button type="button" className="btn small ghost" onClick={() => { setTokOpen(false); setTok(''); }}>{t('Abbrechen')}</button>
            </form>
          )}
          <div className="cx-foot">
            <code className="grow">{gmail ? t('{user} · Google-Login · sendet nach deinem Ja', { user: c.mail?.user }) : mailbox ? `${c.mail?.user} · ${c.mail?.host}${c.mail?.smtpHost ? ' · ' + t('sendet über {host}', { host: c.mail.smtpHost }) : ' · ' + t('nur lesen und Entwürfe')}` : li ? t('eingebaut · deine LinkedIn-Sitzung, ohne Drittanbieter') : native ? t('eingebaut · offizielle API') : composio ? t('{name} · Anmeldung über Composio', { name: c.account ?? entry?.name ?? c.name }) : c.url + (c.tokenHeader ? ' · ' + t('Token als {header}', { header: c.tokenHeader }) : '')}</code>
            {mailbox && <button className="btn ghost small" disabled={testing} onClick={test}>{testing ? t('Prüfe…') : t('Testen')}</button>}
            {mailbox && !gmail && !mailEdit && <button className="btn ghost small" onClick={() => setMailEdit(true)}><Icon n="key" size={13} />{t('Zugang ändern')}</button>}
            {!tokOpen && !native && !mailbox && !composio && <button className="btn ghost small" onClick={() => setTokOpen(true)}><Icon n="key" size={13} />{c.hasToken ? t('Neuer Token') : t('Token statt Login')}</button>}
            {ok && canLogin && !c.hasToken && <button className="btn ghost small" onClick={() => login(c)}>{t('Neu anmelden')}</button>}
            <button className={'btn small ' + (sure ? 'danger' : 'ghost')} disabled={removing} onBlur={() => setSure(false)} onClick={remove}>
              <Icon n="trash" size={13} />{removing ? t('Entferne…') : sure ? t('Wirklich?') : t('Entfernen')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const COMPOSIO_KEYS = 'https://platform.composio.dev/';
/** Composio: one free account, one key, and Gmail, Outlook, Slack and about 170 more become a one-click login.
 *  Shown above the catalog while Composio is missing; once connected (in the app) it shrinks to one line. A key from the
 *  server environment (shared server) is not shown here. */
function ComposioCard({ s }: { s: State }) {
  const st = s.settings.composio;
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  if (!st || st.source === 'env' || !canAdmin(s)) return null;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim() || busy) return;
    setBusy(true);
    act(call('PATCH', '/settings', { composioKey: key.trim() })).then((r) => { if (r) { setKey(''); setEdit(false); toast(t('Composio ist verbunden. Gmail, Slack und die anderen Dienste gehen jetzt mit einem Klick.')); } }).finally(() => setBusy(false));
  };
  const drop = () => { if (confirm(t('Composio trennen? Dienste, die darüber verbunden sind, funktionieren dann nicht mehr.'))) act(call('PATCH', '/settings', { composioKey: '' })).then((r) => r && toast(t('Composio ist getrennt.'))); };
  if (st.on && !edit) return (
    <div className="card cx-mine cx-composio on">
      <div className="cx-line">
        <Glyph name="Composio" tone="violet" logo="composio" />
        <span className="grow cx-name"><b>Composio</b><small className="faint">{t('Verbunden, Schlüssel {tail}. Darüber laufen die Ein-Klick-Anmeldungen.', { tail: st.tail ?? '' })}</small></span>
        <button className="btn ghost sm" onClick={() => setEdit(true)}>{t('Schlüssel ändern')}</button>
        <button className="btn ghost sm" onClick={drop}>{t('Trennen')}</button>
      </div>
    </div>
  );
  return (
    <form className="card cx-composio" onSubmit={save}>
      <div className="cx-composio-head">
        <Glyph name="Composio" tone="violet" logo="composio" />
        <div>
          <b>{t('Gmail, Outlook, Slack und 170 weitere mit einem Klick')}</b>
          <p className="faint">{t('Dafür verbindest du Plush einmal mit Composio. Das Konto ist kostenlos und gehört dir, Plush schickt nichts über uns.')}</p>
        </div>
      </div>
      <ol className="cx-composio-steps">
        <li>{t('Bei Composio kostenlos anmelden')} <a href={COMPOSIO_KEYS} target="_blank" rel="noopener">{t('composio.dev öffnen')}</a></li>
        <li>{t('Im Projekt unter Settings → API Keys einen Schlüssel erstellen und kopieren')}</li>
        <li>{t('Hier einfügen')}</li>
      </ol>
      <div className="cx-composio-row">
        <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="ak_…" autoComplete="off" spellCheck={false} aria-label={t('Composio-Schlüssel')} />
        <button className="btn dark" disabled={!key.trim() || busy} aria-busy={busy || undefined}>{busy ? t('Wird geprüft …') : t('Verbinden')}</button>
        {edit && <button type="button" className="btn ghost" onClick={() => { setEdit(false); setKey(''); }}>{t('Abbrechen')}</button>}
      </div>
      <p className="faint cx-composio-note">{t('Der Schlüssel bleibt auf deinem Server. Zugriffe auf die Dienste laufen über Composio (USA).')}</p>
    </form>
  );
}
