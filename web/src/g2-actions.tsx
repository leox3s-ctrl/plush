import { useEffect, useRef, type ReactNode } from 'react';
import { openAsks, statusOf, threadsOf, threadOf, type State, type AgentT } from './api';
import { Bot, Icon } from './ui';
import { go } from './bus';
import { setPrefs } from './prefs';
import { openTask } from './task';
import { restartSetup } from './onboarding';
import { agentPath } from './threads';
import { inDesktop, inIOS } from './desktop';

/* Die Aktionsliste der breiten Ansicht: dieselbe Liste hinter „/“ im Eingabefeld und hinter ⌘K.
   Dazu die Bereiche der Verwaltung, damit Menü, Liste und Fenster dieselben Namen benutzen. */

/** Bereiche des Einstellungen-Fensters (Adresse weiter #/verwaltung/…), in der Reihenfolge der Unterleiste.
    Was schon im Teamwerk-Menü oben links steht (Mitglieder, Verbindungen, Tresor, Tastenkürzel), fehlt hier absichtlich. */
export const VW: { g: string; items: [string, string, string][] }[] = [
  { g: 'Team', items: [['allgemein', 'board', 'Allgemein'], ['agenten', 'smile', 'Agenten'], ['gruppen', 'chat', 'Gruppenchats'], ['modelle', 'cpu', 'Modelle']] },
  { g: 'Regeln', items: [['freiraum', 'shield', 'Freiraum'], ['benachrichtigungen', 'bell', 'Benachrichtigungen'], ['daten', 'runs', 'Daten & Nutzung']] },
  { g: 'Für mich', items: [['profil', 'user', 'Profil'], ['darstellung', 'sun', 'Darstellung'], ...(inDesktop || inIOS ? [['desktop', 'cloud', inIOS ? 'iPhone-App' : 'Mac-App'] as [string, string, string]] : []), ...(!inIOS ? [['handy', 'phone', 'Handy verbinden'] as [string, string, string]] : []), ['claude', 'link', 'Claude verbinden']] },
];
/** Bereiche, die nur übers Teamwerk-Menü erreichbar sind, aber trotzdem im Verwaltungsfenster aufgehen. */
const VW_MENU = ['mitglieder', 'verbindungen', 'tresor'];
/** Die Arbeit liegt in der Seitenleiste und öffnet als eigene Seite (#/arbeit/<bereich>), nicht im Verwaltungsfenster. */
export const ARBEIT: [string, string, string][] = [['postfach', 'inbox', 'Postfach'], ['aufgaben', 'task', 'Aufgaben'], ['laeufe', 'play', 'Läufe & Statistik'], ['automationen', 'clock', 'Automationen'], ['wissen', 'book', 'Wissen']];
/** Aktivität steht nicht mehr in der Seitenleiste, öffnet aber weiter als Seite (Befehlspalette, alte Links). */
export const ARBEIT_IDS = new Set([...ARBEIT.map((x) => x[0]), 'aktivitaet', 'freigaben']);
export const VW_IDS = new Set([...VW.flatMap((g) => g.items.map((x) => x[0])), ...VW_MENU]);
/** Öffnet einen Bereich: Arbeit als Seite, alles andere im Verwaltungsfenster. */
export const vw = (sec: string) => go((ARBEIT_IDS.has(sec.split('/')[0]) ? 'arbeit/' : 'verwaltung/') + sec);

/** Frühere Adressen führen in die Verwaltung: [Bereich, Unteradresse]. */
const SETTINGS: Record<string, string> = { team: 'allgemein', profil: 'profil', darstellung: 'darstellung', modelle: 'modelle', freiraum: 'freiraum', benachrichtigungen: 'benachrichtigungen', daten: 'daten', desktop: 'desktop' };
export function legacyRoute(route: string, arg?: string): [string, string?] | null {
  switch (route) {
    case 'inbox': return ['postfach'];
    case 'tasks': return ['aufgaben'];
    case 'activity': return ['aktivitaet'];
    case 'runs': return ['laeufe', arg];
    case 'routines': return ['automationen'];
    case 'brain': return ['wissen'];
    case 'agents': return ['agenten'];
    case 'groups': return ['gruppen'];
    case 'mitglieder': return ['mitglieder'];
    case 'connections': return ['verbindungen', arg];
    case 'vault': return ['tresor'];
    case 'provider': return ['modelle'];
    case 'freiraum': case 'autopilot': return ['freiraum'];
    case 'settings': return [SETTINGS[arg ?? ''] ?? 'allgemein'];
    default: return null;
  }
}

/* Fenster und Dialoge, die die Hülle (App.tsx) aufmacht. */
export const openKeys = () => dispatchEvent(new Event('tw:keys'));
export const openPalette = () => dispatchEvent(new Event('tw:palette'));
export const isLight = () => document.documentElement.dataset.theme === 'light';
/** Hell und Dunkel direkt umschalten (System bleibt in Verwaltung → Darstellung wählbar). */
export const toggleTheme = () => setPrefs({ theme: isLight() ? 'dark' : 'light' });

/** Das gerade sichtbare Eingabefeld: ⌘K kann darüber eine Sprachnachricht starten, eine Datei wählen oder Text vorgeben. */
export type ComposerHook = { agent: AgentT; fill: (t: string) => void; voice: () => void; pick: () => void };
let active: ComposerHook | null = null;
export const setActiveComposer = (c: ComposerHook | null, prev?: ComposerHook | null) => { if (c || active === prev) active = c; };
const fill = (t: string) => (active ? active.fill(t) : go('home'));

export type Act = { id: string; icon?: string; agent?: AgentT; label: string; sub?: string; badge?: string; kbd?: string; tone?: 'acc' | 'bad'; run: () => void };
export type ActGroup = { title: string; items: Act[] };

const STL = { running: 'arbeitet', waiting: 'braucht dich', idle: 'bereit' };

/** Alle Aktionen; agent = der Agent des offenen Chats (für Vorlagen und Details), chats = auch Chats zum Hinspringen (⌘K). */
export function actionGroups(s: State, o: { agent?: AgentT; chats?: boolean } = {}): ActGroup[] {
  const open = openAsks(s).length;
  const a = o.agent ?? active?.agent;
  const out: ActGroup[] = [];
  if (o.chats) {
    const chief = s.agents.find((x) => x.isChief);
    const agents = [...(chief ? [chief] : []), ...s.agents.filter((x) => !x.isChief)];
    const items: Act[] = agents.map((x) => { const st = statusOf(s, x.id); return { id: 'a:' + x.id, agent: x, label: x.name, sub: x.isChief ? 'Koordination' : x.role, badge: st === 'idle' ? undefined : STL[st], tone: st === 'waiting' ? 'acc' : undefined, run: () => go(agentPath(s, x.id)) }; });
    for (const g of s.groups ?? []) items.push({ id: 'g:' + g.id, icon: 'chat', label: g.title, sub: 'Gruppenchat · ' + g.members.map((m) => s.agents.find((y) => y.id === m.agentId)?.name).filter(Boolean).join(', '), run: () => go('g/' + g.id) });
    // Eigene Gespräche mit Inhalt, damit „Chats durchsuchen“ auch Themen findet.
    for (const x of agents) for (const t of threadsOf(s, x.id)) if (!t.main && !t.routineId && s.messages.some((m) => m.agentId === x.id && threadOf(m) === t.id)) items.push({ id: 't:' + t.id, agent: x, label: t.title, sub: `Gespräch mit ${x.name}`, run: () => go(`a/${x.id}/${t.id}`) });
    out.push({ title: 'Chats', items });
  }
  if (a?.starters?.length) out.push({ title: `Vorlagen von ${a.name}`, items: a.starters.map((t, i) => ({ id: 'st' + i, icon: 'spark', label: t.replace(/\s*…\s*$/, ' …'), run: () => fill(t.replace(/…\s*$/, '')) })) });
  out.push({ title: 'Schreiben', items: [
    { id: 'task', icon: 'target', label: 'Neue Aufgabe', sub: 'Endergebnis beschreiben, der Agent plant den Weg und fragt nach', run: openTask },
    { id: 'voice', icon: 'mic', label: 'Sprachnachricht', sub: 'Aufnehmen, wird auf deinem Server verschriftet', run: () => (active ? active.voice() : go('home')) },
    { id: 'file', icon: 'clip', label: 'Datei anhängen', sub: 'Oder einfach ins Feld ziehen', run: () => (active ? active.pick() : go('home')) },
    { id: 'auto', icon: 'clock', label: 'Als Automation planen', sub: 'Werktags, täglich, wöchentlich oder per Webhook', run: () => fill('Leg eine Automation an: ') },
    { id: 'note', icon: 'book', label: 'Als Wissen notieren', sub: 'Dauerhaft fürs ganze Team', run: () => fill('Notier als Wissen: ') },
  ] });
  const screens = s.agents.filter((x) => x.tools.includes('computer'));
  out.push({ title: 'Team', items: [
    { id: 'hire', icon: 'plus', label: 'Agent einstellen', sub: 'Aus einer Vorlage oder als eigene Stelle', run: () => go('hire') },
    { id: 'group', icon: 'chat', label: 'Gruppenchat starten', sub: 'Agenten mit Rollen miteinander reden lassen', run: () => go('g/new') },
    a ? { id: 'agent', icon: 'user', label: `${a.name} ansehen und bearbeiten`, sub: 'Werkzeuge, Freiraum, Modell, E-Mail, Tresor', run: () => go(`a/${a.id}/setup`) }
      : { id: 'agent', icon: 'user', label: 'Agenten ansehen und bearbeiten', sub: 'Werkzeuge, Freiraum, Modell, E-Mail, Tresor', run: () => vw('agenten') },
    ...screens.map((x) => ({ id: 'scr:' + x.id, icon: 'laptop', label: `Rechner von ${x.name}`, sub: 'Live zusehen oder eingreifen', run: () => go(`a/${x.id}/screen`) })),
    { id: 'setup', icon: 'shuffle', label: 'Einrichtung wiederholen', sub: 'Business, Vorschläge und Einstellungen', run: () => restartSetup(s) },
  ] });
  out.push({ title: 'Überblick', items: [
    { id: 'postfach', icon: 'inbox', label: 'Postfach', sub: 'Freigaben und Fragen deiner Agenten, auch die erledigten', badge: open ? `${open} offen` : undefined, tone: open ? 'acc' : undefined, run: () => vw('postfach') },
    { id: 'aufgaben', icon: 'task', label: 'Aufgaben', sub: 'Was läuft, was fertig ist', run: () => vw('aufgaben') },
    { id: 'aktivitaet', icon: 'pulse', label: 'Aktivität', sub: 'Alles, was dein Team getan hat', run: () => vw('aktivitaet') },
    { id: 'laeufe', icon: 'play', label: 'Läufe & Statistik', sub: 'Kosten, Arbeitsstunden, Stundenzettel', run: () => vw('laeufe') },
    { id: 'automationen', icon: 'clock', label: 'Automationen', sub: `${s.routines.filter((r) => r.enabled).length} aktiv · Zeitpläne und Webhooks`, run: () => vw('automationen') },
    { id: 'wissen', icon: 'book', label: 'Wissen', sub: 'Was das Team über deinen Betrieb weiß', run: () => vw('wissen') },
    { id: 'gruppen', icon: 'chat', label: 'Gruppenchats', sub: 'Alle Runden mit Rollen', run: () => vw('gruppen') },
  ] });
  out.push({ title: 'Einrichten', items: [
    { id: 'verbindungen', icon: 'plug', label: 'Dienst verbinden', sub: 'Gmail, Kalender, Drive und rund 170 weitere', run: () => vw('verbindungen') },
    { id: 'tresor', icon: 'lock', label: 'Tresor', sub: 'Logins und Schlüssel für Agenten', run: () => vw('tresor') },
    { id: 'modelle', icon: 'cpu', label: 'Modelle', sub: 'Abo, Token, API-Key oder eigener Endpunkt', run: () => vw('modelle') },
    { id: 'freiraum', icon: 'shield', label: 'Freiraum', sub: 'Wie viel Agenten ohne dich dürfen', run: () => vw('freiraum') },
    { id: 'mitglieder', icon: 'user', label: 'Mitglieder einladen', sub: 'Menschen in dein Teamwerk holen', run: () => vw('mitglieder') },
    { id: 'benachrichtigungen', icon: 'bell', label: 'Benachrichtigungen', sub: 'Browser, Telegram, Ruhezeiten', run: () => vw('benachrichtigungen') },
    { id: 'allgemein', icon: 'gear', label: 'Einstellungen', sub: 'Profil, Darstellung, Daten und Nutzung', kbd: '⌘,', run: () => vw('allgemein') },
    { id: 'keys', icon: 'term', label: 'Tastenkürzel', run: openKeys },
    { id: 'theme', icon: 'moon', label: 'Hell / Dunkel umschalten', run: toggleTheme },
  ] });
  return out;
}

/** Filtert nach Text (Name und Beschreibung). */
export function filterGroups(groups: ActGroup[], q: string): ActGroup[] {
  const t = q.trim().toLowerCase();
  if (!t) return groups;
  return groups.map((g) => ({ ...g, items: g.items.filter((x) => (x.label + ' ' + (x.sub ?? '')).toLowerCase().includes(t)) })).filter((g) => g.items.length);
}

/** Die Liste selbst: Gruppen mit Überschrift, eine Zeile je Aktion. idx zählt über alle Gruppen. */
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
      {!groups.length && <div className="g2-ph"><span>Nichts gefunden.</span></div>}
      {foot}
    </div>
  );
}
export const flat = (groups: ActGroup[]) => groups.flatMap((g) => g.items);
