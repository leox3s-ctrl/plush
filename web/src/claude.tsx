/**
 * Claude mit Teamwerk verbinden (server/mcp.ts).
 * - ClaudeConsent: die Seite /oauth/authorize. Claude schickt dich hierher, du bist angemeldet und erlaubst den Zugriff.
 * - ClaudeSection: Einstellungen → Claude verbinden. Adresse zum Einfügen in Claude und die verbundenen Zugänge.
 */
import { useEffect, useState } from 'react';
import { call } from './api';
import { useAuth } from './auth';
import { toast } from './bus';
import { Bot, Icon } from './ui';
import './claude.css';

const CAN = [
  'deine Agenten sehen und ihnen Nachrichten und Aufgaben geben',
  'Gespräche lesen und den Stand ihrer Arbeit abfragen',
  'das Postfach ansehen und beantworten',
  'das Wissen lesen und schreiben',
];

/** Wer will hier rein? Nur fürs Anzeigen; der Server prüft den Rückweg selbst. */
function clientOf(redirect: string) {
  try {
    const u = new URL(redirect);
    if (u.hostname === 'claude.ai' || u.hostname === 'claude.com') return { name: 'Claude', where: u.hostname };
    if (['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return { name: 'Claude Code', where: 'ein Programm auf deinem Rechner' };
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
  const go = async (deny: boolean) => {
    setBusy(deny ? 'no' : 'yes'); setErr('');
    try {
      const r = await call<{ redirect: string }>('POST', '/mcp/authorize', { ...p, deny });
      location.replace(r.redirect);
    } catch (e) { setErr((e as Error).message); setBusy(''); }
  };
  const email = a.session?.user.email;
  return (
    <main className="auth">
      <div className="auth-card claude-consent">
        <div className="auth-brand"><Bot color="ember" shape="nut" size={40} /><span>Teamwerk</span></div>
        {!client || !p.client_id ? (
          <div className="auth-head"><h1>Dieser Link ist unvollständig</h1><p>Starte die Verbindung noch einmal in Claude.</p></div>
        ) : (
          <>
            <div className="auth-head">
              <h1>{client.name} mit Teamwerk verbinden?</h1>
              <p>{email ? <>{client.name} handelt dann als <b>{email}</b>, mit deinen Rechten.</> : <>{client.name} bekommt Zugriff auf dieses Teamwerk.</>}</p>
            </div>
            <div className="claude-can">
              <span className="claude-can-h">{client.name} darf dann</span>
              <ul>{CAN.map((t) => <li key={t}><Icon n="check" size={14} />{t}</li>)}</ul>
              <p className="claude-can-note">Was deine Agenten nur mit Freigabe tun dürfen, braucht auch dann deine Freigabe. Trennen kannst du jederzeit unter Einstellungen → Claude verbinden.</p>
            </div>
            {err && <div className="auth-note err" role="alert"><Icon n="x" size={15} /><span>{err}</span></div>}
            <button className="btn auth-wide" disabled={!!busy} onClick={() => void go(false)}>{busy === 'yes' ? 'Wird verbunden …' : 'Erlauben'}</button>
            <button className="btn ghost auth-wide" disabled={!!busy} onClick={() => void go(true)}>Ablehnen</button>
            <p className="auth-hint">Weiter geht es danach zu {client.where}.</p>
          </>
        )}
      </div>
    </main>
  );
}

type Grant = { id: string; client: string; createdAt: number; lastUsedAt?: number; mine: boolean; who?: string };
const when = (ts: number) => { const d = new Date(ts), t = new Date(); const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === t.toDateString() ? `heute ${hm}` : `${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}, ${hm}`; };

function Copy({ text, label }: { text: string; label: string }) {
  return (
    <button className="claude-copy" title={`${label} kopieren`} onClick={() => void (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(`${label} kopiert.`), () => toast(text))}>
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
    try { await call('DELETE', `/mcp/grants/${g.id}`); toast(`${g.client} ist getrennt.`); void load(); } catch (e) { toast((e as Error).message); }
  };
  return (
    <div className="card claude-set">
      <div className="claude-block">
        <b>Adresse</b>
        <Copy text={url} label="Adresse" />
        {local && <p className="claude-note">Diese Adresse ist nur auf diesem Rechner erreichbar. claude.ai braucht die Adresse deines Servers; Claude Code auf diesem Rechner geht auch so.</p>}
      </div>
      <div className="claude-block">
        <b>In Claude (Web, Mac, iPhone)</b>
        <ol>
          <li>Einstellungen → Konnektoren → <b>Eigenen Konnektor hinzufügen</b>.</li>
          <li>Name „Teamwerk“, die Adresse oben einfügen, hinzufügen und auf <b>Verbinden</b> tippen.</li>
          <li>Hier anmelden und den Zugriff erlauben. Danach kannst du in jedem Chat sagen: „Frag in Teamwerk …“.</li>
        </ol>
      </div>
      <div className="claude-block">
        <b>In Claude Code</b>
        <Copy text={`claude mcp add --transport http teamwerk ${url}`} label="Befehl" />
        <p className="claude-note">Danach in Claude Code <code>/mcp</code> aufrufen und anmelden.</p>
      </div>
      <div className="claude-grants">
        <div className="claude-grants-h">Verbunden</div>
        {list === null ? <p className="claude-note">Wird geladen …</p> : !list.length ? <p className="claude-note">Noch nichts verbunden.</p> : list.map((g) => (
          <div key={g.id} className="claude-grant">
            <Icon n="link" size={16} />
            <span className="grow"><b>{g.client}</b>{!g.mine && g.who ? <span className="mut"> · {g.who}</span> : null}</span>
            <span className="mut small">{g.lastUsedAt ? `zuletzt ${when(g.lastUsedAt)}` : `verbunden ${when(g.createdAt)}`}</span>
            <button className="g2-btn ghost" onClick={() => void cut(g)}>Trennen</button>
          </div>
        ))}
      </div>
    </div>
  );
}
