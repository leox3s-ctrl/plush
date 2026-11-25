import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { call, type State, type ConnectorT, type CatalogT } from './api';
import { Bot, Icon } from './ui';
import { act, toast } from './bus';
import { TelegramCard } from './telegram';
import { MailForm } from './mailbox';
import { LinkedInPanel } from './linkedin';
import './connections.css';

const AUD = [['all', 'Alle'], ['business', 'Unternehmen'], ['creator', 'Creator'], ['life', 'Alltag']] as const;
/** Each area gets one colour and one icon, so the catalog reads as sections instead of a rainbow. */
const AREA: Record<string, [string, string]> = {
  'Büro & Kalender': ['sky', 'inbox'], 'Nachrichten': ['mint', 'chat'], 'Kunden & Vertrieb': ['teal', 'user'], 'Recruiting': ['mint', 'user'], 'Finanzen & Verträge': ['amber', 'tag'],
  'Aufgaben & Projekte': ['violet', 'check'], 'Marketing & Newsletter': ['ember', 'send'], 'Social Media': ['rose', 'bell'],
  'Design & Video': ['violet', 'spark'], 'Website & Shop': ['teal', 'globe'], 'Meetings': ['sky', 'mic'],
  'Automatisierung': ['ember', 'shuffle'], 'Reisen & Alltag': ['teal', 'sun'], 'Gesundheit & Sport': ['lime', 'clock'],
};
const area = (cat?: string) => AREA[cat ?? ''] ?? ['slate', 'plug'];
const initials = (n: string) => n.replace(/[^A-Za-zÄÖÜäöü0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || n.slice(0, 2);
/** The service's own app icon (web/public/logos, fetched once and stored locally): PNG, else SVG (Composio logos), else initials. */
const LOGO_EXT = ['png', 'svg'];
export function Glyph({ name, tone, logo }: { name: string; tone: string; logo?: string }) {
  const [tries, setTries] = useState(0);
  if (logo && tries < LOGO_EXT.length) return <span className="cx-glyph logo" aria-hidden="true"><img key={tries} src={`/logos/${logo}.${LOGO_EXT[tries]}`} alt="" loading="lazy" decoding="async" onError={() => setTries((t) => t + 1)} /></span>;
  return <span className={`cx-glyph c-${tone}`} aria-hidden="true">{initials(name)}</span>;
}
const ready = (c: ConnectorT) => (c.status ?? 'ready') === 'ready';
/** Google tiles while the server has no Google client: same wording as GOOGLE_SOON in server/google.ts. */
const SOON = 'Die Anmeldung mit Google ist hier noch nicht freigeschaltet. Bis dahin klappt Gmail über „E-Mail-Postfach“ mit einem App-Passwort.';

/** Opens the service's login in a popup. The popup is opened synchronously so blockers let it through. */
export async function popup(getUrl: () => Promise<{ url: string }>) {
  const w = window.open('', 'tw-oauth', 'width=560,height=760');
  try {
    const { url } = await getUrl();
    if (w) w.location.href = url; else location.href = url;
  } catch (e: any) { w?.close(); toast(e.message); }
}
export const login = (con: ConnectorT) => popup(() => call<{ url: string }>('POST', `/connectors/${con.id}/login`));

export function Connections({ s }: { s: State }) {
  const [q, setQ] = useState('');
  const [aud, setAud] = useState<(typeof AUD)[number][0]>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  /** Catalog entry of the mailbox being added (imap), or null. */
  const [mailNew, setMailNew] = useState<CatalogT | null>(null);
  useEffect(() => {
    const f = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.type === 'teamwerk-oauth' && e.data.ok) toast('Verbunden. Gib die Verbindung jetzt einem Agenten frei.'); };
    addEventListener('message', f); return () => removeEventListener('message', f);
  }, []);

  const mine = new Set(s.connectors.map((c) => c.catalogId).filter(Boolean));
  const waiting = s.connectors.filter((c) => !ready(c)).length;
  const n = q.trim().toLowerCase();
  /** Connected services: the ones that still need something from you come first. */
  const connected = useMemo(() => s.connectors
    .filter((c) => !n || c.name.toLowerCase().includes(n))
    .sort((a, b) => Number(ready(a)) - Number(ready(b))), [s.connectors, n]);
  /** The catalog only offers what is not connected yet; connected services live in the list above. */
  const list = useMemo(() => s.catalog.filter((e) => (!mine.has(e.id) || e.auth === 'mailbox' || e.auth === 'google' || e.auth === 'composio') // any number of mailboxes
    && (aud === 'all' || e.for.includes(aud))
    && (!n || `${e.name} ${e.short} ${e.does} ${e.cat}`.toLowerCase().includes(n))), [s.catalog, s.connectors, n, aud]);
  const groups = s.categories.map((c) => [c, list.filter((e) => e.cat === c)] as const).filter(([, l]) => l.length);

  const pick = async (e: CatalogT) => {
    // Gmail per Google-Login: straight to Google; the connection appears once the login worked.
    if (e.auth === 'google' || e.auth === 'composio') return popup(() => call<{ url: string }>('POST', '/connectors', { catalogId: e.id }));
    if (e.auth === 'mailbox') { setMailNew(e); setTimeout(() => document.getElementById('cx-mailnew')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30); return; }
    const con = await act(call<ConnectorT>('POST', '/connectors', { catalogId: e.id }));
    if (!con) return;
    setOpen(con.id);
    if (con.status === 'login') await login(con);
    else if (con.status === 'app' || con.status === 'setup') scrollTo({ top: 0, behavior: 'smooth' });
    else toast(`${e.name} ist verbunden.`);
  };

  return (
    <div className="page cx">
      <header className="title">
        <div className="grow"><h1>Verbindungen</h1><p>Deine Agenten arbeiten direkt in deinen Tools.</p></div>
        <label className="cx-search"><Icon n="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Dienst suchen" aria-label="Dienst suchen" /></label>
      </header>

      {connected.length > 0 && (
        <section className="cx-block">
          <div className="cx-sh">
            <h2>Verbunden<small>{s.connectors.length}</small></h2>
            <span className={'cx-sh-note ' + (waiting ? 'warn' : 'ok')}>{waiting ? `${waiting} ${waiting === 1 ? 'braucht' : 'brauchen'} noch Einrichtung` : 'alle bereit'}</span>
          </div>
          <div className="card cx-mine">
            {connected.map((c) => <Row key={c.id} s={s} c={c} open={open === c.id} toggle={() => setOpen(open === c.id ? null : c.id)} />)}
          </div>
        </section>
      )}

      <section className="cx-block">
        <div className="cx-sh">
          <h2>Hinzufügen<small>{list.length}</small></h2>
          <div className="cx-seg" role="radiogroup" aria-label="Für wen">
            {AUD.map(([id, label]) => <button key={id} role="radio" aria-checked={aud === id} className={aud === id ? 'on' : ''} onClick={() => setAud(id)}>{label}</button>)}
          </div>
        </div>

        {mailNew && (
          <section className="cx-group" id="cx-mailnew">
            <h3 className="cx-gh"><span className="cx-ghic c-sky"><Icon n="inbox" size={13} /></span>E-Mail-Postfach verbinden</h3>
            <MailForm key={mailNew.id} entry={mailNew} done={(con) => { setMailNew(null); setOpen(con.id); scrollTo({ top: 0, behavior: 'smooth' }); }} cancel={() => setMailNew(null)} />
          </section>
        )}

        {(!n || 'telegram chat bot messenger handy'.includes(n)) && (
          <section className="cx-group">
            <h3 className="cx-gh"><span className="cx-ghic c-sky"><Icon n="chat" size={13} /></span>Chat-Kanäle</h3>
            <TelegramCard s={s} />
          </section>
        )}

        {groups.map(([cat, items]) => {
          const [tone, icon] = area(cat);
          return (
            <section key={cat} className="cx-group">
              <h3 className="cx-gh"><span className={`cx-ghic c-${tone}`}><Icon n={icon} size={13} /></span>{cat}<small>{items.length}</small></h3>
              <div className="cx-grid">
                {items.map((e, i) => (
                  e.soon ? (
                    <div key={e.id} className={`cx-tile c-${tone} soon`} style={{ '--i': Math.min(i, 8) } as any} aria-disabled="true" title={`${e.does}\n${SOON}`}>
                      <Glyph name={e.name} tone={tone} logo={e.logo ?? e.id} />
                      <span className="cx-tt"><b>{e.name}</b><small>{e.short}</small></span>
                      <span className="cx-soon">Bald verfügbar</span>
                    </div>
                  ) : (
                  <button key={e.id} className={`cx-tile c-${tone}`} style={{ '--i': Math.min(i, 8) } as any} onClick={() => pick(e)}
                    title={e.does + (e.auth === 'app' ? '\nBraucht eine eigene OAuth-App.' : e.auth === 'fields' ? '\nBraucht Zugangsdaten aus dem Entwicklerportal.' : e.auth === 'cookie' ? '\nAnmeldung mit deinem LinkedIn-Konto (E-Mail-Code).' : '')}>
                    <Glyph name={e.name} tone={tone} logo={e.logo ?? e.id} />
                    <span className="cx-tt"><b>{e.name}{(e.auth === 'app' || e.auth === 'fields') && <i className="cx-key" aria-label="braucht eigene App"><Icon n="key" size={11} /></i>}</b><small>{e.short}</small></span>
                    <span className="cx-go"><Icon n="plus" size={14} /></span>
                  </button>
                  )
                ))}
              </div>
            </section>
          );
        })}
        {!groups.length && <p className="mut cx-none">{n ? 'Nichts gefunden. Probier Zapier oder trag unten eine eigene Adresse ein.' : 'Alles aus dieser Auswahl ist schon verbunden.'}</p>}
      </section>

      <section className="cx-group">
        <h2 className="cx-gh"><span className="cx-ghic c-slate"><Icon n="term" size={13} /></span>Eigene</h2>
        {custom ? <Custom done={(con) => { setCustom(false); setOpen(con.id); scrollTo({ top: 0, behavior: 'smooth' }); }} cancel={() => setCustom(false)} />
          : <button className="cx-tile cx-own" onClick={() => setCustom(true)}><span className="cx-glyph c-slate"><Icon n="plus" size={15} /></span><span className="cx-tt"><b>MCP-Adresse eintragen</b><small>Jeder Server, mit Token oder Anmeldung</small></span></button>}
      </section>
    </div>
  );
}

function Custom({ done, cancel }: { done: (c: ConnectorT) => void; cancel: () => void }) {
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const con = await act(call<ConnectorT>('POST', '/connectors', { name: f.name, url: f.url, token: f.token, header: f.header, oauth: f.mode === 'oauth' }));
    if (!con) return;
    done(con);
    if (con.status === 'login') await login(con);
  };
  return (
    <form className="card form cx-form" onSubmit={submit}>
      <label>Name<input name="name" placeholder="z. B. CRM" required autoFocus /></label>
      <label>Adresse<input name="url" placeholder="https://…/mcp" required /></label>
      <label>Token<input name="token" type="password" autoComplete="off" placeholder="optional" /></label>
      <label title="Die meisten Server erwarten den Token als „Authorization: Bearer …“. Manche wollen einen eigenen Header, Composio zum Beispiel x-api-key.">Header für den Token<input name="header" autoComplete="off" spellCheck={false} placeholder="Authorization: Bearer" /></label>
      <label className="wide cx-check"><input type="checkbox" name="mode" value="oauth" />Ohne Token per OAuth anmelden</label>
      <div className="wide actions"><button className="btn small">Anlegen</button><button type="button" className="btn ghost small" onClick={cancel}>Abbrechen</button></div>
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
  /** Über Composio (server/composio.ts): Anmeldung beim Dienst, kein Token. */
  const composio = c.auth === 'composio';
  const canLogin = c.auth === 'oauth' || c.auth === 'app' || composio;
  const native = !composio && (c.url ?? '').startsWith('native:');
  /** LinkedIn-Konto: own panel with login, rules per action and waking on replies. */
  const li = entry?.native === 'linkedin-session';
  const mailbox = c.kind === 'imap';
  /** Gmail per Google-Login: a mailbox, but it logs in at Google instead of with a password. */
  const gmail = mailbox && c.mail?.oauth === 'google';
  const [mailEdit, setMailEdit] = useState(false);
  const [testing, setTesting] = useState(false);
  const test = async () => { setTesting(true); const r = await act(call('POST', `/connectors/${c.id}/test`)); setTesting(false); if (r) toast('Zugang funktioniert.'); };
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
      toast(`${c.name} ist eingerichtet. Gib die Verbindung jetzt einem Agenten frei.`);
    });
  };
  const saveTok = (e: FormEvent) => { e.preventDefault(); if (tok.trim()) act(call('PATCH', `/connectors/${c.id}`, { token: tok, ...(c.catalogId ? {} : { header: hdr }) })).then((r) => r && (setTok(''), setTokOpen(false), toast('Token gespeichert.'))); };

  return (
    <div className={'cx-row' + (open ? ' open' : '')}>
      <div className="cx-line">
        <Glyph name={c.name} tone={area(entry?.cat)[0]} logo={entry?.logo ?? entry?.id} />
        <button className="grow cx-name" onClick={toggle} aria-expanded={open}>
          <b>{c.name}</b>
          {users.length
            ? <span className="cx-crew">{users.slice(0, 5).map((a) => <Bot key={a.id} color={a.color} seed={a.id} size={18} />)}<small>{users.length === 1 ? users[0].name : `${users.length} Agenten`}</small></span>
            : <small className="faint">für keinen Agenten frei</small>}
        </button>
        <span className={'cx-light ' + (ok ? 'ok' : 'warn')}><i />{ok ? 'bereit' : li ? (c.status === 'login' ? 'angehalten' : 'nicht angemeldet') : mailbox && !gmail ? 'Zugang prüfen' : c.status === 'app' ? 'App fehlt' : c.status === 'setup' ? 'Einrichtung' : 'Anmeldung'}</span>
        {c.status === 'login' && !li && (!mailbox || gmail) && <button className="btn small" onClick={() => login(c)}>Anmelden</button>}
        <button className="mini cx-chev" title="Details" aria-label={`${c.name} Details`} onClick={toggle}><Icon n="chev" size={15} /></button>
      </div>
      {open && (
        <div className="cx-more">
          <div className="chips">
            {s.agents.map((a) => {
              const on = a.connectors.includes(c.id);
              return <button key={a.id} className={'chip cx-agent' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setAgent(a.id, !on)}><Bot color={a.color} seed={a.id} size={18} />{a.name}</button>;
            })}
          </div>

          {c.auth === 'app' && (
            <form className="cx-app" onSubmit={saveApp}>
              <p>{entry?.note ?? 'Dieser Dienst verlangt eine eigene OAuth-App.'}</p>
              <div className="cx-redirect">
                <code>{redirect}</code>
                <button type="button" className="mini" title="Weiterleitungsadresse kopieren" aria-label="Weiterleitungsadresse kopieren" onClick={() => navigator.clipboard.writeText(redirect).then(() => toast('Adresse kopiert.'))}><Icon n="copy" size={14} /></button>
                {entry?.setup && <a href={entry.setup} target="_blank" rel="noreferrer">App anlegen ↗</a>}
              </div>
              <div className="cx-pair">
                <input name="clientId" required autoComplete="off" placeholder="Client-ID" aria-label="Client-ID" />
                <input name="clientSecret" type="password" autoComplete="off" placeholder="Client-Secret" aria-label="Client-Secret" />
                <button className="btn small">Anmelden</button>
              </div>
            </form>
          )}
          {c.auth === 'fields' && entry?.fields && (
            <form className="cx-app" onSubmit={saveFields}>
              <p>{entry.note}{entry.setup && <> <a href={entry.setup} target="_blank" rel="noreferrer">Meta-App öffnen ↗</a></>}</p>
              <div className="cx-fields">
                {entry.fields.map((f) => f.secret
                  ? <input key={f.key} name={f.key} type="password" autoComplete="off" required={!c.hasToken && !f.optional} placeholder={c.hasToken ? `${f.label} · gespeichert` : f.label} aria-label={f.label} />
                  : <input key={f.key} name={f.key} autoComplete="off" required={!f.optional} defaultValue={c.config?.[f.key] ?? ''} placeholder={f.label + (f.optional ? ' (optional, für Vorlagen)' : '')} aria-label={f.label} />)}
                <button className="btn small">{ok ? 'Speichern' : 'Einrichten'}</button>
              </div>
            </form>
          )}
          {li && <LinkedInPanel s={s} c={c} />}
          {mailbox && mailEdit && <MailForm con={c} done={() => setMailEdit(false)} cancel={() => setMailEdit(false)} />}
          {entry?.note && !li && c.auth !== 'app' && c.auth !== 'fields' && (!mailbox || gmail) && <p className="cx-hint">{entry.note}</p>}
          {c.error && !li && <p className="cx-hint bad">{c.error}</p>}

          {tokOpen && (
            <form className="keyrow flat" onSubmit={saveTok}>
              <input type="password" autoComplete="off" autoFocus value={tok} onChange={(e) => setTok(e.target.value)} placeholder="Token oder API-Key" aria-label="Token" />
              {!c.catalogId && <input className="cx-hdr" autoComplete="off" spellCheck={false} value={hdr} onChange={(e) => setHdr(e.target.value)} placeholder="Authorization: Bearer" aria-label="Header für den Token" title="Leer lassen für Authorization: Bearer. Composio braucht x-api-key." />}
              <button className="btn small ghost" disabled={!tok.trim()}>Speichern</button>
            </form>
          )}
          <div className="cx-foot">
            <code className="grow">{gmail ? `${c.mail?.user} · Google-Login · sendet nach deinem Ja` : mailbox ? `${c.mail?.user} · ${c.mail?.host}${c.mail?.smtpHost ? ` · sendet über ${c.mail.smtpHost}` : ' · nur lesen und Entwürfe'}` : li ? 'eingebaut · deine LinkedIn-Sitzung, ohne Drittanbieter' : native ? 'eingebaut · offizielle API' : composio ? `${c.account ?? entry?.name ?? c.name} · Anmeldung über Composio` : c.url + (c.tokenHeader ? ` · Token als ${c.tokenHeader}` : '')}</code>
            {mailbox && <button className="btn ghost small" disabled={testing} onClick={test}>{testing ? 'Prüfe…' : 'Testen'}</button>}
            {mailbox && !gmail && !mailEdit && <button className="btn ghost small" onClick={() => setMailEdit(true)}><Icon n="key" size={13} />Zugang ändern</button>}
            {!tokOpen && !native && !mailbox && !composio && <button className="btn ghost small" onClick={() => setTokOpen(true)}><Icon n="key" size={13} />{c.hasToken ? 'Neuer Token' : 'Token statt Login'}</button>}
            {ok && canLogin && !c.hasToken && <button className="btn ghost small" onClick={() => login(c)}>Neu anmelden</button>}
            <button className={'btn small ' + (sure ? 'danger' : 'ghost')} onBlur={() => setSure(false)} onClick={() => (sure ? act(call<{ warning?: string }>('DELETE', `/connectors/${c.id}`)).then((r) => r?.warning && toast(r.warning)) : setSure(true))}>
              <Icon n="trash" size={13} />{sure ? 'Wirklich?' : 'Entfernen'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
