/**
 * Connect Claude to Plush (server/mcp.ts).
 * - ClaudeConsent: the /oauth/authorize page. Claude sends you here, you're logged in and allow access.
 * - ClaudeSection: Einstellungen → Claude verbinden. The address to paste into Claude and the connected accesses.
 */
import { useEffect, useState } from 'react';
import { call } from './api';
import { useAuth } from './auth';
import { toast } from './bus';
import { Icon, AppMark } from './ui';
import { t, locale } from './i18n';
import './claude.css';

const CAN = [
  t('deine Agenten sehen und ihnen Nachrichten und Aufgaben geben'),
  t('Gespräche lesen und den Stand ihrer Arbeit abfragen'),
  t('das Postfach ansehen und Freigaben in deinem Namen erteilen oder ablehnen'),
  t('das Wissen lesen und schreiben'),
];

/** The server only hands out redirects to Claude or localhost; checked here again before the browser goes there. */
function safeRedirect(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))) return u.toString();
  } catch { /* invalid */ }
  return null;
}

/** Who wants in? Only for display; the server checks the redirect itself. */
function clientOf(redirect: string) {
  try {
    const u = new URL(redirect);
    if (u.hostname === 'claude.ai' || u.hostname === 'claude.com') return { name: 'Claude', where: u.hostname };
    if (['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return { name: 'Claude Code', where: t('ein Programm auf deinem Rechner') };
    return { name: u.hostname, where: u.hostname };
  } catch { return null; }
}

export function ClaudeConsent() {
  const a = useAuth();
  const q = new URLSearchParams(location.search);
  const p = Object.fromEntries(['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'].map((k) => [k, q.get(k) ?? '']));
  const client = clientOf(p.redirect_uri);
  const [busy, setBusy] = useState<'' | 'yes' | 'no'>('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState<{ team: string; name?: string; email?: string; days: number } | null>(null);
  useEffect(() => { void call<{ team: string; name?: string; email?: string; days: number }>('GET', '/mcp/consent').then(setInfo, () => {}); }, []);
  const go = async (deny: boolean) => {
    setBusy(deny ? 'no' : 'yes'); setErr('');
    try {
      const r = await call<{ redirect: string }>('POST', '/mcp/authorize', { ...p, deny });
      const to = safeRedirect(r.redirect);
      if (!to) throw new Error(t('Dieser Zugriff kommt nicht von Claude.'));
      location.replace(to);
    } catch (e) { setErr((e as Error).message); setBusy(''); }
  };
  const email = info?.email || a.session?.user.email;
  return (
    <main className="auth">
      <div className="auth-card claude-consent">
        <div className="auth-brand"><AppMark size={40} /><span>{t('Plush')}</span></div>
        {!client || !p.client_id ? (
          <div className="auth-head"><h1>{t('Dieser Link ist unvollständig')}</h1><p>{t('Starte die Verbindung noch einmal in Claude.')}</p></div>
        ) : (
          <>
            <div className="auth-head">
              <h1>{t('{name} mit Plush verbinden?', { name: client.name })}</h1>
              <p>{email ? rich(t('{name} handelt dann als <b>{email}</b>, mit deinen Rechten.', { name: client.name, email })) : t('{name} bekommt Zugriff auf dieses Plush.', { name: client.name })}</p>
              {info?.team && <p>{rich(t('Team: <b>{team}</b>', { team: info.team }))}</p>}
            </div>
            <div className="auth-note err" role="note"><Icon n="alert" size={15} /><span>{t('Nur erlauben, wenn du das gerade selbst in Claude eingerichtet hast. Hat dir jemand diesen Link geschickt, tippe auf „Ablehnen“.')}</span></div>
            <div className="claude-can">
              <span className="claude-can-h">{t('{name} darf dann', { name: client.name })}</span>
              <ul>{CAN.map((c) => <li key={c}><Icon n="check" size={14} />{c}</li>)}</ul>
              <p className="claude-can-note">{t('{name} kann damit deine Daten in Plush lesen und Freigaben deiner Agenten beantworten, also auch Aktionen erlauben, die sonst auf dein Ja warten. Der Zugriff endet nach {days} Tagen. Trennen kannst du jederzeit unter Einstellungen → Claude verbinden.', { name: client.name, days: info?.days ?? 90 })}</p>
            </div>
            {err && <div className="auth-note err" role="alert"><Icon n="x" size={15} /><span>{err}</span></div>}
            <button className="btn auth-wide" disabled={!!busy} onClick={() => void go(false)}>{busy === 'yes' ? t('Wird verbunden …') : t('Erlauben')}</button>
            <button className="btn ghost auth-wide" disabled={!!busy} onClick={() => void go(true)}>{t('Ablehnen')}</button>
            <p className="auth-hint">{t('Weiter geht es danach zu {where}.', { where: client.where })}</p>
          </>
        )}
      </div>
    </main>
  );
}

type Grant = { id: string; client: string; createdAt: number; lastUsedAt?: number; mine: boolean; who?: string };
const when = (ts: number) => { const d = new Date(ts), now = new Date(); const hm = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === now.toDateString() ? t('heute {time}', { time: hm }) : `${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}, ${hm}`; };
/** Split text with <b> from the dictionary into JSX: the word order differs per language. */
const rich = (s: string) => s.split(/(<b>.*?<\/b>)/).map((p, i) => { const m = p.match(/^<b>(.*)<\/b>$/); return m ? <b key={i}>{m[1]}</b> : p; });

function Copy({ text, label, done }: { text: string; label: string; done: string }) {
  return (
    <button className="claude-copy" title={label} onClick={() => void (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(done), () => toast(text))}>
      <code>{text}</code><Icon n="copy" size={14} />
    </button>
  );
}

export function ClaudeSection() {
  const url = `${location.origin}/api/mcp`;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const [list, setList] = useState<Grant[] | null>(null);
  const load = () => call<{ grants: Grant[] }>('GET', '/mcp/grants').then((r) => setList(r.grants), () => setList([]));
  useEffect(() => { void load(); }, []);
  const cut = async (g: Grant) => {
    try { await call('DELETE', `/mcp/grants/${g.id}`); toast(t('{name} ist getrennt.', { name: g.client })); void load(); } catch (e) { toast((e as Error).message); }
  };
  return (
    <div className="card claude-set">
      <div className="claude-block">
        <b>{t('Adresse')}</b>
        <Copy text={url} label={t('Adresse kopieren')} done={t('Adresse kopiert.')} />
        {local && <p className="claude-note">{t('Diese Adresse ist nur auf diesem Rechner erreichbar. claude.ai braucht die Adresse deines Servers; Claude Code auf diesem Rechner geht auch so.')}</p>}
      </div>
      <div className="claude-block">
        <b>{t('In Claude (Web, Mac, iPhone)')}</b>
        <ol>
          <li>{rich(t('Einstellungen → Konnektoren → <b>Eigenen Konnektor hinzufügen</b>.'))}</li>
          <li>{rich(t('Name „Plush“, die Adresse oben einfügen, hinzufügen und auf <b>Verbinden</b> tippen.'))}</li>
          <li>{t('Hier anmelden und den Zugriff erlauben. Danach kannst du in jedem Chat sagen: „Frag in Plush …“.')}</li>
        </ol>
      </div>
      <div className="claude-block">
        <b>{t('In Claude Code')}</b>
        <Copy text={`claude mcp add --transport http teamwerk ${url}`} label={t('Befehl kopieren')} done={t('Befehl kopiert.')} />
        <p className="claude-note">{t('Danach in Claude Code')} <code>/mcp</code> {t('aufrufen und anmelden.')}</p>
      </div>
      <div className="claude-grants">
        <div className="claude-grants-h">{t('Verbunden')}</div>
        {list === null ? <p className="claude-note">{t('Wird geladen …')}</p> : !list.length ? <p className="claude-note">{t('Noch nichts verbunden.')}</p> : list.map((g) => (
          <div key={g.id} className="claude-grant">
            <Icon n="link" size={16} />
            <span className="grow"><b>{g.client}</b>{!g.mine && g.who ? <span className="mut"> · {g.who}</span> : null}</span>
            <span className="mut small">{g.lastUsedAt ? t('zuletzt {when}', { when: when(g.lastUsedAt) }) : t('verbunden {when}', { when: when(g.createdAt) })}</span>
            <button className="g2-btn ghost" onClick={() => void cut(g)}>{t('Trennen')}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
