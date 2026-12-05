import { PairSection } from './pair';
import { ClaudeSection } from './claude';
import { SetupLink } from './phone';
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { call, useOffline, type State } from './api';
import { deskTry, inDesktop, inIOS } from './desktop';
import './desktopset.css';
import { AppMark, Bot, Icon, Sheet } from './ui';
import { go, toast, act, typing } from './bus';
import { Select } from './select';
import { usePrefs, setPrefs, setLang, ACCENTS, chime, confetti, askDesktop, type Theme } from './prefs';
import { lang, LANGS, t, tn, locale, type Lang } from './i18n';
import { authEnabled, setMode as setAuthMode, signOut, useAuth, withToken } from './auth';
import { useUpdateDot } from './update';
import { AdminOnly, Face, canAdmin, useMe, saveMe, squareImage } from './members';

const money = (c: number) => lang === 'en' ? `$${c < 0.1 ? c.toFixed(3) : c.toFixed(2)}` : `${c < 0.1 ? c.toFixed(3) : c.toFixed(2)} $`.replace('.', ',');
const compact = (n: number) => n.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 });
const THEMES: [Theme, string, string][] = [['system', 'auto', t('System')], ['light', 'sun', t('Hell')], ['dark', 'moon', t('Dunkel')]];

/* ---------------- small building blocks ---------------- */
function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string, string?][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text, icon]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)} title={text}>
          {icon && <Icon n={icon} size={15} />}<span>{text}</span>
        </button>
      ))}
    </div>
  );
}
export function Toggle({ on, title, sub, onClick, disabled, children, icon }: { on: boolean; title: string; sub?: ReactNode; onClick: () => void; disabled?: boolean; children?: ReactNode; icon?: string }) {
  return (
    <div className="prow">
      <button className="prow-main" role="switch" aria-checked={on} disabled={disabled} onClick={onClick}>
        {icon && <span className={'prow-ic' + (on ? ' on' : '')}><Icon n={icon} size={16} /></span>}
        <span className="grow"><b>{title}</b>{sub && <small>{sub}</small>}</span>
        <i className={'switch sm' + (on ? ' on' : '')} />
      </button>
      {children && <div className="prow-extra">{children}</div>}
    </div>
  );
}
export const Row = ({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) => (
  <div className="prow"><div className="prow-main static"><span className="grow"><b>{title}</b>{sub && <small>{sub}</small>}</span>{children}</div></div>
);

/* ---------------- keyboard ---------------- */
export const SHORTCUTS: [string[], string][] = [
  [['⌘', 'K'], t('Chats und Aktionen (wie / im Eingabefeld)')], [['?'], t('Diese Übersicht')],
  [['@'], t('Eingabefeld: Agenten')], [['/'], t('Eingabefeld: Aktionen')], [['⌘', '\\'], t('Seitenleiste ein- und ausklappen')], [['⌘', ','], t('Einstellungen')],
  [['⏎'], t('Freigabe im Eingabefeld: freigeben')], [['E'], t('Freigabe: ändern (Hinweis ins Feld)')],
  [['G', 'I'], t('Postfach')], [['G', 'A'], t('Automationen')], [['G', 'W'], t('Wissen')],
  [['G', 'L'], t('Aktivität')], [['G', 'E'], t('Einstellungen')], [['G', 'M'], t('Modelle')], [['G', 'T'], t('Darstellung wechseln')],
  [['J', 'K'], t('Postfach: Anfrage wechseln')], [['A', 'R'], t('Postfach: freigeben, ablehnen')], [['⇧', 'Tab'], t('Chat: Freiraum wechseln')], [['Esc'], t('Schließen')],
];
const GO: Record<string, string> = { i: 'inbox', a: 'routines', w: 'brain', l: 'runs', e: 'settings/team', m: 'settings/modelle' };

/** "?" opens the cheat sheet, "g" then a letter jumps to a page. */
export function useGoKeys(openKeys: () => void, cycleTheme: () => void) {
  useEffect(() => {
    let armed = 0;
    const f = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.sheet-veil, .hd-veil, .pal, .wsm')) return;
      const k = e.key.toLowerCase();
      if (e.key === '?') { e.preventDefault(); openKeys(); return; }
      if (armed && Date.now() - armed < 1200) {
        armed = 0;
        if (k === 't') { e.preventDefault(); cycleTheme(); }
        else if (GO[k]) { e.preventDefault(); go(GO[k]); }
        return;
      }
      if (k === 'g') armed = Date.now();
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
}
export function Shortcuts({ close }: { close: () => void }) {
  return (
    <Sheet title={t('Tastenkürzel')} close={close}>
      <KeyList />
      <p className="mut small">{t('Erst')} <kbd>G</kbd>{t(', dann den Buchstaben drücken. Funktioniert überall, außer beim Tippen.')}</p>
    </Sheet>
  );
}
const KeyList = () => (
  <dl className="keylist">{SHORTCUTS.map(([keys, what]) => (<div key={what}><dt>{keys.map((k, i) => <kbd key={i}>{k}</kbd>)}</dt><dd>{what}</dd></div>))}</dl>
);

/** Close the dropdown on a click outside or Escape; `opener` is the button that opens it. */
function useMenu(close: () => void, opener: string) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest(opener)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      // Arrow keys, Home and End move through the entries, like in a real menu.
      const items = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? (i < 0 ? items.length - 1 : i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
      if (to === null || !items.length) return;
      e.preventDefault(); items[(to + items.length) % items.length].focus();
    };
    addEventListener('mousedown', down); addEventListener('keydown', key, true);
    box.current?.querySelector<HTMLElement>('button')?.focus();
    return () => { removeEventListener('mousedown', down); removeEventListener('keydown', key, true); };
  }, []);
  return box;
}
const menuItem = (icon: string, label: string, onClick: () => void, extra?: ReactNode) => (
  <button className="wsm-item" role="menuitem" onClick={onClick}><Icon n={icon} size={16} /><span>{label}</span>{extra}</button>
);

/* ---------------- Menu: you first (profile), below that the Plush ---------------- */
/** part: only show one part. Wide (g2): the logo at the top opens the Plush, the profile at the bottom only you. Without part both (iPhone, collapsed). */
export function WorkspaceMenu({ s, close, part }: { s: State; close: () => void; part?: 'me' | 'team' }) {
  const p = usePrefs();
  const box = useMenu(close, part === 'team' ? '.g2-brand' : '.brand, .g2-me');
  const me = useMe(s);
  const upd = useUpdateDot(s);
  const account = useAuth().session?.user.email || me.email;
  const role = s.members.length ? (s.me.role === 'admin' ? t('Admin') : t('Mitglied')) : '';
  const today = s.runs.filter((r) => r.startedAt > Date.now() - 864e5);
  const cost = today.reduce((n, r) => n + (r.costUsd ?? 0), 0);
  const provider = s.settings.provider === 'apikey' ? t('API-Key {tail}', { tail: s.settings.apiKeyTail }) : s.settings.provider === 'token' ? t('Abo-Token') : t('Claude-Abo');
  const to = (r: string) => { close(); go(r); };
  const item = menuItem;
  // Narrow (iPhone): trimmed to the essentials like in the Rerun app. Design, accent colour and numbers are in the settings.
  const slim = matchMedia('(max-width: 860px)').matches;
  return (
    <div className={'wsm' + (part ? ' wsm-only-' + part : '')} ref={box} role="menu" aria-label={part === 'team' ? t('Plush') : part === 'me' ? t('Profil') : t('Profil und Plush')}>
      {part !== 'team' && <>
      {/* Profile: what only concerns you. */}
      {!part && <div className="wsm-sec" role="presentation">{t('Profil')}</div>}
      <button className="wsm-head" role="menuitem" onClick={() => to('settings/profil')}>
        <Face m={me} size={34} />
        <span className="grow"><b>{me.name}</b><small>{[account, role].filter(Boolean).join(' · ') || t('Nur auf diesem Gerät')}</small></span>
        <Icon n="chev" size={15} />
      </button>
      <div className="wsm-group wsm-me">
        {!slim && item('user', t('Profil bearbeiten'), () => to('settings/profil'))}
        {!slim && !inIOS && item('phone', t('Handy verbinden'), () => to('verwaltung/handy'), <small>{t('QR-Code')}</small>)}
        {!slim && item('link', t('Claude verbinden'), () => to('verwaltung/claude'))}
        {!slim && <div className="wsm-row wsm-look">
          <div className="seg seg-icons" role="radiogroup" aria-label={t('Design')}>{THEMES.map(([th, ic, label]) => (
            <button key={th} role="radio" aria-checked={p.theme === th} aria-label={label} title={label} className={p.theme === th ? 'on' : ''} onClick={() => setPrefs({ theme: th })}><Icon n={ic} size={14} /></button>))}
          </div>
          <div className="dots" role="group" aria-label={t('Akzentfarbe')}>{ACCENTS.map((a) => (
            <button key={a.id} aria-label={a.label} title={a.label} aria-pressed={p.accent === a.id} className={p.accent === a.id ? 'on' : ''} style={{ ['--a' as any]: a.hex }} onClick={() => setPrefs({ accent: a.id })} />))}
          </div>
        </div>}
        {authEnabled && item('arrow', t('Abmelden'), () => { close(); void signOut(); })}
      </div>
      </>}

      {part !== 'me' && <>
      {/* Plush: applies to everyone on the team. */}
      {!part && <div className="wsm-sec wsm-sec-team" role="presentation">{t('Plush')}</div>}
      <button className="wsm-head" role="menuitem" onClick={() => to('settings/team')}>
        <AppMark size={34} />
        <span className="grow"><b>{s.settings.workspace}</b><small>{s.members.length > 1 ? t('{n} Menschen', { n: s.members.length }) + ' · ' : ''}{tn(s.agents.length, '{n} Agent', '{n} Agenten')} · {provider}</small></span>
        <Icon n="chev" size={15} />
      </button>
      {!slim && <div className="wsm-stats">
        <div><b>{today.length}</b><span>{today.length === 1 ? t('Lauf heute') : t('Läufe heute')}</span></div>
        <div><b>{money(cost)}</b><span>{s.settings.provider === 'apikey' ? t('Kosten heute') : t('API-Wert heute')}</span></div>
        <div><b>{s.routines.filter((r) => r.enabled).length}</b><span>{t('Automationen')}</span></div>
      </div>}
      <div className="wsm-group">
        {/* Wide: everything else lives in one window, the settings (formerly „Verwaltung“). */}
        {item('gear', t('Einstellungen'), () => to(slim ? 'settings' : 'settings/team'), upd ? <><small>{t('Update da')}</small><i className="dot upd" title={t('Neue Plush-Version verfügbar')} /></> : slim ? undefined : <small>{t('Modelle, Regeln, Profil …')}</small>)}
        {item('user', t('Mitglieder'), () => to('mitglieder'), s.members.length ? <span className="wsm-faces">{s.members.slice(0, 3).map((m) => <Face key={m.id} m={m} size={18} />)}{s.members.length > 3 && <small>+{s.members.length - 3}</small>}</span> : undefined)}
        {item('plug', t('Verbindungen'), () => to('connections'), <>{s.connectors.some((c) => (c.status ?? 'ready') !== 'ready') ? <i className="dot warn" title={t('Eine Verbindung braucht eine Anmeldung')} /> : null}{s.connectors.length ? <small>{s.connectors.length}</small> : null}</>)}
        {item('clock', t('Automationen'), () => to('routines'), s.routines.some((r) => r.enabled) ? <small>{t('{n} aktiv', { n: s.routines.filter((r) => r.enabled).length })}</small> : undefined)}
        {item('brain', t('Wissen'), () => to('brain'))}
        {!slim && item('lock', t('Tresor'), () => to('vault'), s.vault.length ? <small>{s.vault.length}</small> : undefined)}
        {item('runs', t('Aktivität'), () => to('runs'), today.length ? <small>{t('{n} heute', { n: today.length })}</small> : undefined)}
        {!slim && item('term', t('Tastenkürzel'), () => { close(); dispatchEvent(new Event('tw:keys')); }, <kbd>?</kbd>)}
      </div>
      </>}
    </div>
  );
}

/* ---------------- settings page: one sub-page per section, each with its own address ---------------- */
type Section = { id: string; label: string; icon: string; scope: string; group: 'me' | 'team' };
const SECTIONS: Section[] = [
  // Your profile: applies only to you.
  { id: 'profil', label: t('Profil'), icon: 'user', scope: t('Wie du im Team erscheinst: Name und Profilbild.'), group: 'me' },
  { id: 'darstellung', label: t('Darstellung'), icon: 'sun', scope: t('Nur für dich.'), group: 'me' },
  // Only in the apps (desktop/, ios/): which server they're connected to.
  ...(inDesktop ? [{ id: 'desktop', label: t('Desktop-App'), icon: 'cloud', scope: t('Nur für die Plush-App auf diesem Mac.'), group: 'me' as const }] : []),
  ...(inIOS ? [{ id: 'desktop', label: t('iPhone-App'), icon: 'cloud', scope: t('Nur für die Plush-App auf diesem iPhone.'), group: 'me' as const }] : []),
  // On the PC: QR code the iPhone app uses to connect and log in (pair.tsx).
  ...(!inIOS ? [{ id: 'handy', label: t('Handy verbinden'), icon: 'phone', scope: t('Scann den Code mit der Plush-App auf dem iPhone. Sie verbindet sich mit diesem Server und meldet dich an.'), group: 'me' as const }] : []),
  // Claude (claude.ai, app, Claude Code) as a connector: MCP under /api/mcp (claude.tsx, server/mcp.ts).
  { id: 'claude', label: t('Claude verbinden'), icon: 'link', scope: t('Gib Claude Zugriff auf Plush: Agenten beauftragen, Gespräche lesen, Postfach und Wissen. Claude handelt dabei als du.'), group: 'me' },
  // Plush: applies to everyone on the team.
  { id: 'team', label: t('Allgemein'), icon: 'board', scope: '', group: 'team' },
  { id: 'modelle', label: t('Modelle'), icon: 'cpu', scope: t('Worauf deine Agenten laufen. Gilt für das ganze Team.'), group: 'team' },
  { id: 'freiraum', label: t('Berechtigungen'), icon: 'shield', scope: t('Wie viel deine Agenten ohne dich tun dürfen.'), group: 'team' },
  { id: 'benachrichtigungen', label: t('Benachrichtigungen'), icon: 'inbox', scope: inIOS ? t('Ton und Konfetti gelten nur hier, Telegram und Ruhezeiten für das ganze Team.') : t('Browser-Hinweise gelten nur hier, Telegram und Ruhezeiten für das ganze Team.'), group: 'team' },
  { id: 'daten', label: t('Daten'), icon: 'folder', scope: t('Verbrauch, Speicher und Sicherung.'), group: 'team' },
];
const GROUPS: [Section['group'], string][] = [['me', t('Dein Profil')], ['team', t('Plush')]];

/** models/freiraum: the views are passed in from App.tsx so settings.tsx doesn't have to import App. */
/** bare: only the section, without its own navigation (in the admin window of the wide view, which has its own sub-bar). */
export function Settings({ s, section, onKeys, models, freiraum, bare }: { s: State; section?: string; onKeys: () => void; models: ReactNode; freiraum: ReactNode; bare?: boolean }) {
  const cur = SECTIONS.find((x) => x.id === section) ?? SECTIONS.find((x) => x.id === 'team')!;
  const body = (
    <>
      {cur.id === 'profil' && <ProfileSection s={s} />}
      {cur.id === 'team' && <GeneralSection s={s} />}
      {cur.id === 'modelle' && models}
      {cur.id === 'freiraum' && freiraum}
      {cur.id === 'darstellung' && <LookSection />}
      {cur.id === 'benachrichtigungen' && <><AlertsSection /><TelegramApprovals s={s} /></>}
      {cur.id === 'daten' && <DataSection s={s} />}
      {cur.id === 'desktop' && <DesktopSection />}
      {cur.id === 'handy' && <PairSection />}
      {cur.id === 'claude' && <ClaudeSection />}
    </>
  );
  const head = (!bare || cur.scope) ? <header className="set-head"><h2>{cur.label}</h2>{cur.scope ? <p className="mut">{cur.scope}</p> : null}</header> : null;
  if (bare) return <div className="page settings bare" key={cur.id}>{head}{body}</div>;
  return (
    // Narrow (iPhone): without a section in the address the page shows only the list, with a section only the section (mobile.css).
    <div className={'page settings' + (section && SECTIONS.some((x) => x.id === section) ? ' has-sec' : '')}>
      <header className="title"><div className="grow"><h1>{t('Einstellungen')}</h1></div></header>
      <div className="set-grid">
        <nav className="set-nav" aria-label={t('Einstellungen')}>
          {GROUPS.map(([g, title]) => (
            <Fragment key={g}>
              <span className="set-nav-label">{title}</span>
              {SECTIONS.filter((x) => x.group === g).map((x) => (
                <button key={x.id} className={'nav' + (cur.id === x.id ? ' on' : '')} aria-current={cur.id === x.id ? 'page' : undefined} onClick={() => go('settings/' + x.id)}>
                  <Icon n={x.icon} size={16} /><span>{x.label}</span><span className="set-chev"><Icon n="chev" size={14} /></span>
                </button>))}
            </Fragment>))}
          <button className="nav set-keys" onClick={onKeys}><Icon n="menu" size={16} /><span>{t('Tastenkürzel')}</span><kbd>?</kbd></button>
        </nav>
        <div className="set-body" key={cur.id}>
          <button className="set-back" onClick={() => go('settings')}><span><Icon n="chev" size={16} /></span>{t('Einstellungen')}</button>
          <header className="set-head"><h2>{cur.label}</h2>{cur.scope ? <p className="mut">{cur.scope}</p> : null}</header>
          {body}
        </div>
      </div>
    </div>
  );
}

type DeskStatus = { server: string | null; servers: string[]; autostart: boolean; keepInTray: boolean; online: boolean | null; icon?: string; icons?: { id: string; label: string }[] };

/** Preview of the app icons (images: ios/scripts/make-icon.swift, main icon desktop/scripts/render-app-icon.py). */
function IconArt({ id }: { id: string }) {
  if (id === 'werkstueck') return <img className="dicon-img" src="/app-icon.png" alt="" />;
  if (id === 'glut') return <svg viewBox="0 0 40 40" className="dicon-flat"><polygon points="11,4.5 29,4.5 37.5,20 29,35.5 11,35.5 2.5,20" /><rect x="13.5" y="14.5" width="4" height="9" rx="2" /><rect x="22.5" y="14.5" width="4" height="9" rx="2" /></svg>;
  if (id === 'team') return <><span className="dicon-b1"><Bot color="violet" shape="hex" size={22} /></span><span className="dicon-b2"><Bot color="mint" shape="hex" size={22} /></span><span className="dicon-b3"><Bot color="ember" shape="hex" size={30} /></span></>;
  return <Bot color="ember" shape="hex" size={40} />;
}

/** iPhone app: pick the app icon. iOS confirms the switch with its own notice. */
function IconPicker({ st, reload }: { st: DeskStatus; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const pick = async (id: string) => {
    if (busy || id === st.icon) return;
    setBusy(id);
    try { await deskTry('set_icon', { id }); reload(); } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <section className="card">
      <h3>{t('App-Symbol')}</h3>
      <p className="mut">{t('So sieht Plush auf deinem Home-Bildschirm aus.')}</p>
      <div className="dicons" role="radiogroup" aria-label={t('App-Symbol')}>
        {st.icons!.map((x) => (
          <button key={x.id} role="radio" aria-checked={st.icon === x.id} className={'dicon-opt' + (st.icon === x.id ? ' on' : '')} disabled={!!busy} onClick={() => void pick(x.id)}>
            <span className={'dicon v-' + x.id}><IconArt id={x.id} /></span>
            <small>{x.label}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
const hostOf = (u: string) => { try { return new URL(u).host; } catch { return u; } };

/** Mac and iPhone app: connection, switch and add servers, app toggles (Mac only). All here, without a separate window. */
function DesktopSection() {
  const offline = useOffline();
  const [st, setSt] = useState<DeskStatus | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => deskTry<DeskStatus>('get_status').then(setSt, (e) => setNote({ ok: false, text: e.message }));
  useEffect(() => { void load(); }, []);

  const here = location.origin;
  const others = (st?.servers ?? []).filter((u) => u !== here && u !== st?.server);
  const live = !offline;
  const connect = async (u: string) => {
    if (busy) return;
    setBusy(u); setNote(null);
    // If it works, the app loads the other server right away. This page then disappears.
    try { const info = await deskTry<{ url: string }>('connect_server', { url: u }); setNote({ ok: true, text: t('Wechsle zu {host} …', { host: hostOf(info.url) }) }); }
    catch (e) { setNote({ ok: false, text: (e as Error).message }); setBusy(null); }
  };
  const forget = (u: string) => deskTry('forget_server', { url: u }).then(load, (e) => setNote({ ok: false, text: e.message }));
  const prefs = (p: Partial<Pick<DeskStatus, 'autostart' | 'keepInTray'>>) => st &&
    deskTry('save_prefs', { autostart: p.autostart ?? st.autostart, keepInTray: p.keepInTray ?? st.keepInTray }).then(load, (e) => toast(e.message));

  return (
    <div className="gen">
      <h3 className="gen-k">{inIOS ? t('Dieses iPhone') : t('Dieser Mac')}</h3>
      <section className="card">
        <div className="prow"><div className="prow-main static">
          <span className="grow">
            <b>{location.host}</b>
            <small>{live ? t('Verbunden, Live-Verbindung steht') : t('Getrennt, neuer Versuch läuft …')}</small>
          </span>
          <button className="btn ghost" onClick={() => void deskTry('disconnect').catch((e) => toast(e.message))}>{t('Trennen')}</button>
        </div></div>
        {st && inDesktop && <>
          <Toggle on={st.autostart} title={t('Beim Anmelden am Mac starten')} sub={t('Freigaben kommen auch an, wenn du Plush nicht geöffnet hast.')} onClick={() => void prefs({ autostart: !st.autostart })} />
          <Toggle on={st.keepInTray} title={t('In der Menüleiste bleiben')} sub={t('Fenster schließen versteckt es nur, das Symbol oben bleibt.')} onClick={() => void prefs({ keepInTray: !st.keepInTray })} />
        </>}
      </section>

      <h3 className="gen-k">{t('Server')}</h3>
      <section className="card">
        <ul className="set-devs">
          <li className="on">
            <Icon n={inIOS ? 'phone' : 'laptop'} size={16} />
            <span className="grow"><b>{location.host}</b><small><i className="dot" />{t('aktiv')}</small></span>
          </li>
          {others.map((u) => (
            <li key={u}>
              <Icon n="server" size={16} />
              <span className="grow" title={u}><b>{hostOf(u)}</b><small>{t('gespeichert')}</small></span>
              <button className="btn ghost" disabled={!!busy} onClick={() => void connect(u)}>{busy === u ? t('Wechsle …') : t('Wechseln')}</button>
              <button className="mini" aria-label={t('{name} entfernen', { name: hostOf(u) })} title={t('Aus der Liste entfernen')} onClick={() => void forget(u)}><Icon n="trash" size={14} /></button>
            </li>
          ))}
        </ul>
        <form className="set-add" onSubmit={(e) => { e.preventDefault(); if (url.trim()) void connect(url.trim()); }}>
          <input value={url} onChange={(e) => { setUrl(e.target.value); setNote(null); }} placeholder={t('Weiterer Server, z. B. https://teamwerk.firma.de')} aria-label={t('Server-Adresse')} spellCheck={false} autoCapitalize="off" />
          <button className="btn" disabled={!url.trim() || !!busy}>{busy && busy === url.trim() ? t('Prüfe …') : t('Hinzufügen')}</button>
        </form>
        {note && <p className={note.ok ? 'dnote ok' : 'dnote err'} role={note.ok ? 'status' : 'alert'}><Icon n={note.ok ? 'check' : 'x'} size={14} />{note.text}</p>}
      </section>

      {st?.icons && inIOS && <IconPicker st={st} reload={() => void load()} />}
    </div>
  );
}

/* Profile: name and picture. With a login, on the member (everyone on the team sees it); without, in your personal settings. */
function ProfileSection({ s }: { s: State }) {
  const me = useMe(s);
  const account = useAuth().session?.user.email || me.email;
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const avatar = await squareImage(f);
      if (await saveMe(s, { avatar })) toast(t('Profilbild gespeichert.'));
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  const saveName = (el: HTMLInputElement) => {
    const v = el.value.trim();
    if (v === ((me.name === 'Du' || me.name === t('Du')) && !s.me.id ? '' : me.name)) return;
    if (!v && s.me.id) { el.value = me.name; return; }
    void saveMe(s, { name: v }).then((ok) => ok && toast(t('Gespeichert.')));
  };
  return (
    <div className="gen">
      <h3 className="gen-k">{t('Profilbild')}</h3>
      <section className="card prof">
        <div className="prof-pic">
          <button className="prof-face" onClick={() => file.current?.click()} disabled={busy} aria-label={t('Profilbild ändern')} title={t('Profilbild ändern')}>
            <Face m={me} size={72} /><span className="prof-edit"><Icon n="edit" size={14} /></span>
          </button>
          <div className="grow">
            <p className="mut">{me.avatar ? t('Erscheint oben links und in der Mitgliederliste.') : t('Ohne Bild zeigen wir dein Kürzel. Ein Foto macht dich für das Team leichter erkennbar.')}</p>
            <div className="prof-actions">
              <button className="btn" onClick={() => file.current?.click()} disabled={busy}><Icon n="plus" size={14} />{me.avatar ? t('Anderes Bild') : t('Bild hochladen')}</button>
              {me.avatar && <button className="btn ghost" disabled={busy} onClick={() => void saveMe(s, { avatar: '' }).then((ok) => ok && toast(t('Profilbild entfernt.')))}>{t('Entfernen')}</button>}
            </div>
          </div>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </section>
      <h3 className="gen-k">{t('Angaben')}</h3>
      <section className="card">
        <Row title={t('Dein Name')} sub={!s.me.id ? t('Die Anmeldung ist aus. Name und Bild gelten nur für dich auf diesem Plush.') : undefined}>
          <input className="set-in" aria-label={t('Dein Name')} key={me.name} defaultValue={(me.name === 'Du' || me.name === t('Du')) && !s.me.id ? '' : me.name} placeholder={t('Dein Vorname')} maxLength={40} onBlur={(e) => saveName(e.target)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </Row>
        {account && <Row title={t('E-Mail')}><span className="set-val">{account}</span></Row>}
      </section>
      {authEnabled && (<>
        <h3 className="gen-k">{t('Konto')}</h3>
        <section className="card">
          <Row title={t('Passwort')}><button className="btn" onClick={() => setAuthMode('change')}><Icon n="key" size={14} />{t('Passwort ändern')}</button></Row>
          <Row title={t('Abmelden')} sub={account || undefined}><button className="btn danger" onClick={() => void signOut()}><Icon n="arrow" size={14} />{t('Abmelden')}</button></Row>
        </section>
      </>)}
      {authEnabled && s.me.id && <DeleteAccount s={s} />}
    </div>
  );
}

/** Delete account: you leave this Plush. What you built with the agents stays with the team. */
function DeleteAccount({ s }: { s: State }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const email = s.me.email;
  const others = s.members.filter((m) => m.id !== s.me.id);
  // Same rules as DELETE /api/me; the server checks them again.
  const blocked = (s.fixedIds ?? []).includes(s.me.id) ? t('Deine Adresse steht in der Server-Konfiguration (TEAMWERK_ALLOWED_EMAILS). Löschen geht nur dort.')
    : s.me.role === 'admin' && !others.some((m) => m.role === 'admin')
      ? (others.length ? t('Du bist die letzte Person mit Admin-Rechten. Mach zuerst jemand anderen unter „Mitglieder“ zum Admin.') : t('Du bist die einzige Person in diesem Plush. Ohne dich käme niemand mehr hinein.'))
      : '';
  const ok = typed.trim().toLowerCase() === email.toLowerCase();
  const close = () => { if (!busy) { setOpen(false); setTyped(''); } };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    try {
      await call('DELETE', '/me', { confirm: typed.trim() });
      toast(t('Dein Konto ist gelöscht.'));
      window.setTimeout(() => void signOut(), 900);
    } catch (er) { toast((er as Error).message); setBusy(false); }
  };
  return (
    <>
      <h3 className="gen-k">{t('Konto löschen')}</h3>
      <section className="card">
      <div className="prow"><div className="prow-main static">
        <span className="grow"><b>{t('Aus diesem Plush austreten')}</b><small>{blocked || t('Dein Zugang, dein Profilbild und deine persönlichen Einstellungen werden gelöscht. Agenten, Chats und Wissen bleiben beim Team.')}</small></span>
        <button className="btn danger" disabled={!!blocked} onClick={() => setOpen(true)}><Icon n="trash" size={14} />{t('Konto löschen')}</button>
      </div></div>
      {open && (
        <Sheet title={t('Konto löschen?')} close={close}>
          <form className="form sheet-form" onSubmit={submit}>
            <p className="wide mut">{t('Du verlierst sofort den Zugang zu {ws}. Das lässt sich nicht rückgängig machen. Zurück kommst du nur, wenn dich jemand mit Admin-Rechten neu einlädt.', { ws: s.settings.workspace })}</p>
            <ul className="wide del-list">
              <li><Icon n="x" size={13} />{t('Gelöscht: dein Zugang, Profilbild, Darstellung und Gelesen-Stand')}</li>
              <li><Icon n="check" size={13} />{t('Bleibt beim Team: Agenten, Chats, Automationen, Wissen und Tresor')}</li>
            </ul>
            <label className="wide">{t('Tipp zur Bestätigung deine E-Mail-Adresse ein')}<input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={email} autoComplete="off" spellCheck={false} autoCapitalize="off" /></label>
            <div className="wide actions"><button className="btn danger" disabled={!ok || busy}>{busy ? <i className="spin" /> : <Icon n="trash" size={14} />}{t('Endgültig löschen')}</button><button type="button" className="btn ghost" disabled={busy} onClick={close}>{t('Abbrechen')}</button></div>
          </form>
        </Sheet>
      )}
    </section>
    </>
  );
}

/** Allgemein: one account row, appearance as plain rows, the team name. Same calm shape as a settings app. */
function GeneralSection({ s }: { s: State }) {
  return (
    <div className="gen">
      <h3 className="gen-k">{t('Konto')}</h3>
      <AccountCard s={s} />
      <h3 className="gen-k">{t('Erscheinungsbild')}</h3>
      <AppearanceCard />
      <h3 className="gen-k">{t('Team')}</h3>
      <TeamCard s={s} />
    </div>
  );
}

function AccountCard({ s }: { s: State }) {
  const me = useMe(s);
  const account = useAuth().session?.user.email || me.email;
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const blank = (me.name === 'Du' || me.name === t('Du')) && !s.me.id;
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const avatar = await squareImage(f);
      if (await saveMe(s, { avatar })) toast(t('Profilbild gespeichert.'));
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  const saveName = (el: HTMLInputElement) => {
    const v = el.value.trim();
    if (v === (blank ? '' : me.name)) return;
    if (!v && s.me.id) { el.value = me.name; return; }
    void saveMe(s, { name: v }).then((ok) => ok && toast(t('Gespeichert.')));
  };
  return (
    <section className="card gen-acct">
      <button className="gen-face" onClick={() => file.current?.click()} disabled={busy} aria-label={t('Profilbild ändern')} title={t('Profilbild ändern')}>
        <Face m={me} size={40} />
      </button>
      <span className="gen-who">
        <input className="gen-name" aria-label={t('Dein Name')} key={me.name} defaultValue={blank ? '' : me.name} placeholder={t('Dein Vorname')} maxLength={40} onBlur={(e) => saveName(e.target)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {account && <small>{account}</small>}
      </span>
      {authEnabled && <button className="btn ghost" onClick={() => setAuthMode('change')}>{t('Passwort ändern')}</button>}
      {authEnabled && <button className="btn ghost" onClick={() => void signOut()}>{t('Abmelden')}</button>}
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
    </section>
  );
}

function AppearanceCard() {
  const p = usePrefs();
  const themeLabel = (id: string) => (id === 'system' ? t('System folgen') : THEMES.find(([v]) => v === id)?.[2] ?? id);
  return (
    <section className="card">
      <Row title={t('Sprache')}>
        <Select label={t('Sprache')} variant="bare" value={lang} options={LANGS.map((l) => ({ value: l.id, label: l.label }))} onChange={(v) => setLang(v as Lang)} />
      </Row>
      <Row title={t('Design')}>
        <Select label={t('Design')} variant="bare" value={p.theme} options={THEMES.map(([id]) => ({ value: id, label: themeLabel(id) }))} onChange={(theme) => setPrefs({ theme: theme as Theme })} />
      </Row>
      <Row title={t('Akzent')}>
        <div className="dots" role="group" aria-label={t('Akzent')}>{ACCENTS.map((a) => (
          <button key={a.id} aria-label={a.label} title={a.label} aria-pressed={p.accent === a.id} className={p.accent === a.id ? 'on' : ''} style={{ ['--a' as any]: a.hex }} onClick={() => setPrefs({ accent: a.id })} />))}
        </div>
      </Row>
    </section>
  );
}

function TeamCard({ s }: { s: State }) {
  const admin = canAdmin(s);
  const saveWorkspace = (el: HTMLInputElement) => {
    const v = el.value.trim();
    if (!v) { el.value = s.settings.workspace; return; }
    if (v !== s.settings.workspace) act(call('PATCH', '/settings', { workspace: v })).then((r) => r && toast(t('Gespeichert.')));
  };
  return (
    <section className="card">
      <AdminOnly s={s} what="den Namen" />
      <Row title={t('Firma oder Projekt')}>
        <input className="set-in" aria-label={t('Firma oder Projekt')} key={s.settings.workspace} defaultValue={s.settings.workspace} placeholder={t('z. B. Beispiel GmbH')} maxLength={60} disabled={!admin} onBlur={(e) => saveWorkspace(e.target)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </Row>
      <TeamPicture s={s} />
    </section>
  );
}

/* Team picture on invitations (server/invitecard.ts): one row, the picture itself is the button. */
function TeamPicture({ s }: { s: State }) {
  const admin = canAdmin(s);
  const pic = s.settings.picture || '';
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const save = async (picture: string, ok: string) => {
    setBusy(true);
    const r = await act(call('PATCH', '/settings', { picture }));
    setBusy(false);
    if (r) toast(ok);
  };
  const pick = async (f?: File) => {
    if (!f) return;
    try { await save(await squareImage(f, 320), t('Teambild gespeichert.')); } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  return (
    <Row title={t('Teambild')}>
      <span className="gen-team">
        <button className="gen-face" onClick={() => file.current?.click()} disabled={busy || !admin} aria-label={t('Teambild ändern')} title={admin ? t('Teambild ändern') : undefined}>
          {pic ? <Face m={{ name: s.settings.workspace, email: '', avatar: pic }} size={28} /> : <Bot color="sun" seed="chief" size={28} />}
        </button>
        {admin && pic && <button className="btn ghost" disabled={busy} onClick={() => void save('', t('Teambild entfernt.'))}>{t('Entfernen')}</button>}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      </span>
    </Row>
  );
}

function LookSection() {
  const p = usePrefs();
  return (
    <div className="gen">
      <h3 className="gen-k">{t('Aussehen')}</h3>
      <section className="card">
      <Row title={t('Sprache')} sub={lang === 'en' ? 'Sprache' : 'Language'}><Seg label={t('Sprache')} value={lang} options={LANGS.map((l) => [l.id, l.label] as [Lang, string])} onChange={setLang} /></Row>
      <Row title={t('Design')} sub={t('Folgt sonst dem Betriebssystem.')}><Seg label={t('Design')} value={p.theme} options={THEMES.map(([th, ic, l]) => [th, l, ic])} onChange={(theme) => setPrefs({ theme })} /></Row>
      <Row title={t('Akzentfarbe')} sub={t('Für Fokus, Links und alles, was gerade arbeitet.')}>
        <div className="dots big">{ACCENTS.map((a) => (
          <button key={a.id} aria-label={a.label} title={a.label} aria-pressed={p.accent === a.id} className={p.accent === a.id ? 'on' : ''} style={{ ['--a' as any]: a.hex }} onClick={() => setPrefs({ accent: a.id })} />))}
        </div>
      </Row>
      <Row title={t('Textgröße')} sub={t('Wie groß die Nachrichten im Chat sind.')}><Seg label={t('Textgröße')} value={p.textSize} options={[['s', t('Klein')], ['m', t('Normal')], ['l', t('Groß')], ['xl', t('Sehr groß')]]} onChange={(textSize) => setPrefs({ textSize })} /></Row>
      <Row title={t('Dichte')} sub={t('Kompakt zeigt mehr auf einmal.')}><Seg label={t('Dichte')} value={p.density} options={[['cozy', t('Bequem')], ['compact', t('Kompakt')]]} onChange={(density) => setPrefs({ density })} /></Row>
      <Row title={t('Bewegung')} sub={t('Ruhig schaltet Animationen und Übergänge ab.')}><Seg label={t('Bewegung')} value={p.motion} options={[['auto', t('Normal')], ['calm', t('Ruhig')]]} onChange={(motion) => setPrefs({ motion })} /></Row>
      <Toggle on={p.sleepy} title={t('Nachtruhe für Agenten')} sub={t('Zwischen 22 und 6 Uhr bewegen sich freie Agenten ruhiger. Wer arbeitet, bleibt wach.')} onClick={() => setPrefs({ sleepy: !p.sleepy })} />
    </section>
    </div>
  );
}

function AlertsSection() {
  const p = usePrefs();
  const perm = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  const [, force] = useState(0);
  const toggleDesktop = async () => {
    if (p.desktop) return setPrefs({ desktop: false });
    const ok = await askDesktop();
    force((n) => n + 1);
    if (ok) setPrefs({ desktop: true }); else toast(perm === 'unsupported' ? t('Dieser Browser kann keine Benachrichtigungen.') : t('Benachrichtigungen sind im Browser blockiert. Erlaub sie in den Website-Einstellungen.'));
  };
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <div className="gen">
      {/* In the iPhone app, notifications and the badge number come natively (ios/Notifier.swift): hide the browser toggles. */}
      <h3 className="gen-k">{inIOS ? t('In dieser App') : t('In diesem Browser')}</h3>
      <section className="card">
      {!inIOS && <Toggle on={p.desktop && perm === 'granted'} title={t('Desktop-Benachrichtigungen')} onClick={toggleDesktop}
        sub={perm === 'denied' ? t('Im Browser blockiert. Erlaub sie in den Website-Einstellungen.') : t('Neue Freigaben, fertige Läufe und Fehler, solange Plush im Hintergrund ist.')} />}
      <Toggle on={p.sound} title={t('Ton bei neuer Freigabe')} sub={t('Ein kurzer, leiser Zweiklang.')} onClick={() => { setPrefs({ sound: !p.sound }); if (!p.sound) chime(); }}>
        <button className="btn ghost small" onClick={chime}><Icon n="play" size={12} />{t('Anhören')}</button>
      </Toggle>
      {!inIOS && <Toggle on={p.favicon} title={t('Zähler im Tab-Symbol')} sub={t('Offene Freigaben und neue Antworten erscheinen am Symbol im Browser-Tab.')} onClick={() => setPrefs({ favicon: !p.favicon })} />}
      <Toggle on={p.confetti} title={t('Konfetti bei leerem Postfach')} sub={t('Kleine Belohnung, wenn du die letzte Anfrage entschieden hast.')} onClick={() => setPrefs({ confetti: !p.confetti })}>
        <button ref={btn} className="btn ghost small" onClick={() => confetti(btn.current)}>{t('Ausprobieren')}</button>
      </Toggle>
    </section>
    </div>
  );
}

/** Approvals on the phone: Yes/No right in Telegram. Only on and off here; bot and chat are connected under connections (telegram.tsx). */
export function TelegramApprovals({ s }: { s: State }) {
  const n = s.settings.notify ?? { telegram: false, chatId: '' };
  const has = !!s.settings.hasTelegramToken;
  const admin = canAdmin(s);
  const ready = has && !!n.chatId;
  return (
    <div className="gen">
      <h3 className="gen-k">{t('Freigaben per Telegram')}</h3>
      <section className="card tg-ap">
      <AdminOnly s={s} what="Telegram" />
      <Toggle on={ready && n.telegram} disabled={!ready || !admin} title={t('Freigaben aufs Handy')} onClick={() => act(call('PATCH', '/settings', { notify: { telegram: !n.telegram } }))}
        sub={ready ? t('Ja und Nein direkt in Telegram. In Gruppen kann jedes Mitglied freigeben.') : has ? t('Erst deinen Chat mit dem Bot verbinden.') : t('Erst den Telegram-Bot und deinen Chat verbinden.')} />
      {!ready && <div className="set-need"><SetupLink to="telegram" /></div>}
    </section>
    </div>
  );
}

export function QuietSection({ s }: { s: State }) {
  const q = s.settings.quiet ?? { on: false, from: '22:00', to: '07:00' };
  const tg = !!s.settings.hasTelegramToken && !!s.settings.notify?.chatId;
  const admin = canAdmin(s);
  // Our own copy of the times: otherwise the field jumps back while typing until the server has answered.
  const [ft, setFt] = useState({ from: q.from, to: q.to });
  useEffect(() => setFt({ from: q.from, to: q.to }), [q.from, q.to]);
  const set = (b: Partial<typeof q>) => act(call('PATCH', '/settings', { quiet: { ...q, ...b } }));
  // Send both times from the local copy: otherwise a second field reset the first one before the server has answered.
  const time = (k: 'from' | 'to', v: string) => { if (!v) return; const next = { ...ft, [k]: v }; setFt(next); if (v !== q[k]) set(next); };
  const held = s.approvals.filter((a: any) => a.tgHeld && a.status === 'open').length;
  const m = new Date().getHours() * 60 + new Date().getMinutes();
  const [f, to] = [q.from, q.to].map((x) => { const [h, mm] = x.split(':').map(Number); return h * 60 + mm; });
  const now = q.on && f !== to && (f < to ? m >= f && m < to : m >= f || m < to);
  return (
    <div className="gen">
      <h3 className="gen-k">{t('Ruhezeiten für Telegram und Anrufe')}</h3>
      <section className="card">
      <AdminOnly s={s} what="die Ruhezeiten" />
      <Toggle on={q.on} title={t('Nachts stumm')} disabled={!admin} onClick={() => set({ on: !q.on })}
        sub={!tg ? t('Gilt für Freigaben per Telegram und für Anrufe.') : t('Freigaben warten im Postfach und kommen gesammelt aufs Handy, sobald die Ruhezeit endet. Angerufen wird in der Ruhezeit nie.')}>
        <div className="times">
          <label>{t('von')}<input type="time" value={ft.from} disabled={!admin} onChange={(e) => time('from', e.target.value)} /></label>
          <label>{t('bis')}<input type="time" value={ft.to} disabled={!admin} onChange={(e) => time('to', e.target.value)} /></label>
          {now && <span className="pill waiting">{t('gerade Ruhezeit')}{held ? ' · ' + tn(held, '{n} wartet', '{n} warten') : ''}</span>}
        </div>
      </Toggle>
      <p className="mut small">{t('Die Agenten arbeiten weiter. Der Freiraum gilt wie immer. Uhrzeit des Servers.')}</p>
    </section>
    </div>
  );
}

function DataSection({ s }: { s: State }) {
  const [st, setSt] = useState<{ bytes: number; messages: number; runs: number; tz: string } | null>(null);
  useEffect(() => { call('GET', '/stats').then(setSt, () => {}); }, [s.runs.length]);
  const since = Date.now() - 30 * 864e5;
  const runs = s.runs.filter((r) => r.startedAt > since);
  const cost = runs.reduce((n, r) => n + (r.costUsd ?? 0), 0);
  const tokens = runs.reduce((n, r) => n + (r.tokens ?? 0), 0);
  const errors = runs.filter((r) => r.status === 'error').length;
  const per = s.agents.map((a) => ({ a, n: runs.filter((r) => r.agentId === a.id).length, c: runs.filter((r) => r.agentId === a.id).reduce((x, r) => x + (r.costUsd ?? 0), 0) })).filter((x) => x.n).sort((x, y) => y.c - x.c || y.n - x.n);
  const max = Math.max(...per.map((x) => x.c), 0.0001);
  const api = s.settings.provider === 'apikey';
  const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`);
  return (
    <div className="gen">
      <h3 className="gen-k">{t('letzte 30 Tage')}</h3>
      <section className="card">
      <div className="stats facts">
        <div className="stat"><b>{runs.length}</b><span>{t('Läufe')}</span></div>
        <div className="stat"><b>{compact(tokens)}</b><span>Tokens</span></div>
        <div className="stat" title={api ? t('Abgerechnet über deinen API-Key') : t('Was die Läufe über die API gekostet hätten. Mit Abo zahlst du nichts extra.')}><b>{money(cost)}</b><span>{api ? t('Kosten') : t('API-Wert, im Abo enthalten')}</span></div>
        <div className="stat"><b>{runs.length ? Math.round(((runs.length - errors) / runs.length) * 100) : 100} %</b><span>{t('ohne Fehler')}</span></div>
      </div>
      {per.length > 0 && (
        <div className="bars">{per.slice(0, 6).map(({ a, n, c }) => (
          <div className="bar" key={a.id}>
            <span className="who"><Bot color={a.color} seed={a.id} size={20} />{a.name}</span>
            <span className="track"><i style={{ width: `${Math.max(3, (c / max) * 100)}%` }} className={`c-${a.color}`} /></span>
            <small className="mono">{n} · {money(c)}</small>
          </div>))}
        </div>
      )}
      <div className="row data-row">
        <span className="grow mut small">{st ? t('Datenbank {size} · {m} Nachrichten · {r} Läufe gespeichert · Zeitzone des Servers {tz}', { size: size(st.bytes), m: st.messages, r: st.runs, tz: st.tz }) : ' '}</span>
        {canAdmin(s) && <a className="btn ghost small" href="/api/export" download onClick={(e) => { e.currentTarget.href = withToken('/api/export'); }}><Icon n="file" size={14} />{t('Sicherung herunterladen')}</a>}
      </div>
      <p className="faint small">{canAdmin(s) ? <>{t('Die Sicherung enthält Agenten, Gespräche, Automationen und Wissen. Schlüssel und Token bleiben in dieser Datei:')} <code>data/secrets.json</code></> : t('Sicherungen laden nur Admins herunter.')}</p>
    </section>
    </div>
  );
}
