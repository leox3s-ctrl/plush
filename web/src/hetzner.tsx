import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Confetti, Plushie } from './site';
import { t, lang } from './i18n';

/* Weg B beim Selbst-Hosten: Plush per Klick auf einem Hetzner-Server im Konto des Kunden anlegen.
   Alles läuft im Browser: Die Hetzner-API erlaubt Aufrufe von useplush.com (CORS), der Token geht nie über unsere Server
   und wird nicht gespeichert. Der Server bekommt per cloud-init install.sh mit Lizenzschlüssel, Hetzner rechnet direkt
   mit dem Kunden ab. Fertig ist er, sobald https://<ip>.sslip.io/app-icon.png lädt (Bild = kein CORS nötig). */

const API = 'https://api.hetzner.cloud/v1';
const SAVED = 'plush-hetzner';
export const KEY_HANDOFF = 'plush-key'; // /lizenz legt den frisch gekauften Schlüssel hier ab (sessionStorage)
const KEY_RE = /^PLUSH1\.[A-Za-z0-9._~-]+$/;

type Loc = { name: string; city: string; country: string };
type Type = { name: string; cores: number; memory: number; disk: number; architecture: 'x86' | 'arm'; cpu_type: string; deprecated?: boolean | null; prices: { location: string; price_monthly: { gross: string } }[] };
type Saved = { id: number; ip: string; host: string; at: number; type: string; where?: string; ssh?: boolean };
// Root-Passwort gibt Hetzner nur einmal zurück. Damit es ein Neuladen übersteht, bleibt es in diesem Tab (sessionStorage).
const ROOT_PW = 'plush-hz-rootpw';
const loadPw = (id?: number) => { try { const v = JSON.parse(sessionStorage.getItem(ROOT_PW) || 'null') as { id: number; pw: string } | null; return v && v.id === id ? v.pw : ''; } catch { return ''; } };

class HzError extends Error { constructor(msg: string, public status = 0, public code = '') { super(msg); } }

async function hz<T>(token: string, p: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new HzError(t('Hetzner ist gerade nicht erreichbar. Prüf deine Verbindung und versuch es noch einmal.')); }
  const j = (await r.json().catch(() => ({}))) as { error?: { message?: string; code?: string } };
  if (r.status === 401) throw new HzError(t('Hetzner kennt diesen Token nicht. Kopier ihn noch einmal vollständig.'), 401);
  if (r.status === 403) throw new HzError(t('Der Token darf nur lesen. Leg ihn mit „Lesen & Schreiben“ an.'), 403);
  if (!r.ok) throw new HzError(t('Hetzner meldet: {msg}', { msg: j.error?.message || r.statusText }), r.status, j.error?.code || '');
  return j as T;
}

const eur = (gross: string) => Number(gross).toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { style: 'currency', currency: 'EUR' });
const price = (ty: Type, loc: string) => ty.prices.find((p) => p.location === loc)?.price_monthly.gross;
const hostFor = (ip: string) => `${ip.replace(/\./g, '-')}.sslip.io`;
const load = (): Saved | null => { try { return JSON.parse(localStorage.getItem(SAVED) || 'null') as Saved | null; } catch { return null; } };

/** Server-Einrichtung per cloud-init: keine Passwort-Anmeldung per SSH, dann install.sh ohne Rückfragen. */
function userData(key: string) {
  const env = key ? `PLUSH_LICENSE_KEY='${key}' ` : '';
  return `#cloud-config
ssh_pwauth: false
runcmd:
  - [bash, -c, "curl -fsSL https://useplush.com/install.sh | ${env}bash > /var/log/plush-install.log 2>&1"]
`;
}

export function HetznerSetup() {
  const [saved, setSaved] = useState<Saved | null>(load);
  const [token, setToken] = useState('');
  const [key, setKey] = useState(() => { try { return sessionStorage.getItem(KEY_HANDOFF) || ''; } catch { return ''; } });
  const [locs, setLocs] = useState<Loc[] | null>(null);
  const [types, setTypes] = useState<Type[]>([]);
  const [loc, setLoc] = useState('nbg1');
  const [type, setType] = useState('');
  const [keys, setKeys] = useState<number[]>([]);
  const [existing, setExisting] = useState<{ id: number; name: string; ip: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [rootPw, setRootPw] = useState(() => loadPw(load()?.id));

  // Typen, die an diesem Standort zu haben sind: mind. 2 Kerne und 4 GB, nicht abgekündigt, günstigste zuerst.
  const fit = types.filter((ty) => ty.cores >= 2 && ty.memory >= 4 && !ty.deprecated && price(ty, loc) && ty.cpu_type === 'shared')
    .sort((a, b) => Number(price(a, loc)) - Number(price(b, loc))).slice(0, 6);
  useEffect(() => {
    if (!fit.length || fit.some((ty) => ty.name === type)) return;
    setType((fit.find((ty) => ty.memory >= 8) || fit[0]).name); // 8 GB empfohlen, sonst der günstigste
  }, [fit.map((ty) => ty.name).join(), type]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = async (e?: FormEvent) => {
    e?.preventDefault();
    const tk = token.trim();
    if (!tk) return;
    setBusy(true); setErr('');
    try {
      const [l, s, k, ex] = await Promise.all([
        hz<{ locations: Loc[] }>(tk, '/locations'),
        hz<{ server_types: Type[] }>(tk, '/server_types?per_page=50'),
        hz<{ ssh_keys: { id: number }[] }>(tk, '/ssh_keys'),
        hz<{ servers: { id: number; name: string; public_net: { ipv4: { ip: string } | null } }[] }>(tk, '/servers?label_selector=app%3Dplush'),
      ]);
      setLocs(l.locations.filter((x) => s.server_types.some((ty) => price(ty, x.name))));
      if (!l.locations.some((x) => x.name === loc)) setLoc(l.locations[0]?.name || 'nbg1');
      setTypes(s.server_types);
      setKeys(k.ssh_keys.map((x) => x.id));
      const old = ex.servers[0];
      setExisting(old ? { id: old.id, name: old.name, ip: old.public_net.ipv4?.ip || '' } : null);
    } catch (x) { setErr((x as Error).message); setLocs(null); }
    setBusy(false);
  };

  const create = async () => {
    const tk = token.trim(), k = key.trim();
    if (k && !KEY_RE.test(k)) { setErr(t('Das sieht nicht nach einem Plush-Lizenzschlüssel aus (beginnt mit PLUSH1.).')); return; }
    setBusy(true); setErr('');
    try {
      // Firewall: nur HTTPS (und SSH, wenn ein Schlüssel hinterlegt ist). Plush selbst hört ohnehin nur auf dem Server.
      const any = ['0.0.0.0/0', '::/0'];
      const rules = [
        { direction: 'in', protocol: 'icmp', source_ips: any },
        { direction: 'in', protocol: 'tcp', port: '80', source_ips: any },
        { direction: 'in', protocol: 'tcp', port: '443', source_ips: any },
        ...(keys.length ? [{ direction: 'in', protocol: 'tcp', port: '22', source_ips: any }] : []),
      ];
      const fwName = keys.length ? 'plush-web-ssh' : 'plush-web';
      const fws = await hz<{ firewalls: { id: number }[] }>(tk, `/firewalls?name=${fwName}`);
      const fw = fws.firewalls[0]?.id ?? (await hz<{ firewall: { id: number } }>(tk, '/firewalls', { name: fwName, labels: { app: 'plush' }, rules })).firewall.id;

      const body = (name: string, ty: string, at: string) => ({
        name, server_type: ty, location: at, image: 'ubuntu-24.04', ssh_keys: keys, user_data: userData(k),
        firewalls: [{ firewall: fw }], labels: { app: 'plush' }, public_net: { enable_ipv4: true, enable_ipv6: true },
      });
      // Hetzner hat oft an einem Standort keinen Platz für eine Größe („error during placement“). Dann der Reihe nach:
      // gewählte Größe an den anderen Standorten, danach ähnliche Größen (mind. so viel RAM, sonst mind. 4 GB), günstigste zuerst.
      type Res = { server: { id: number; public_net: { ipv4: { ip: string } } }; root_password: string | null };
      const want = types.find((ty) => ty.name === type)!;
      const ok = (ty: Type) => ty.cores >= 2 && ty.memory >= 4 && !ty.deprecated && ty.cpu_type === 'shared';
      const tries: [Type, string][] = [[want, loc]];
      for (const l of locs || []) if (l.name !== loc && price(want, l.name)) tries.push([want, l.name]);
      const others = types.filter((ty) => ok(ty) && ty.name !== type);
      for (const tier of [others.filter((ty) => ty.memory >= want.memory), others.filter((ty) => ty.memory < want.memory)])
        for (const [ty, l] of tier.flatMap((ty) => [loc, ...(locs || []).map((x) => x.name).filter((n) => n !== loc)].filter((n) => price(ty, n)).map((n) => [ty, n] as [Type, string]))
          .sort((a, b) => Number(price(a[0], a[1])) - Number(price(b[0], b[1])))) tries.push([ty, l]);
      let res: Res | null = null, used: [Type, string] = tries[0], name = 'plush';
      for (const [ty, l] of tries.slice(0, 14)) {
        try { res = await hz<Res>(tk, '/servers', body(name, ty.name, l)); used = [ty, l]; break; }
        catch (x) {
          const code = (x as HzError).code;
          if (code === 'uniqueness_error') { name = `plush-${Math.random().toString(36).slice(2, 6)}`; try { res = await hz<Res>(tk, '/servers', body(name, ty.name, l)); used = [ty, l]; break; } catch (y) { if (!/placement|unavailable/.test((y as HzError).code)) throw y; continue; } }
          if (!/placement|unavailable/.test(code)) throw x;
        }
      }
      if (!res) throw new HzError(t('Hetzner hat gerade an keinem Standort Platz für eine passende Größe. Versuch es in ein paar Minuten noch einmal.'));

      const ip = res.server.public_net.ipv4.ip;
      const where = (locs || []).find((x) => x.name === used[1])?.city || used[1];
      const s: Saved = { id: res.server.id, ip, host: hostFor(ip), at: Date.now(), type: used[0].name, ssh: keys.length > 0, where: t('{city}, {cores} Kerne, {ram} GB, {price} im Monat', { city: where, cores: used[0].cores, ram: used[0].memory, price: eur(price(used[0], used[1])!) }) };
      localStorage.setItem(SAVED, JSON.stringify(s));
      try { sessionStorage.removeItem(KEY_HANDOFF); } catch { /* egal */ }
      setRootPw(res.root_password || '');
      try { if (res.root_password) sessionStorage.setItem(ROOT_PW, JSON.stringify({ id: s.id, pw: res.root_password })); } catch { /* egal */ }
      setToken('');
      setSaved(s);
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };

  const watchOld = () => {
    if (!existing?.ip) return;
    const s: Saved = { id: existing.id, ip: existing.ip, host: hostFor(existing.ip), at: Date.now() - 10 * 60_000, type: '' };
    localStorage.setItem(SAVED, JSON.stringify(s)); setToken(''); setSaved(s);
  };

  if (saved) return <Progress s={saved} rootPw={rootPw} reset={() => { localStorage.removeItem(SAVED); setSaved(null); setLocs(null); setRootPw(''); try { sessionStorage.removeItem(ROOT_PW); } catch { /* egal */ } }} />;

  const chosen = fit.find((ty) => ty.name === type);
  return (
    <div className="hz">
      <ol className="doc-list">
        <li>{t('Bei Hetzner ein Konto anlegen und in der Cloud Console ein Projekt erstellen, z. B. „Plush“.')} <a href="https://console.hetzner.cloud/" target="_blank" rel="noreferrer">console.hetzner.cloud</a></li>
        <li>{t('Im Projekt unter Sicherheit → API-Tokens einen Token mit „Lesen & Schreiben“ erzeugen und hier einfügen.')}</li>
      </ol>
      <form className="hz-form" onSubmit={check} noValidate>
        <div className="field"><label htmlFor="hz-token">{t('Hetzner-API-Token')}</label>
          <input id="hz-token" type="password" value={token} onChange={(e) => { setToken(e.target.value); setLocs(null); setErr(''); }} autoComplete="off" spellCheck={false} placeholder="…" />
        </div>
        {!locs && <button className="btn dark" disabled={busy || !token.trim()}>{busy ? t('Einen Moment …') : t('Token prüfen')}</button>}
      </form>
      <p className="note">{t('Der Token bleibt in deinem Browser und geht direkt an Hetzner, nicht an uns. Gespeichert wird er nirgends. Lösch ihn bei Hetzner, wenn der Server steht.')}</p>

      {locs && existing && (
        <div className="hz-box">
          <p>{t('In diesem Projekt gibt es schon einen Plush-Server ({name}). Eine Lizenz gilt für eine Installation.', { name: existing.name })}</p>
          <div className="cta"><button type="button" className="btn dark" onClick={watchOld} disabled={!existing.ip}>{t('Diesen Server öffnen')}</button><button type="button" className="btn light" onClick={() => setExisting(null)}>{t('Trotzdem einen neuen anlegen')}</button></div>
        </div>
      )}

      {locs && !existing && (
        <div className="hz-box">
          <div className="hz-row">
            <div className="field"><label htmlFor="hz-loc">{t('Standort')}</label>
              <select id="hz-loc" value={loc} onChange={(e) => setLoc(e.target.value)}>{locs.map((l) => <option key={l.name} value={l.name}>{l.city} ({l.country})</option>)}</select>
            </div>
            <div className="field"><label htmlFor="hz-type">{t('Größe')}</label>
              <select id="hz-type" value={type} onChange={(e) => setType(e.target.value)}>
                {fit.map((ty) => <option key={ty.name} value={ty.name}>{t('{cores} Kerne, {ram} GB, {disk} GB ({arch}) · {price} im Monat', { cores: ty.cores, ram: ty.memory, disk: ty.disk, arch: ty.architecture === 'arm' ? 'Arm' : 'x86', price: eur(price(ty, loc)!) })}</option>)}
              </select>
            </div>
          </div>
          {!fit.length && <p className="note err-text">{t('An diesem Standort gibt es gerade keine passende Größe. Nimm einen anderen.')}</p>}
          <div className="field"><label htmlFor="hz-key">{t('Lizenzschlüssel (optional, geht auch später in Plush)')}</label>
            <input id="hz-key" value={key} onChange={(e) => { setKey(e.target.value); setErr(''); }} placeholder="PLUSH1.…" autoComplete="off" spellCheck={false} />
          </div>
          <p className="note">{keys.length
            ? t('Deine {n} SSH-Schlüssel aus dem Projekt kommen mit auf den Server. Anmelden per Passwort geht nicht.', { n: keys.length })
            : t('Ohne SSH-Schlüssel ist der Server nur über die Hetzner-Konsole erreichbar. Für Plush brauchst du das nicht.')}</p>
          <button type="button" className="btn dark" onClick={create} disabled={busy || !chosen}>
            {busy ? t('Server wird angelegt …') : chosen ? t('Server für {price} im Monat anlegen', { price: eur(price(chosen, loc)!) }) : t('Server anlegen')}
          </button>
          <p className="note">{t('Hetzner rechnet den Server direkt mit dir ab, stundengenau. Löschst du ihn, endet die Abrechnung.')}</p>
        </div>
      )}
      {err && <p className="note err-text" role="alert">{err}</p>}
    </div>
  );
}

/** Nach dem Anlegen: warten, bis Plush per HTTPS antwortet. Übersteht ein Neuladen der Seite (localStorage).
    Fortschritt ist geschätzt (Zeit seit dem Anlegen), echt ist nur „Fertig“: dann lädt das Bild vom Server. */
function Progress({ s, rootPw, reset }: { s: Saved; rootPw: string; reset: () => void }) {
  const url = `https://${s.host}`;
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (ready) return;
    let off = false;
    const ping = () => {
      const img = new Image();
      img.onload = () => { if (!off) setReady(true); };
      img.src = `${url}/app-icon.png?t=${Date.now()}`;
    };
    ping();
    const a = setInterval(ping, 5000), b = setInterval(() => setNow(Date.now()), 500);
    return () => { off = true; clearInterval(a); clearInterval(b); };
  }, [url, ready]);
  const sec = (now - s.at) / 1000, min = Math.floor(sec / 60);
  const step = ready ? 3 : sec < 50 ? 0 : sec < 120 ? 1 : 2;
  // Schnell bis ~60 %, dann immer langsamer gegen 95 %; erst die echte Antwort macht 100 %.
  const pct = ready ? 100 : Math.min(95, 95 * (1 - Math.exp(-sec / 150)));
  const steps = [t('Server startet'), t('Docker wird installiert'), t('Plush wird geladen und bekommt HTTPS'), t('Fertig')];
  const noPw = s.ssh ? t('Root-Login: nur per SSH-Schlüssel (Hetzner vergibt dann kein Passwort).')
    : t('Root-Passwort: hier nicht mehr verfügbar. Neues setzen: Hetzner-Konsole → Server → Rescue → Root-Passwort zurücksetzen.');
  const save = () => {
    const lines = [
      t('Dein Plush bei Hetzner'), '',
      `${t('Adresse:')} ${url}`, `${t('IP:')} ${s.ip}`,
      ...(s.where ? [`${t('Server:')} ${s.where}`] : []),
      `${t('Hetzner-Server-ID:')} ${s.id}`,
      rootPw ? `${t('Root-Passwort (nur für die Hetzner-Konsole):')} ${rootPw}` : noPw,
      '', t('Erste Schritte: Adresse öffnen, erstes Konto anlegen (wird Admin), Lizenzschlüssel eintragen, Claude verbinden.'),
      t('Server verwalten oder löschen: https://console.hetzner.cloud'),
      t('Anleitung: {url}', { url: 'https://useplush.com/installieren' }), '',
    ];
    const el = document.createElement('a');
    el.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain' }));
    el.download = t('plush-server.txt'); el.click();
    setTimeout(() => URL.revokeObjectURL(el.href), 1000);
  };
  return (
    <div className={`hz hz-box hz-run ${ready ? 'is-ready' : ''}`}>
      {ready && <Confetti />}
      <div className="hz-head">
        <Plushie color={ready ? 'amber' : 'sky'} size={56} mood={ready ? 'happy' : 'idle'} wave={ready} className={ready ? 'hz-plush' : 'hz-plush working'} />
        <div>
          <b>{ready ? t('Dein Plush läuft!') : steps[step] + ' …'}</b>
          <span className="hz-time">{ready ? s.host : t('{m}:{s} Min.', { m: min, s: String(Math.floor(sec % 60)).padStart(2, '0') })}</span>
        </div>
      </div>
      <div className="hz-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><span style={{ width: `${pct}%` }} /></div>
      <ol className="hz-steps">{steps.map((x, i) => <li key={x} style={{ '--i': i } as CSSProperties} data-state={i < step || ready ? 'done' : i === step ? 'now' : 'next'}>{x}</li>)}</ol>
      {!ready && <p className="note">{t('Das dauert meist 3 bis 6 Minuten. Du kannst die Seite offen lassen oder später wiederkommen.')}</p>}
      {!ready && min >= 15 && <p className="note err-text">{t('Das dauert ungewöhnlich lange. In der Hetzner-Konsole zeigt /var/log/plush-install.log, woran es hängt.')}</p>}
      {ready && <p className="hz-done">{t('Öffne die Adresse, leg das erste Konto an (es wird Admin) und verbinde deine KI. Heb die Adresse und deinen Lizenzschlüssel gut auf: Mit dem Schlüssel setzt du dein Passwort zurück, falls du es vergisst.')}</p>}
      <div className="cta">
        {ready && <a className="btn dark" href={url} target="_blank" rel="noreferrer">{t('Plush öffnen')} <span className="arrow">→</span></a>}
        <button type="button" className="btn light" onClick={save}>{t('Zugangsdaten speichern')}</button>
      </div>
      {s.where && <p className="note">{t('Server:')} {s.where}</p>}
      <p className="note">{t('Adresse:')} <a href={url} target="_blank" rel="noreferrer">{s.host}</a> · {t('IP:')} {s.ip}</p>
      {rootPw && <p className="note">{t('Root-Passwort für die Hetzner-Konsole (wird nur jetzt angezeigt, steckt auch in der Datei):')} <code>{rootPw}</code></p>}
      {!rootPw && <p className="note">{noPw}</p>}
      <p className="note"><button type="button" className="linkish" onClick={reset}>{t('Einen anderen Server einrichten')}</button></p>
    </div>
  );
}
