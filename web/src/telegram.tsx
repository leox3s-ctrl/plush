import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { call, ago, type State, type TgLinkT } from './api';
import { Icon } from './ui';
import { Select } from './select';
import { act, go, toast } from './bus';
import { AdminOnly, canAdmin } from './members';
import { t, tn, locale } from './i18n';

/** Übersetzter Satz mit Auszeichnung: {name} im Text wird durch parts.name ersetzt. */
const rich = (s: string, parts: Record<string, ReactNode>) => s.split(/\{(\w+)\}/).map((x, k) => (k % 2 ? <Fragment key={k}>{parts[x]}</Fragment> : x));
const BOTFATHER = { bf: <code>@BotFather</code>, nb: <code>/newbot</code> };

type Invite = { bot: string; code: string; expiresAt: number };

const Plane = () => (
  <span className="cx-glyph logo tg-glyph" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M20.6 4.3 3.5 10.9c-1.2.5-1.1 1.1-.2 1.4l4.4 1.4 1.7 5.1c.2.6.4.8.9.8s.6-.2.9-.5l2.1-2 4.4 3.2c.8.5 1.4.2 1.6-.8l2.9-13.5c.3-1.2-.4-1.7-1.6-1.4ZM9.4 13.4l8.2-5.2c.4-.2.7-.1.4.2l-6.8 6.1-.3 3Z" /></svg>
  </span>
);

/** Chat über Telegram: one bot, linked people write to it, an agent answers. Lives on the Verbindungen page.
 *  Also holds the setup for approvals by Telegram (your chat); the on/off rule stays under Einstellungen → Benachrichtigungen. */
export function TelegramCard({ s, focus }: { s: State; focus?: boolean }) {
  const st = s.settings;
  const chat = st.telegramChat ?? { on: false, links: [] };
  const has = !!st.hasTelegramToken;
  const live = has && chat.on;
  /** Ein anderes Plush (oder Programm) fragt denselben Bot ab und bekommt die Nachrichten. */
  const clash = live && !!st.telegramConflict;
  const [open, setOpen] = useState(!!focus);
  useEffect(() => { if (focus) setOpen(true); }, [focus]);
  const [tok, setTok] = useState('');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);
  const count = chat.links.length;
  const seen = useRef(count);
  useEffect(() => {
    if (count > seen.current && invite) { const n = [...chat.links].sort((a, b) => b.linkedAt - a.linkedAt)[0]; toast(n?.name ? t('{name} ist per Telegram verbunden.', { name: n.name }) : t('Jemand ist per Telegram verbunden.')); setInvite(null); }
    seen.current = count;
  }, [count]);
  const free = s.settings.mode === 'full' || s.agents.some((a) => a.mode === 'full');
  const admin = canAdmin(s);
  const copyCode = (text: string) => (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast(t('Befehl kopiert.')), () => toast(t('Kopieren hat nicht geklappt. Markier den Befehl und kopier ihn selbst.')));

  const saveTok = (e: FormEvent) => {
    e.preventDefault();
    if (tok.trim()) act(call('PATCH', '/settings', { telegramToken: tok.trim() })).then((r) => { if (r) { setTok(''); toast(t('Bot-Token gespeichert.')); } });
  };
  const toggle = () => act(call<{ telegramChat?: { on: boolean } }>('PATCH', '/settings', { telegramChat: { on: !chat.on } })).then((r) => {
    // An older server ignores the field and answers without it.
    if (r && r.telegramChat?.on !== !chat.on) toast(t('Der Server kennt den Telegram-Chat noch nicht. Starte Plush neu.'));
  });
  const makeLink = () => { setBusy(true); act(call<Invite>('POST', '/telegram/link')).then((r) => r && setInvite(r)).finally(() => setBusy(false)); };

  return (
    <section id="cx-telegram" className="card cx-mine tg-card">
      <div className={'cx-row' + (open ? ' open' : '')}>
        <div className="cx-line">
          <Plane />
          <button className="grow cx-name" onClick={() => setOpen(!open)} aria-expanded={open}>
            <b>Telegram</b>
            <small className="faint">{live ? (count ? tn(count, '{n} Person verbunden', '{n} Personen verbunden') : t('Noch niemand verbunden')) : t('Mit deinem Team per Telegram schreiben')}</small>
          </button>
          <span className={'cx-light ' + (clash ? 'warn' : live ? 'ok' : has ? '' : 'warn')}><i />{clash ? t('Konflikt') : live ? t('bereit') : has ? t('aus') : t('Bot fehlt')}</span>
          <button className="tg-onoff" role="switch" aria-checked={chat.on} aria-label={t('Chat über Telegram')}
            title={!admin ? t('Nur Admins können das ändern.') : has ? (chat.on ? t('Chat über Telegram ausschalten') : t('Chat über Telegram einschalten')) : t('Erst den Bot-Token eintragen')}
            disabled={!admin} onClick={() => (has ? toggle() : setOpen(true))}>
            <i className={'switch sm' + (chat.on ? ' on' : '')} />
          </button>
          <button className="mini cx-chev" title={t('Details')} aria-label={t('Telegram Details')} onClick={() => setOpen(!open)}><Icon n="chev" size={15} /></button>
        </div>
        {clash && (
          <p className="hint tg-clash" role="alert">
            <b>{t('Ein anderes Programm benutzt diesen Bot.')}</b> {t('Telegram gibt jede Nachricht nur einem davon, „Starten“ und Antworten landen dann womöglich dort statt hier.')}
            {' '}{rich(t('Meist ist es ein zweites Plush mit demselben Bot-Token, etwa lokal auf deinem Rechner. Stopp es oder gib ihm einen eigenen Bot (bei {bf} mit {nb}).'), BOTFATHER)}
            {st.telegramConflict ? <small className="faint"> {t('Erkannt {when}', { when: ago(st.telegramConflict) })}</small> : null}
          </p>
        )}
        {open && (
          <div className="cx-more tg-more">
            <AdminOnly s={s} what="den Telegram-Chat" />
            {admin && <div className="tg-step">
              <b>{t('Bot')}</b>
              <small>{rich(t('Leg in Telegram bei {bf} mit {nb} einen Bot an und trag den Token hier ein. Derselbe Bot schickt dir auf Wunsch auch Freigaben aufs Handy.'), BOTFATHER)}</small>
              <form className="tg-row" onSubmit={saveTok}>
                <input type="password" autoComplete="off" value={tok} onChange={(e) => setTok(e.target.value)} placeholder={has ? t('Gespeichert {tail}', { tail: st.telegramTokenTail ?? '' }) : t('Bot-Token, z. B. 123456:ABC…')} aria-label={t('Telegram-Bot-Token')} />
                <button className="btn small ghost" disabled={!tok.trim()}>{t('Speichern')}</button>
              </form>
            </div>}

            {admin && <ApprovalChat s={s} />}

            {count > 0 && (
              <ul className="tg-people">
                {chat.links.map((l) => <Person key={l.chatId} s={s} l={l} admin={admin} />)}
              </ul>
            )}

            {live && admin && (invite ? (
              <div className="tg-invite">
                <p>{rich(t('Die Person sucht in Telegram den Bot {bot} und schickt ihm genau diese Nachricht. Gilt bis {time} Uhr und nur einmal.'), { bot: <b>@{invite.bot}</b>, time: new Date(invite.expiresAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })}</p>
                <div className="cx-redirect tg-code">
                  <code>/start {invite.code}</code>
                  <button type="button" className="mini" title={t('Befehl kopieren')} aria-label={t('Befehl kopieren')} onClick={() => copyCode(`/start ${invite.code}`)}><Icon n="copy" size={14} /></button>
                </div>
                <button type="button" className="btn ghost small" disabled={busy} onClick={makeLink}>{busy ? t('Erzeugt …') : t('Neuen Code erzeugen')}</button>
              </div>
            ) : (
              <button className="btn small tg-add" disabled={busy} onClick={makeLink}><Icon n="plus" size={13} />{busy ? t('Erzeugt …') : t('Person verbinden')}</button>
            ))}

            <p className="cx-hint">{t('Nur verbundene Personen können dem Bot schreiben, alle anderen werden abgewiesen. Fragen der Agenten beantwortet man direkt im Chat.')} {st.notify?.telegram ? t('Was ein Ja braucht, entscheidest du weiter im Postfach oder per Telegram-Freigabe.') : t('Was ein Ja braucht, entscheidest du weiter im Postfach.')}</p>
            {live && free && <p className="cx-hint bad">{t('Freiraum steht bei mindestens einem Agenten auf „Freie Hand“: Der handelt auch nach außen ohne Ja, also auch auf Wunsch einer verbundenen Person.')}</p>}
          </div>
        )}
      </div>
    </section>
  );
}

/** Freigaben per Telegram einrichten: dein Chat mit dem Bot. Ein- und ausgeschaltet wird unter Einstellungen → Benachrichtigungen. */
function ApprovalChat({ s }: { s: State }) {
  const n = s.settings.notify ?? { telegram: false, chatId: '' };
  const has = !!s.settings.hasTelegramToken;
  const [busy, setBusy] = useState('');
  const [found, setFound] = useState<{ chatId: string; name: string } | null>(null);
  const findChat = () => { setBusy('chat'); setFound(null); call<{ chatId?: string; name?: string; error?: string }>('POST', '/notify/telegram/chat').then((r) => { if (r.chatId) setFound({ chatId: r.chatId, name: r.name || t('Unbekannt') }); else toast(r.error || t('Kein Chat gefunden.')); }, (e) => toast(e.message)).finally(() => setBusy('')); };
  const test = () => { setBusy('test'); call<{ ok: boolean; error?: string }>('POST', '/notify/test').then((r) => toast(r.ok ? t('Testnachricht gesendet.') : r.error || t('Das hat nicht geklappt.')), (e) => toast(e.message)).finally(() => setBusy('')); };
  const link = (chatId: string) => act(call('PATCH', '/settings', { notify: { chatId } })).then((r) => { if (r) { setFound(null); toast(t('Chat verbunden.')); } });
  return (
    <div className="tg-step">
      <b>{t('Freigaben aufs Handy')}</b>
      <small>{n.chatId
        ? (n.telegram ? t('Dein Chat ist verbunden, Freigaben kommen per Telegram.') : t('Dein Chat ist verbunden. Einschalten kannst du die Freigaben unter Benachrichtigungen.'))
        : has ? t('Schreib dem Bot in Telegram irgendetwas und such dann deinen Chat. Dorthin schickt Plush die Freigaben.') : t('Erst den Bot oben eintragen.')}</small>
      {found ? (
        <div className="tg-row"><span className="grow"><b>{found.name}</b>{t(', bist du das?')}</span><button className="btn small" onClick={() => link(found.chatId)}>{t('Ja')}</button><button className="btn ghost small" onClick={() => setFound(null)}>{t('Nein')}</button></div>
      ) : (
        <div className="tg-row tg-btns">
          <button className="btn ghost small" disabled={!has || busy === 'chat'} onClick={findChat}>{busy === 'chat' ? t('Sucht …') : n.chatId ? t('Neu verbinden') : t('Chat finden')}</button>
          <button className="btn ghost small" disabled={!has || !n.chatId || busy === 'test'} onClick={test}>{busy === 'test' ? t('Sendet …') : t('Test senden')}</button>
          {n.chatId && !n.telegram && <button className="btn ghost small" onClick={() => go('settings/benachrichtigungen')}>{t('Zu den Benachrichtigungen')}</button>}
        </div>
      )}
    </div>
  );
}

function Person({ s, l, admin }: { s: State; l: TgLinkT; admin: boolean }) {
  const [sure, setSure] = useState(false);
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  const value = s.agents.some((a) => a.id === l.agentId) ? l.agentId : chief?.id ?? '';
  return (
    <li className="tg-person">
      <span className="tg-ava" aria-hidden="true"><Icon n="user" size={14} /></span>
      <span className="grow tg-who"><b>{l.name}</b><small className="faint">{l.username ? `@${l.username} · ` : ''}{l.lastAt ? t('zuletzt {when}', { when: ago(l.lastAt) }) : t('verbunden {when}', { when: ago(l.linkedAt) })}</small></span>
      <span className="tg-agent"><small className="faint">{t('schreibt mit')}</small>
        {admin ? <Select variant="bare" label={t('Agent für {name}', { name: l.name })} value={value} options={s.agents.map((a) => ({ value: a.id, label: a.name }))}
          onChange={(v) => act(call('PATCH', `/telegram/links/${encodeURIComponent(l.chatId)}`, { agentId: v }))} />
          : <b>{s.agents.find((a) => a.id === value)?.name ?? t('Agent')}</b>}
      </span>
      {admin && <button className={'btn small ' + (sure ? 'danger' : 'ghost')} onBlur={() => setSure(false)}
        onClick={() => (sure ? act(call('DELETE', `/telegram/links/${encodeURIComponent(l.chatId)}`)).then((r) => r && toast(t('{name} getrennt.', { name: l.name }))) : setSure(true))}>
        {sure ? t('Wirklich?') : t('Trennen')}
      </button>}
    </li>
  );
}
