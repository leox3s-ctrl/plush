import { useEffect, useRef, type ReactNode } from 'react';
import './slim-settings.css';
import { openAsks, statusOf, threadsOf, threadOf, type State, type AgentT } from './api';
import { Bot, Icon } from './ui';
import { go, openPanelView } from './bus';
import { setPrefs } from './prefs';
import { openTask } from './task';
import { restartSetup } from './onboarding';
import { agentPath } from './threads';
import { inDesktop, inIOS } from './desktop';
import { t } from './i18n';

/* The action list of the wide view: the same list behind „/“ in the input field and behind ⌘K.
   Plus the admin sections, so menu, list and window use the same names. */

type Sec = [string, string, string];
/** Sections of the settings window (address still #/verwaltung/…): one short list, in nav order.
    Same shape as a calm settings app: general, subscription, permissions, connections, vault, usage, this computer, updates. */
export const VW_NAV: Sec[] = [
  ['allgemein', 'gear', t('Allgemein')],
  ['modelle', 'cpu', t('Modelle')],
  ['freiraum', 'shield', t('Berechtigungen')],
  ['verbindungen', 'plug', t('Verbindungen')],
  ['tresor', 'lock', t('Tresor')],
  ['laeufe', 'trend', t('Nutzung')],
  ...(inDesktop || inIOS ? [['desktop', inIOS ? 'phone' : 'laptop', inIOS ? t('iPhone-App') : t('Computer')] as Sec] : []),
  ['updates', 'refresh', t('Updates')],
];
/** Still open in the window from search and old links, just not listed in the nav. */
export const VW_MORE: Sec[] = [
  ['automationen', 'clock', t('Automationen')],
  ['wissen', 'book', t('Wissen')],
  ['daten', 'folder', t('Daten')],
  ['benachrichtigungen', 'bell', t('Benachrichtigungen')],
  ['profil', 'user', t('Profil')],
  ['darstellung', 'sun', t('Darstellung')],
  ...(!inIOS ? [['handy', 'phone', t('Handy verbinden')] as Sec] : []),
  ['claude', 'link', t('Claude verbinden')],
];
/** Kept for older callers: the nav as one group. */
export const VW: { g: string; items: Sec[] }[] = [{ g: t('Einstellungen'), items: VW_NAV }];
/** Sections that still open in the settings window but have no entry in the nav (members via „Teamkollegen einladen“, group chats only via old links). */
const VW_MENU = ['mitglieder', 'gruppen'];
/** Former search hits outside the nav; kept so older imports still resolve. */
export const VW_EXTRA: Sec[] = [['mitglieder', 'user', t('Mitglieder')]];
/** Search words per section: what's in it, so a search also finds „Telegram“ or „Updates“. */
export const VW_WORDS: Record<string, string> = {
  allgemein: t('Firma Projekt Name Teambild Logo Updates Version aktualisieren'),
  gruppen: t('Gruppen Gruppenchat Teams Leitung'),
  modelle: t('Modell Anbieter Claude Abo API-Key Schlüssel Anthropic OpenAI OpenRouter Ollama Endpunkt'),
  freiraum: t('Freiraum Autonomie Freigabe erlauben Regeln Prüfer automatisch'),
  benachrichtigungen: t('Benachrichtigungen Ton Konfetti Browser Telegram Anruf Telefon Twilio Ruhezeiten'),
  daten: t('Daten Nutzung Verbrauch Kosten Speicher Sicherung Backup Export löschen'),
  laeufe: t('Läufe Statistik Kosten Arbeitsstunden Stundenzettel Aktivität'),
  automationen: t('Automationen Zeitplan Webhook wiederkehrend'),
  wissen: t('Wissen Seiten Notizen Betrieb'),
  profil: t('Profil Name Profilbild Foto Passwort Abmelden Konto'),
  darstellung: t('Darstellung Sprache Deutsch Englisch Design hell dunkel Akzentfarbe Bewegung'),
  desktop: t('App Computer Server Autostart Symbol Menüleiste'),
  updates: t('Updates Version aktualisieren'),
  handy: t('Handy iPhone QR-Code App verbinden'),
  claude: t('Claude MCP Konnektor claude.ai Claude Code'),
  mitglieder: t('Mitglieder einladen Einladung Rollen Admin Team'),
  verbindungen: t('Verbindungen Dienste Gmail Kalender Notion Slack Composio Mail'),
  tresor: t('Tresor Logins Passwörter Schlüssel'),
};
/** Work pages (#/arbeit/<bereich>): kept for older callers (mobile list). Runs, automations and knowledge now open in the settings window. */
export const ARBEIT: Sec[] = [['postfach', 'soft-postfach', t('Postfach')], ['aufgaben', 'soft-aufgaben', t('Aufgaben')], ['laeufe', 'soft-laeufe', t('Läufe & Statistik')], ['automationen', 'soft-automationen', t('Automationen')], ['wissen', 'soft-wissen', t('Wissen')]];
/** Moved from the work pages into the settings window. */
export const VW_MOVED = new Set(['laeufe', 'automationen', 'wissen']);
/** What still opens as its own page (command palette, old links). */
export const ARBEIT_IDS = new Set(['postfach', 'aufgaben', 'aktivitaet', 'freigaben']);
/** Every section a #/arbeit/… address can show (narrow has no settings window, there the moved ones stay pages). */
export const ARBEIT_PAGES = new Set([...ARBEIT_IDS, ...VW_MOVED]);
export const VW_IDS = new Set([...VW_NAV.map((x) => x[0]), ...VW_MORE.map((x) => x[0]), ...VW_MENU]);
/** Opens a section: work as a page, everything else in the settings window. */
export const vw = (sec: string) => go((ARBEIT_IDS.has(sec.split('/')[0]) ? 'arbeit/' : 'verwaltung/') + sec);

/** Old addresses lead into the settings window: [section, sub-address]. */
const SETTINGS: Record<string, string> = { team: 'allgemein', profil: 'profil', darstellung: 'darstellung', modelle: 'modelle', freiraum: 'freiraum', benachrichtigungen: 'benachrichtigungen', daten: 'daten', desktop: 'desktop' };
export function legacyRoute(route: string, arg?: string): [string, string?] | null {
  switch (route) {
    case 'inbox': return ['postfach'];
    case 'tasks': return ['aufgaben'];
    case 'activity': return ['aktivitaet'];
    case 'runs': return ['laeufe', arg];
    case 'routines': return ['automationen'];
    case 'brain': return ['wissen'];
    case 'groups': return ['gruppen'];
    case 'mitglieder': return ['mitglieder'];
    case 'connections': return ['verbindungen', arg];
    case 'vault': return ['tresor'];
    case 'provider': return ['modelle'];
    case 'freiraum': case 'autopilot': return ['freiraum'];
    case 'settings': return [SETTINGS[arg ?? ''] ?? 'allgemein'];
    // #/arbeit/laeufe|automationen|wissen[/…] (older links inside pages) now open in the settings window.
    // The caller only passes two parts, so the sub-address (run, knowledge page) comes from the address itself.
    case 'arbeit': return arg && VW_MOVED.has(arg) ? [arg, location.hash.replace(/^#\/?/, '').split('/')[2] || undefined] : null;
    default: return null;
  }
}

/* Windows and dialogs that the shell (App.tsx) opens. */
export const openKeys = () => dispatchEvent(new Event('tw:keys'));
export const openPalette = () => dispatchEvent(new Event('tw:palette'));
export const isLight = () => document.documentElement.dataset.theme === 'light';
/** Toggle light and dark directly (System can still be picked under Verwaltung → Darstellung). */
export const toggleTheme = () => setPrefs({ theme: isLight() ? 'dark' : 'light' });

/** The input field currently visible: ⌘K can start a voice message, pick a file or prefill text through it. */
export type ComposerHook = { agent: AgentT; fill: (t: string) => void; voice: () => void; pick: () => void };
let active: ComposerHook | null = null;
export const setActiveComposer = (c: ComposerHook | null, prev?: ComposerHook | null) => { if (c || active === prev) active = c; };
const fill = (txt: string) => (active ? active.fill(txt) : go('home'));

export type Act = { id: string; icon?: string; agent?: AgentT; label: string; sub?: string; badge?: string; kbd?: string; tone?: 'acc' | 'bad'; run: () => void };
export type ActGroup = { title: string; items: Act[] };

const STL = { running: t('arbeitet'), waiting: t('braucht dich'), idle: t('bereit') };

/** All actions; agent = the agent of the open chat (for templates and details), chats = also chats to jump to (⌘K). */
export function actionGroups(s: State, o: { agent?: AgentT; chats?: boolean } = {}): ActGroup[] {
  const open = openAsks(s).length;
  const a = o.agent ?? active?.agent;
  const out: ActGroup[] = [];
  if (o.chats) {
    const chief = s.agents.find((x) => x.isChief);
    const agents = [...(chief ? [chief] : []), ...s.agents.filter((x) => !x.isChief)];
    const items: Act[] = agents.map((x) => { const st = statusOf(s, x.id); return { id: 'a:' + x.id, agent: x, label: x.name, sub: x.isChief ? t('Koordination') : x.role, badge: st === 'idle' ? undefined : STL[st], tone: st === 'waiting' ? 'acc' : undefined, run: () => go(agentPath(s, x.id)) }; });
    for (const g of s.groups ?? []) items.push({ id: 'g:' + g.id, icon: 'chat', label: g.title, sub: t('Gruppenchat') + ' · ' + g.members.map((m) => s.agents.find((y) => y.id === m.agentId)?.name).filter(Boolean).join(', '), run: () => go('g/' + g.id) });
    // Your own conversations with content, so „Chats durchsuchen“ also finds topics.
    for (const x of agents) for (const th of threadsOf(s, x.id)) if (!th.main && !th.routineId && s.messages.some((m) => m.agentId === x.id && threadOf(m) === th.id)) items.push({ id: 't:' + th.id, agent: x, label: th.title, sub: t('Gespräch mit {name}', { name: x.name }), run: () => go(`a/${x.id}/${th.id}`) });
    out.push({ title: t('Chats'), items });
  }
  if (a?.starters?.length) out.push({ title: t('Vorlagen von {name}', { name: a.name }), items: a.starters.map((st, i) => ({ id: 'st' + i, icon: 'spark', label: st.replace(/\s*…\s*$/, ' …'), run: () => fill(st.replace(/…\s*$/, '')) })) });
  out.push({ title: t('Schreiben'), items: [
    { id: 'task', icon: 'target', label: t('Neue Aufgabe'), sub: t('Endergebnis beschreiben, der Agent plant den Weg und fragt nach'), run: openTask },
    { id: 'voice', icon: 'mic', label: t('Sprachnachricht'), sub: t('Aufnehmen, wird auf deinem Server verschriftet'), run: () => (active ? active.voice() : go('home')) },
    { id: 'file', icon: 'clip', label: t('Datei anhängen'), sub: t('Oder einfach ins Feld ziehen'), run: () => (active ? active.pick() : go('home')) },
    { id: 'auto', icon: 'clock', label: t('Als Automation planen'), sub: t('Werktags, täglich, wöchentlich oder per Webhook'), run: () => fill(t('Leg eine Automation an: ')) },
    { id: 'note', icon: 'book', label: t('Als Wissen notieren'), sub: t('Dauerhaft fürs ganze Team'), run: () => fill(t('Notier als Wissen: ')) },
  ] });
  const screens = s.agents.filter((x) => x.tools.includes('computer'));
  out.push({ title: t('Team'), items: [
    { id: 'hire', icon: 'plus', label: t('Agent einstellen'), sub: t('Aus einer Vorlage oder als eigene Stelle'), run: () => go('hire') },
    { id: 'group', icon: 'chat', label: t('Gruppenchat starten'), sub: t('Agenten mit Rollen miteinander reden lassen'), run: () => go('g/new') },
    ...(a ? [{ id: 'agent', icon: 'user', label: t('{name} ansehen und bearbeiten', { name: a.name }), sub: t('Werkzeuge, Freiraum, Modell, E-Mail, Tresor'), run: () => { go(`a/${a.id}/setup`); openPanelView(a.id, 'main'); } }] : []),
    ...screens.map((x) => ({ id: 'scr:' + x.id, icon: 'laptop', label: t('Rechner von {name}', { name: x.name }), sub: t('Live zusehen oder eingreifen'), run: () => go(`a/${x.id}/screen`) })),
    { id: 'setup', icon: 'shuffle', label: t('Einrichtung wiederholen'), sub: t('Business, Vorschläge und Einstellungen'), run: () => restartSetup(s) },
  ] });
  out.push({ title: t('Überblick'), items: [
    { id: 'postfach', icon: 'inbox', label: t('Postfach'), sub: t('Neue Anfragen und Nachrichten deiner Agenten'), badge: open ? t('{n} offen', { n: open }) : undefined, tone: open ? 'acc' : undefined, run: () => vw('postfach') },
    { id: 'aufgaben', icon: 'task', label: t('Aufgaben'), sub: t('Was läuft, was fertig ist'), run: () => vw('aufgaben') },
    { id: 'aktivitaet', icon: 'pulse', label: t('Aktivität'), sub: t('Alles, was dein Team getan hat'), run: () => vw('aktivitaet') },
    { id: 'laeufe', icon: 'trend', label: t('Nutzung'), sub: t('Läufe & Statistik: Kosten, Arbeitsstunden, Stundenzettel'), run: () => vw('laeufe') },
    { id: 'automationen', icon: 'clock', label: t('Automationen'), sub: t('{n} aktiv · Zeitpläne und Webhooks', { n: s.routines.filter((r) => r.enabled).length }), run: () => vw('automationen') },
    { id: 'wissen', icon: 'book', label: t('Wissen'), sub: t('Was das Team über deinen Betrieb weiß'), run: () => vw('wissen') },
    { id: 'gruppen', icon: 'chat', label: t('Gruppenchats'), sub: t('Alle Runden mit Rollen'), run: () => vw('gruppen') },
  ] });
  out.push({ title: t('Einrichten'), items: [
    { id: 'verbindungen', icon: 'plug', label: t('Dienst verbinden'), sub: t('Gmail, Kalender, Drive und rund 170 weitere'), run: () => vw('verbindungen') },
    { id: 'tresor', icon: 'lock', label: t('Tresor'), sub: t('Logins und Schlüssel für Agenten'), run: () => vw('tresor') },
    { id: 'modelle', icon: 'cpu', label: t('Modelle'), sub: t('Abo, Token, API-Key oder eigener Endpunkt'), run: () => vw('modelle') },
    { id: 'freiraum', icon: 'shield', label: t('Berechtigungen'), sub: t('Freiraum: wie viel Agenten ohne dich dürfen'), run: () => vw('freiraum') },
    { id: 'mitglieder', icon: 'user', label: t('Teamkollegen einladen'), sub: t('Mitglieder: Menschen in dein Plush holen'), run: () => vw('mitglieder') },
    { id: 'benachrichtigungen', icon: 'bell', label: t('Benachrichtigungen'), sub: t('Browser, Telegram, Ruhezeiten'), run: () => vw('benachrichtigungen') },
    { id: 'allgemein', icon: 'gear', label: t('Einstellungen'), sub: t('Allgemein, Konto, Erscheinungsbild, Firma'), kbd: '⌘,', run: () => vw('allgemein') },
    { id: 'updates', icon: 'refresh', label: t('Updates'), sub: t('Version prüfen und aktualisieren'), run: () => vw('updates') },
    { id: 'daten', icon: 'folder', label: t('Daten'), sub: t('Verbrauch, Speicher und Sicherung'), run: () => vw('daten') },
    { id: 'profil', icon: 'user', label: t('Profil'), sub: t('Name, Profilbild, Passwort'), run: () => vw('profil') },
    { id: 'darstellung', icon: 'sun', label: t('Darstellung'), sub: t('Sprache, Design, Akzentfarbe'), run: () => vw('darstellung') },
    ...(inDesktop || inIOS ? [{ id: 'desktop', icon: inIOS ? 'phone' : 'laptop', label: inIOS ? t('iPhone-App') : t('Computer'), sub: t('Server und App-Einstellungen'), run: () => vw('desktop') }] : []),
    ...(!inIOS ? [{ id: 'handy', icon: 'phone', label: t('Handy verbinden'), sub: t('QR-Code für die Plush-App'), run: () => vw('handy') }] : []),
    { id: 'claude', icon: 'link', label: t('Claude verbinden'), sub: t('Plush als Konnektor in Claude'), run: () => vw('claude') },
    { id: 'keys', icon: 'term', label: t('Tastenkürzel'), run: openKeys },
    { id: 'theme', icon: 'moon', label: t('Hell / Dunkel umschalten'), run: toggleTheme },
  ] });
  return out;
}

/** Filters by text (name and description). */
export function filterGroups(groups: ActGroup[], q: string): ActGroup[] {
  const t = q.trim().toLowerCase();
  if (!t) return groups;
  return groups.map((g) => ({ ...g, items: g.items.filter((x) => (x.label + ' ' + (x.sub ?? '')).toLowerCase().includes(t)) })).filter((g) => g.items.length);
}

/** The list itself: groups with a heading, one row per action. idx counts across all groups. */
export function ActionList({ groups, idx, setIdx, pick, foot }: { groups: ActGroup[]; idx: number; setIdx: (i: number) => void; pick: (a: Act) => void; foot?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('.g2-opt.on')?.scrollIntoView({ block: 'nearest' }); }, [idx]);
  let n = 0;
  return (
    <div ref={box} role="listbox">
      {groups.map((g) => (
        <div key={g.title}>
          <div className="g2-ph"><span>{g.title}</span></div>
          {g.items.map((x) => {
            const i = n++;
            return (
              <button key={x.id} role="option" aria-selected={i === idx} className={'g2-opt' + (i === idx ? ' on' : '')} onMouseEnter={() => setIdx(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x)}>
                {x.agent ? <span className="g2-oav"><Bot color={x.agent.color} seed={x.agent.id} size={28} /></span> : <span className="g2-oic"><Icon n={x.icon ?? 'arrow'} size={15} /></span>}
                <span className="tx"><b>{x.label}</b>{x.sub && <small>{x.sub}</small>}</span>
                {x.badge ? <span className={'g2-rt' + (x.tone ? ' ' + x.tone : '')}>{x.badge}</span> : x.kbd ? <span className="g2-rt"><kbd>{x.kbd}</kbd></span> : null}
              </button>
            );
          })}
        </div>
      ))}
      {!groups.length && <div className="g2-ph"><span>{t('Nichts gefunden.')}</span></div>}
      {foot}
    </div>
  );
}
export const flat = (groups: ActGroup[]) => groups.flatMap((g) => g.items);
