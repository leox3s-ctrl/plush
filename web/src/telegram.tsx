import { useEffect, useRef, useState, type FormEvent } from 'react';
import { call, ago, type State, type TgLinkT } from './api';
import { Icon } from './ui';
import { Select } from './select';
import { act, toast } from './bus';
import { AdminOnly, canAdmin } from './members';

type Invite = { bot: string; code: string; expiresAt: number };

const Plane = () => (
  <span className="cx-glyph tg-glyph" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M20.6 4.3 3.5 10.9c-1.2.5-1.1 1.1-.2 1.4l4.4 1.4 1.7 5.1c.2.6.4.8.9.8s.6-.2.9-.5l2.1-2 4.4 3.2c.8.5 1.4.2 1.6-.8l2.9-13.5c.3-1.2-.4-1.7-1.6-1.4ZM9.4 13.4l8.2-5.2c.4-.2.7-.1.4.2l-6.8 6.1-.3 3Z" /></svg>
  </span>
);

/** Chat über Telegram: one bot, linked people write to it, an agent answers. Lives on the Verbindungen page. */
export function TelegramCard({ s }: { s: State }) {
  const st = s.settings;
  const chat = st.telegramChat ?? { on: false, links: [] };
  const has = !!st.hasTelegramToken;
  const live = has && chat.on;
  /** Ein anderes Teamwerk (oder Programm) fragt denselben Bot ab und bekommt die Nachrichten. */
  const clash = live && !!st.telegramConflict;
  const [open, setOpen] = useState(false);
  const [tok, setTok] = useState('');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);
  const count = chat.links.length;
  const seen = useRef(count);
  useEffect(() => {
    if (count > seen.current && invite) { const n = [...chat.links].sort((a, b) => b.linkedAt - a.linkedAt)[0]; toast(`${n?.name ?? 'Jemand'} ist per Telegram verbunden.`); setInvite(null); }
    seen.current = count;
  }, [count]);
  const free = s.settings.mode === 'full' || s.agents.some((a) => a.mode === 'full');
  const admin = canAdmin(s);
  const copyCode = (t: string) => (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(() => toast('Befehl kopiert.'), () => toast('Kopieren hat nicht geklappt. Markier den Befehl und kopier ihn selbst.'));

  const saveTok = (e: FormEvent) => {
    e.preventDefault();
    if (tok.trim()) act(call('PATCH', '/settings', { telegramToken: tok.trim() })).then((r) => { if (r) { setTok(''); toast('Bot-Token gespeichert.'); } });
  };
  const toggle = () => act(call<{ telegramChat?: { on: boolean } }>('PATCH', '/settings', { telegramChat: { on: !chat.on } })).then((r) => {
    // An older server ignores the field and answers without it.
    if (r && r.telegramChat?.on !== !chat.on) toast('Der Server kennt den Telegram-Chat noch nicht. Starte Teamwerk neu.');
  });
  const makeLink = () => { setBusy(true); act(call<Invite>('POST', '/telegram/link')).then((r) => r && setInvite(r)).finally(() => setBusy(false)); };

  return (
    <section className="card cx-mine tg-card">
      <div className={'cx-row' + (open ? ' open' : '')}>
        <div className="cx-line">
          <Plane />
          <button className="grow cx-name" onClick={() => setOpen(!open)} aria-expanded={open}>
            <b>Telegram</b>
            <small className="faint">{live ? (count ? `${count} ${count === 1 ? 'Person' : 'Personen'} verbunden` : 'Noch niemand verbunden') : 'Mit deinem Team per Telegram schreiben'}</small>
          </button>
          <span className={'cx-light ' + (clash ? 'warn' : live ? 'ok' : has ? '' : 'warn')}><i />{clash ? 'Konflikt' : live ? 'bereit' : has ? 'aus' : 'Bot fehlt'}</span>
          <button className="tg-onoff" role="switch" aria-checked={chat.on} aria-label="Chat über Telegram"
            title={!admin ? 'Nur Admins können das ändern.' : has ? (chat.on ? 'Chat über Telegram ausschalten' : 'Chat über Telegram einschalten') : 'Erst den Bot-Token eintragen'}
            disabled={!admin} onClick={() => (has ? toggle() : setOpen(true))}>
            <i className={'switch sm' + (chat.on ? ' on' : '')} />
          </button>
          <button className="mini cx-chev" title="Details" aria-label="Telegram Details" onClick={() => setOpen(!open)}><Icon n="chev" size={15} /></button>
        </div>
        {clash && (
          <p className="hint tg-clash" role="alert">
            <b>Ein anderes Programm benutzt diesen Bot.</b> Telegram gibt jede Nachricht nur einem davon, „Starten“ und Antworten landen dann womöglich dort statt hier.
            Meist ist es ein zweites Teamwerk mit demselben Bot-Token, etwa lokal auf deinem Rechner. Stopp es oder gib ihm einen eigenen Bot (bei <code>@BotFather</code> mit <code>/newbot</code>).
            {st.telegramConflict ? <small className="faint"> Erkannt {ago(st.telegramConflict)}</small> : null}
          </p>
        )}
        {open && (
          <div className="cx-more tg-more">
            <AdminOnly s={s} what="den Telegram-Chat" />
            {admin && <div className="tg-step">
              <b>Bot</b>
              <small>Leg in Telegram bei <code>@BotFather</code> mit <code>/newbot</code> einen Bot an und trag den Token hier ein. Derselbe Bot schickt auch Freigaben aufs Handy.</small>
              <form className="tg-row" onSubmit={saveTok}>
                <input type="password" autoComplete="off" value={tok} onChange={(e) => setTok(e.target.value)} placeholder={has ? `Gespeichert ${st.telegramTokenTail ?? ''}` : 'Bot-Token, z. B. 123456:ABC…'} aria-label="Telegram-Bot-Token" />
                <button className="btn small ghost" disabled={!tok.trim()}>Speichern</button>
              </form>
            </div>}

            {count > 0 && (
              <ul className="tg-people">
                {chat.links.map((l) => <Person key={l.chatId} s={s} l={l} admin={admin} />)}
              </ul>
            )}

            {live && admin && (invite ? (
              <div className="tg-invite">
                <p>Die Person sucht in Telegram den Bot <b>@{invite.bot}</b> und schickt ihm genau diese Nachricht. Gilt bis {new Date(invite.expiresAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr und nur einmal.</p>
                <div className="cx-redirect tg-code">
                  <code>/start {invite.code}</code>
                  <button type="button" className="mini" title="Befehl kopieren" aria-label="Befehl kopieren" onClick={() => copyCode(`/start ${invite.code}`)}><Icon n="copy" size={14} /></button>
                </div>
                <button type="button" className="btn ghost small" disabled={busy} onClick={makeLink}>{busy ? 'Erzeugt …' : 'Neuen Code erzeugen'}</button>
              </div>
            ) : (
              <button className="btn small tg-add" disabled={busy} onClick={makeLink}><Icon n="plus" size={13} />{busy ? 'Erzeugt …' : 'Person verbinden'}</button>
            ))}

            <p className="cx-hint">Nur verbundene Personen können dem Bot schreiben, alle anderen werden abgewiesen. Fragen der Agenten beantwortet man direkt im Chat. Was ein Ja braucht, entscheidest du weiter in der Inbox{st.notify?.telegram ? ' oder per Telegram-Freigabe' : ''}.</p>
            {live && free && <p className="cx-hint bad">Freiraum steht bei mindestens einem Agenten auf „Freie Hand“: Der handelt auch nach außen ohne Ja, also auch auf Wunsch einer verbundenen Person.</p>}
          </div>
        )}
      </div>
    </section>
  );
}

function Person({ s, l, admin }: { s: State; l: TgLinkT; admin: boolean }) {
  const [sure, setSure] = useState(false);
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  const value = s.agents.some((a) => a.id === l.agentId) ? l.agentId : chief?.id ?? '';
  return (
    <li className="tg-person">
      <span className="tg-ava" aria-hidden="true"><Icon n="user" size={14} /></span>
      <span className="grow tg-who"><b>{l.name}</b><small className="faint">{l.username ? `@${l.username} · ` : ''}{l.lastAt ? `zuletzt ${ago(l.lastAt)}` : `verbunden ${ago(l.linkedAt)}`}</small></span>
      <span className="tg-agent"><small className="faint">schreibt mit</small>
        {admin ? <Select variant="bare" label={`Agent für ${l.name}`} value={value} options={s.agents.map((a) => ({ value: a.id, label: a.name }))}
          onChange={(v) => act(call('PATCH', `/telegram/links/${encodeURIComponent(l.chatId)}`, { agentId: v }))} />
          : <b>{s.agents.find((a) => a.id === value)?.name ?? 'Agent'}</b>}
      </span>
      {admin && <button className={'btn small ' + (sure ? 'danger' : 'ghost')} onBlur={() => setSure(false)}
        onClick={() => (sure ? act(call('DELETE', `/telegram/links/${encodeURIComponent(l.chatId)}`)).then((r) => r && toast(`${l.name} getrennt.`)) : setSure(true))}>
        {sure ? 'Wirklich?' : 'Trennen'}
      </button>}
    </li>
  );
}
