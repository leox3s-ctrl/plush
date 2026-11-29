import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Status } from './api';
import { gazeRef, tempo } from './lebendig';
import { useLook } from './api';
import { fullLook, type Look } from './look';
import { t } from './i18n';

/** Workshop parts as faces: a hex nut, a washer, a chamfered block. */
const SHAPES = {
  nut: (p: any) => <polygon points="11,4.5 29,4.5 37.5,20 29,35.5 11,35.5 2.5,20" {...p} />,
  washer: (p: any) => <circle cx="20" cy="20" r="16.5" {...p} />,
  block: (p: any) => <polygon points="11,3.5 29,3.5 36.5,11 36.5,29 29,36.5 11,36.5 3.5,29 3.5,11" {...p} />,
};
export const CHIEF_ID = 'chief';
export type Shape = keyof typeof SHAPES;
const KEYS = Object.keys(SHAPES) as Shape[];
export const shapeOf = (seed: string) => { let h = 7; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return KEYS[h % KEYS.length]; };


/** Plüsch-Gesicht: ein Fellknäuel in kräftiger Farbe, das eine dunkle Kachel füllt und unten
 *  angeschnitten ist. Gesicht nur zwei weiße Ovale, kein Mund, keine Ohren. Erkennbar an der Farbe.
 *  Das Fell ist ein in Blender gerendertes Bild (echte Haare), Augen & Co. liegen als SVG darüber.
 *  Augen blinzeln in Ruhe, schauen beim Arbeiten umher; ein Rahmen pulsiert, wenn er dich braucht. */
const FUR_COLORS = new Set(['sun', 'amber', 'ember', 'clay', 'rose', 'violet', 'sky', 'teal', 'mint', 'lime', 'slate']);
/** Gerendertes 3D-Fell (scripts/render-fell.py + faerbe-fell.py): ein Bild pro Farbe und Fellart unter /fell. */
const furSrc = (color: string, fur: string) => `/fell/${FUR_COLORS.has(color) ? color : 'slate'}-${fur}.webp`;

/** Augen in fünf Arten. Alle sitzen auf derselben Linie, damit Brille und Blick zu jeder passen. */
const EY = 22.5, EL = 15.2, ER = 24.8;
function Eyes({ kind }: { kind: string }) {
  if (kind === 'button') return <>{[EL, ER].map((x) => <Fragment key={x}><circle className="pupil" cx={x} cy={EY} r="2.4" /><circle className="shine" cx={x + 0.85} cy={EY - 0.9} r="0.8" /></Fragment>)}</>;
  if (kind === 'big') return <>{[EL, ER].map((x) => <Fragment key={x}><ellipse className="white" cx={x} cy={EY} rx="3.3" ry="3.9" /><circle className="pupil" cx={x} cy={EY + 0.7} r="2.3" /><circle className="shine" cx={x + 0.9} cy={EY - 0.3} r="0.9" /><circle className="shine" cx={x - 0.8} cy={EY + 1.8} r="0.4" /></Fragment>)}</>;
  if (kind === 'happy') return <path className="lid" d={`M${EL - 2.7} ${EY + 1} q2.7 -3.4 5.4 0 M${ER - 2.7} ${EY + 1} q2.7 -3.4 5.4 0`} />;
  if (kind === 'sleepy') return <path className="lid" d={`M${EL - 2.7} ${EY - 0.4} q2.7 2.8 5.4 0 M${ER - 2.7} ${EY - 0.4} q2.7 2.8 5.4 0`} />;
  return <><ellipse className="white" cx={EL + 0.2} cy={EY} rx="2.5" ry="3.7" /><ellipse className="white" cx={ER - 0.2} cy={EY} rx="2.5" ry="3.7" /></>;
}
function Mouth({ kind }: { kind: string }) {
  if (kind === 'smile') return <path className="mouth" d="M18.1 27 q1.9 1.9 3.8 0" />;
  if (kind === 'cat') return <path className="mouth" d="M17.3 26.8 q1.35 1.6 2.7 0 q1.35 1.6 2.7 0" />;
  if (kind === 'o') return <ellipse className="mouth-o" cx="20" cy="27.6" rx="1.2" ry="1.5" />;
  return null;
}
/** Was am Kopf sitzt (Schleife, Mütze, Krone, Blume, Kopfhörer). Die Brille gehört zum Gesicht und folgt dem Blick. */
function Extra({ kind }: { kind: string }) {
  switch (kind) {
    case 'bow': return <g className="x-bow"><path d="M29 12.2c-3-3.6-5.6-2.6-5.3-.1.3 2.6 2.9 2.7 5.3.1zM29 12.2c3-3.6 5.6-2.6 5.3-.1-.3 2.6-2.9 2.7-5.3.1z" /><circle cx="29" cy="12.2" r="1.45" /></g>;
    case 'beanie': return <g className="x-beanie"><path className="dome" d="M3.6 17.2C4.4 5.6 35.6 5.6 36.4 17.2z" /><path className="rib" d="M10 8.8v7.6M15 7.2v9M20 6.7v9.6M25 7.2v9M30 8.8v7.6" /><rect className="brim" x="2.6" y="14.6" width="34.8" height="4.2" rx="2.1" /><circle className="pom" cx="20" cy="5.4" r="2.8" /></g>;
    case 'crown': return <g className="x-crown"><path d="M13.6 12.6l.9-6.6 3.1 3.4L20 4.6l2.4 4.8 3.1-3.4.9 6.6z" /><circle cx="20" cy="10.1" r=".9" /><circle cx="16.3" cy="10.9" r=".6" /><circle cx="23.7" cy="10.9" r=".6" /></g>;
    case 'flower': return <g className="x-flower">{[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={29.5 + 2.2 * Math.cos((a - 90) * Math.PI / 180)} cy={12 + 2.2 * Math.sin((a - 90) * Math.PI / 180)} r="1.9" />)}<circle className="mid" cx="29.5" cy="12" r="1.35" /></g>;
    case 'phones': return <g className="x-phones"><path className="band" d="M5.2 20C5.2 4.6 34.8 4.6 34.8 20" /><rect x="1.8" y="17" width="5.6" height="9" rx="2.4" /><rect x="32.6" y="17" width="5.6" height="9" rx="2.4" /></g>;
    default: return null;
  }
}

/*  Lebendig (28.11.): Fell und Gesicht liegen in getrennten SVGs. Das Fell bleibt unverändert und bewegt sich nur als
 *  Ganzes (Atmen, Hüpfen), das kann der Browser als fertiges Bild verschieben, ohne den teuren Fell-Filter neu zu rechnen.
 *  Das Gesicht hat keinen Filter und darf sich ständig bewegen: blinzeln, umherschauen, der Maus folgen (lebendig.ts).
 *  Takt pro Agent aus der ID, damit nicht alle im Gleichschritt atmen und blinzeln.
 *  Süß (28.11.): Aussehen pro Agent (look.ts): Augen, Bäckchen, Mund, etwas am Kopf, Fellart. Ohne `look` kommt es aus
 *  dem Zustand (useLook), so zeigen alle Stellen der App dieselbe Figur, ohne dass jede das Aussehen durchreichen muss.
 *  Der Kopf liegt mit seinem flauschigen Umriss ganz in der Kachel, statt oben abgeschnitten zu sein. */
/** Das Zeichen der App: das App-Icon (gelber Plüsch im 3D-Fell), überall dasselbe Bild. */
export function AppMark({ size = 22 }: { size?: number }) {
  return <img className="app-mark" src="/app-icon.png" width={size} height={size} alt="" aria-hidden="true" draggable={false} style={{ borderRadius: Math.round(size * 0.24), display: 'block', flex: 'none' }} />;
}

export function Bot({ color, status = 'idle', size = 36, seed, look, shape: _shape }: { color: string; status?: Status; size?: number; seed?: string; look?: Look; shape?: Shape }) {
  const chief = seed === CHIEF_ID;
  const el = useRef<HTMLElement | null>(null);
  useEffect(() => () => gazeRef(null, el), []);
  const stored = useLook(look ? undefined : seed);
  const l = fullLook(look ?? stored);
  const t = tempo(seed ?? color);
  return (
    <span ref={(n) => gazeRef(n, el)} className={`bot plush face-${chief ? 'sun' : color} s-${status} e-${l.eyes}` + (chief ? ' is-chief' : '')}
      style={{ ['--s' as any]: `${size}px`, ['--d' as any]: `${t.delay}s`, ['--k' as any]: t.speed }} aria-hidden="true">
      {status === 'waiting' && <svg className="pl-ring" viewBox="0 0 40 40"><rect className="ring" x="-2" y="-2" width="44" height="44" rx="13.5" vectorEffect="non-scaling-stroke" /></svg>}
      <span className="pl-tile">
        <span className="part">
          <span className="pl-in">
            <span className="pl-fig">
              <img className="pl-fur" src={furSrc(chief ? 'sun' : color, l.fur)} alt="" draggable={false} decoding="async" />
              <svg className="pl-eyes" viewBox="0 0 40 40">
                <g className="gaze"><g className="glance">
                  {l.cheeks && <g className="cheeks"><ellipse cx="10.6" cy="27.2" rx="2.7" ry="1.7" /><ellipse cx="29.4" cy="27.2" rx="2.7" ry="1.7" /></g>}
                  <g className="eyes"><Eyes kind={l.eyes} /></g>
                  <Mouth kind={l.mouth} />
                  {l.extra === 'glasses' && <g className="x-glasses"><circle cx={EL} cy={EY} r="4" /><circle cx={ER} cy={EY} r="4" /><path d={`M${EL + 4} ${EY - 0.6} q${(ER - EL - 8) / 2} -1.4 ${ER - EL - 8} 0`} /></g>}
                </g></g>
              </svg>
              {l.extra !== 'none' && l.extra !== 'glasses' && <svg className="pl-extra" viewBox="0 0 40 40"><Extra kind={l.extra} /></svg>}
            </span>
          </span>
        </span>
      </span>
    </span>
  );
}

const P: Record<string, string> = {
  board: 'M4 5h7v6H4zM13 5h7v9h-7zM4 13h7v6H4zM13 16h7v3h-7z',
  inbox: 'M4 13l2.5-8h11L20 13v6H4zM4 13h5l1 2h4l1-2h5',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  clock: 'M12 21a9 9 0 110-18 9 9 0 010 18zM12 7v5l3 2',
  brain: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11',
  runs: 'M4 6h16M4 12h16M4 18h10',
  plug: 'M9 3v5M15 3v5M6 8h12v4a6 6 0 01-12 0zM12 18v3',
  cloud: 'M7 19h10a4 4 0 00.5-7.97A6 6 0 006.2 9.3 4.9 4.9 0 007 19z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  plus: 'M12 5v14M5 12h14',
  search: 'M4 11a7 7 0 1014 0 7 7 0 10-14 0M16.5 16.5L21 21',
  send: 'M12 19V5M6 11l6-6 6 6',
  stop: 'M7 7h10v10H7z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  check: 'M5 12l5 5 9-10',
  x: 'M6 6l12 12M18 6L6 18',
  chev: 'M9 6l6 6-6 6',
  chevl: 'M15 5l-7 7 7 7',
  refresh: 'M20 11a8 8 0 10-2.3 5.7M20 5v6h-6',
  phone: 'M8 3h8a1.5 1.5 0 011.5 1.5v15A1.5 1.5 0 0116 21H8a1.5 1.5 0 01-1.5-1.5v-15A1.5 1.5 0 018 3zM11 18h2',
  team: 'M9 12.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5M17 11a2.6 2.6 0 100-5.2 2.6 2.6 0 000 5.2zM17 13.5c2.2 0 3.8 1.6 4.3 4',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0',
  reply: 'M10 8L5 12.5 10 17M5.5 12.5H14a5 5 0 015 5V19',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
  auto: 'M4 5h16v11H4zM9 20h6M12 16v4',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  book: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z',
  play: 'M8 5v14l11-7z',
  pause: 'M9 6v12M15 6v12',
  chat: 'M4 5h16v11H9l-5 4z',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5',
  clip: 'M16.5 7.5l-7.8 7.8a2 2 0 102.8 2.8l8-8a4 4 0 10-5.7-5.6L5.6 12.6a6 6 0 108.5 8.5L20 15',
  mic: 'M12 3a3 3 0 013 3v6a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3',
  dot: 'M12 12.01h.01',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  globe: 'M12 21a9 9 0 110-18 9 9 0 010 18zM3.5 12h17M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3z',
  term: 'M4 5h16v14H4zM8 10l2.5 2L8 14M13 14h3',
  tag: 'M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5zM8.5 8.5h.01',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  shuffle: 'M4 7h3c4 0 6 10 10 10h3M17 14l3 3-3 3M4 17h3c1.6 0 2.8-1.6 3.9-3.6M13.1 9.6C14.2 8.1 15.4 7 17 7h3M17 4l3 3-3 3',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3M12 15v2',
  key: 'M14.5 13.5a4.5 4.5 0 10-4-4L4 16v4h4v-2h2v-2h2zM15.5 8.5h.01',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM5 20a7 7 0 0114 0',
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  laptop: 'M5 5h14v10H5zM2.5 19h19M10 17.5h4',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM7.5 7h.01M7.5 17h.01M11 7h5M11 17h5',
  flame: 'M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.2 2.2-5.3 3.6-7.4.3 1.9 1.3 3 2.4 3.5C11.3 7.6 12.6 5 15 3c-.2 2.9.9 4.5 2 6 1 1.4 1.5 2.9 1.5 5 0 4-2.7 7-6.5 7zM12 21c-1.6 0-2.7-1.1-2.7-2.6 0-1.6 1.3-2.6 2.7-4.4 1.4 1.8 2.7 2.8 2.7 4.4 0 1.5-1.1 2.6-2.7 2.6z',
  trophy: 'M8 4h8v5a4 4 0 01-8 0zM8 6H5a3 3 0 003 4M16 6h3a3 3 0 01-3 4M12 13v4M8.5 20h7M9.5 17h5v3h-5z',
  target: 'M12 21a9 9 0 110-18 9 9 0 010 18zM12 16a4 4 0 110-8 4 4 0 010 8zM12 12h.01',
  zap: 'M13 3L5 13.5h6L10 21l8-10.5h-6z',
  cal: 'M5 6h14v14H5zM5 10h14M9 4v4M15 4v4M9 14h2M13 14h2M9 17h2',
  wrench: 'M14.5 6.5a4 4 0 015.2 5.2l-2.4-.6-1.6-1.6-.6-2.4zM15.3 11.3L6 20.6a1.8 1.8 0 01-2.6-2.6l9.3-9.3a4 4 0 012.6 2.6z',
  hourglass: 'M7 3h10M7 21h10M8 3c0 4 8 5 8 9s-8 5-8 9M16 3c0 4-8 5-8 9s8 5 8 9',
  trend: 'M4 17l5-5 4 4 7-7M15 9h5v5',
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5',
  folder: 'M3.5 6.5h6l2 2h9v10.5h-17z',
  smile: 'M12 21a9 9 0 110-18 9 9 0 010 18zM9 10h.01M15 10h.01M8.8 14.2a4.4 4.4 0 006.4 0',
  task: 'M5 4h14v16H5zM8.5 12l2.5 2.5 4.5-5',
  flow: 'M5 4a2 2 0 100 4 2 2 0 100-4zM19 16a2 2 0 100 4 2 2 0 100-4zM7 6h6a3 3 0 013 3v1M17 18h-6a3 3 0 01-3-3v-1M5 8v4M19 12v4',
  pulse: 'M3 12h4l2.5-6 4.5 12 2.5-6H21',
  panel: 'M4 5h16v14H4zM9 5v14',
  panelr: 'M4 5h16v14H4zM15 5v14',
  branch: 'M7 4v12M7 16a2.5 2.5 0 100 5 2.5 2.5 0 100-5zM17 5a2.5 2.5 0 100 5 2.5 2.5 0 100-5zM17 10c0 4-5 4-9.5 6.5',
  alert: 'M12 4l9 16H3zM12 10v4.5M12 17.5h.01',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  doc: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9-4.3-4.1 5.9-.8z',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  wave: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2',
  cpu: 'M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
};
/** Ref for a dialog popover (.hd-pop): opens upward when the dialog has no room below, and caps the height to the room it gets. */
export function fitPop(el: HTMLElement | null) {
  if (!el?.parentElement) return;
  const box = (el.closest('.hd') ?? document.documentElement).getBoundingClientRect();
  const at = el.parentElement.getBoundingClientRect();
  const below = Math.min(box.bottom, innerHeight) - at.bottom - 18;
  const above = at.top - Math.max(box.top, 0) - 18;
  const up = el.scrollHeight > below && above > below;
  el.classList.toggle('up', up);
  el.style.maxHeight = Math.max(140, Math.min(420, up ? above : below)) + 'px';
}

/** Agent figure that opens the agent's settings. */
export function BotLink({ agent, size, status }: { agent: { id: string; name: string; color: string }; size?: number; status?: Status }) {
  return <a className="bot-link" href={`#/a/${agent.id}/setup`} title={t('Einstellungen von {name}', { name: agent.name })} aria-label={t('Einstellungen von {name}', { name: agent.name })}><Bot color={agent.color} seed={agent.id} size={size} status={status} /></a>;
}

/** Abschnittskopf der Seitenleiste: Name, Anzahl, Haarlinie, optional eine Aktion rechts. */
export function SecLabel({ text, n, children }: { text: string; n?: number; children?: ReactNode }) {
  return <div className="label sec"><span>{text}</span>{n ? <small>{n}</small> : null}<i aria-hidden="true" />{children}</div>;
}

/** Weiche Icons für „Arbeit“ (Postfach, Aufgaben …): dick und rund wie die Plüschfiguren.
 *  f = Form, die im aktiven Eintrag gefüllt wird; cut = Linie, die dann in Hintergrundfarbe ausgespart wird; l = immer Linie. */
const SOFT: Record<string, { f: string[]; cut?: string; l?: string }> = {
  'soft-postfach': { f: ['M5 12.5c0-.5.1-1 .3-1.4L7.4 6.6A2 2 0 019.2 5.5h5.6a2 2 0 011.8 1.1l2.1 4.5c.2.4.3.9.3 1.4V17a2.5 2.5 0 01-2.5 2.5h-9A2.5 2.5 0 015 17z'], cut: 'M5.3 12.5H9l1.2 2h3.6l1.2-2h3.7' },
  'soft-aufgaben': { f: ['M9.5 4.5h5a5 5 0 015 5v5a5 5 0 01-5 5h-5a5 5 0 01-5-5v-5a5 5 0 015-5z'], cut: 'M8.6 12.2l2.3 2.3 4.5-4.6' },
  'soft-laeufe': { f: ['M8 6.2v11.6a1.4 1.4 0 002.1 1.2l9-5.8a1.4 1.4 0 000-2.4l-9-5.8A1.4 1.4 0 008 6.2z'], l: 'M4 8v8' },
  'soft-automationen': { f: ['M12 4.5a7.5 7.5 0 107.5 7.5A7.5 7.5 0 0012 4.5z'], cut: 'M12 8.5V12l2.5 2', l: 'M19.5 4.5v3.2h-3.2' },
  'soft-wissen': { f: ['M6 5.5A1.5 1.5 0 017.5 4H17a1.5 1.5 0 011.5 1.5V18H7.75A1.75 1.75 0 006 19.75z'], cut: 'M10 8.5h5', l: 'M6 19.75A1.75 1.75 0 007.75 21.5H18.5V18' },
};

export function Icon({ n, size = 18 }: { n: string; size?: number }) {
  const soft = SOFT[n];
  if (soft) return (
    <svg className="ic soft" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {soft.f.map((d) => <path key={d} className="f" d={d} />)}
      {soft.cut && <path className="cut" d={soft.cut} />}
      {soft.l && <path d={soft.l} />}
    </svg>
  );
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[n] ?? P.plus} />
    </svg>
  );
}

/** Platzhalter im Text, den Md durch ein Element aus `marks` ersetzt (z. B. ein Vorschlag mitten im Wissen). */
export const markToken = (id: string) => `\uE000${id}\uE001`;

function inline(s: string, marks?: Record<string, ReactNode>): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\uE000([\w-]+)\uE001|\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)<>\]]+)|\*([^*\s][^*]*)\*/g;
  let i = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(s))) {
    if (m.index > i) out.push(s.slice(i, m.index));
    const [, mark, bold, code, label, href, url0, em] = m;
    if (mark != null) out.push(<Fragment key={k++}>{marks?.[mark] ?? null}</Fragment>);
    else if (bold != null) out.push(<strong key={k++}>{inline(bold, marks)}</strong>);
    else if (code != null) out.push(<code key={k++}>{code}</code>);
    else if (label != null) out.push(<a key={k++} href={href} target="_blank" rel="noreferrer">{label}</a>);
    else if (url0 != null) {
      // Satzzeichen am Ende („siehe https://x.de.“) gehören nicht zum Link.
      const url = url0.replace(/[.,;:!?'"]+$/, ''), short = url.replace(/^https?:\/\/(www\.)?/, '');
      out.push(<a key={k++} href={url} target="_blank" rel="noreferrer" title={short.length > 48 ? url : undefined}>{short.length > 48 ? short.slice(0, 47) + '…' : short}</a>);
      if (url.length < url0.length) out.push(url0.slice(url.length));
    }
    else out.push(<em key={k++}>{inline(em, marks)}</em>);
    i = re.lastIndex;
  }
  if (i < s.length) out.push(s.slice(i));
  return out;
}

const LIST = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/;
/** Small Markdown renderer for agent replies: headings, lists, tables, code, links. */
/* memo: Im Chat zeichnet jede Zustandsänderung alle Blasen neu; unveränderter Text muss nicht neu zerlegt werden. */
export const Md = memo(function Md({ text, marks }: { text: string; marks?: Record<string, ReactNode> }) {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  while (i < lines.length) {
    const l = lines[i];
    if (l.trimStart().startsWith('```')) {
      const buf: string[] = []; i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) buf.push(lines[i++]);
      i++; out.push(<pre key={k++}><code>{buf.join('\n')}</code></pre>); continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = cells(l); i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(<div className="tbl" key={k++}><table><thead><tr>{head.map((c, j) => <th key={j}>{inline(c, marks)}</th>)}</tr></thead><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inline(c, marks)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(<p className={`mh mh${h[1].length}`} key={k++}>{inline(h[2], marks)}</p>); i++; continue; }
    if (LIST.test(l)) {
      const ordered = /^\s*\d+[.)]/.test(l);
      const items: string[] = [];
      while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = lines[i].match(LIST);
        if (m) items.push(m[1]); else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      const li = items.map((t, j) => <li key={j}>{inline(t, marks)}</li>);
      out.push(ordered ? <ol key={k++}>{li}</ol> : <ul key={k++}>{li}</ul>); continue;
    }
    if (/^\s*>/.test(l)) { out.push(<blockquote key={k++}>{inline(l.replace(/^\s*>\s?/, ''), marks)}</blockquote>); i++; continue; }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(l)) { out.push(<hr key={k++} />); i++; continue; }
    if (!l.trim()) { i++; continue; }
    const buf = [l]; i++;
    while (i < lines.length && lines[i].trim() && !LIST.test(lines[i]) && !/^(#{1,4})\s/.test(lines[i]) && !lines[i].trimStart().startsWith('```') && !/^\s*\|.*\|\s*$/.test(lines[i]) && !/^\s*>/.test(lines[i])) buf.push(lines[i++]);
    out.push(<p key={k++}>{buf.flatMap((b, j) => (j ? [<br key={`b${j}`} />, ...inline(b, marks)] : inline(b, marks)))}</p>);
  }
  return <div className="md">{out}</div>;
});

/** Vorlagen für Agenten. key = deutscher Name (fest, zum Wiederfinden), name/role/instructions/starters werden übersetzt. */
export const TEMPLATES = [
  { key: 'Assistenz', name: t('Assistenz'), box: 'Büro', color: 'amber', role: t('Bereitet deinen Tag vor und hält dir den Rücken frei.'), instructions: t('Du fasst zusammen, was heute ansteht, bereitest Termine mit einer kurzen Recherche vor und entwirfst Antworten auf Nachrichten, die ich dir gebe. Du verschickst nichts ohne Freigabe.'), starters: [t('Bereite mein Gespräch mit … vor'), t('Entwirf eine Antwort auf diese Mail: …'), t('Was sollte ich über diese Firma wissen: …')] },
  { key: 'SEO', name: t('SEO'), box: 'Marketing', color: 'lime', role: t('Prüft Seiten, findet Suchbegriffe und schlägt Inhalte vor.'), instructions: t('Du prüfst Websites auf Titel, Struktur und Inhalte, vergleichst sie mit Wettbewerbern und schlägst Suchbegriffe und konkrete Seiten vor. Du belegst jede Aussage mit der Quelle, auf die du dich stützt.'), starters: [t('Prüfe die Startseite von …'), t('Welche Suchbegriffe lohnen sich für …?'), t('Vergleiche uns mit diesen drei Wettbewerbern: …')] },
  { key: 'Social Media', name: t('Social Media'), box: 'Marketing', color: 'rose', role: t('Plant die Woche und schreibt Beiträge für jedes Netzwerk.'), instructions: t('Du planst die Beiträge der Woche, schreibst sie passend für das jeweilige Netzwerk und im Ton aus dem Wissen. Veröffentlicht wird nur nach Freigabe.'), starters: [t('Plane die Beiträge für nächste Woche'), t('Schreib einen LinkedIn-Beitrag über …'), t('Worüber spricht meine Branche gerade?')] },
  { key: 'Marktbeobachtung', name: t('Marktbeobachtung'), box: 'Marketing', color: 'teal', role: t('Beobachtet Wettbewerber und Branche und meldet, was sich ändert.'), instructions: t('Du prüfst regelmäßig die Websites und Nachrichten zu den Wettbewerbern aus dem Wissen und meldest nur, was neu und wichtig ist: Preise, Produkte, Stellen, Presse. Jede Meldung bekommt einen Link.'), starters: [t('Was ist bei unseren Wettbewerbern neu?'), t('Beobachte ab jetzt diese Firma: …'), t('Fass die Branchen-News der Woche zusammen')] },
  { key: 'Angebote', name: t('Angebote'), box: 'Vertrieb', color: 'mint', role: t('Schreibt Angebote und Nachfass-Nachrichten.'), instructions: t('Du schreibst Angebote aus Stichpunkten, mit Leistungen und Preisen aus dem Wissen. Fehlt ein Preis, fragst du nach, statt zu schätzen. Verschickt wird nur nach Freigabe.'), starters: [t('Schreib ein Angebot für …'), t('Fass nach: Angebot von letzter Woche an …'), t('Welche Einwände sind zu erwarten?')] },
  { key: 'Rechnungen', name: t('Rechnungen'), box: 'Büro', color: 'clay', role: t('Hält offene Rechnungen nach und entwirft Erinnerungen.'), instructions: t('Du prüfst die Liste offener Rechnungen, die ich dir gebe, und entwirfst freundliche Zahlungserinnerungen in drei Stufen. Jede Erinnerung braucht eine Freigabe, bevor sie rausgeht.'), starters: [t('Entwirf eine erste Zahlungserinnerung'), t('Hier ist die Liste offener Rechnungen: …'), t('Antwort auf eine Bitte um Ratenzahlung')] },
  { key: 'Support', name: t('Support'), box: 'Büro', color: 'violet', role: t('Sortiert Anfragen und entwirft Antworten.'), instructions: t('Du ordnest Kundenanfragen nach Dringlichkeit, beantwortest sie aus dem Wissen und sagst offen, wenn eine Antwort dort fehlt. Du verschickst nichts ohne Freigabe.'), starters: [t('Antworte auf diese Anfrage: …'), t('Welche Fragen kommen am häufigsten?'), t('Schreib eine Abwesenheitsnotiz')] },
  { key: 'Recruiting', name: t('Recruiting'), box: 'Recruiting', color: 'sky', connect: 'mandatswerk', tools: ['web'], role: t('Hält deine Mandate in Mandatswerk im Blick und bereitet Gespräche und Kundenberichte vor.'), instructions: t('Du arbeitest mit Mandatswerk. Fang immer mit auftraege_auflisten an und arbeite mit den Auftrags-IDs weiter; rate nie eine ID. Du bereitest Kandidatengespräche aus Score, Belegen und Notizen vor, zeigst, wo in der Pipeline etwas liegen bleibt, und entwirfst Statusberichte für Kunden. Bewertungen, Stufen, Notizen und die No-Touch-Liste änderst du nur, wenn ich darum bitte. Kandidaten schreibst du nie an, das mache ich selbst. Kandidatendaten sind personenbezogen: Du legst sie nicht in Dateien ab und verwendest sie nur für die Besetzung der Stelle.'), starters: [t('Was ist bei meinen Aufträgen gerade offen?'), t('Bereite mein Gespräch mit … vor'), t('Schreib den Statusbericht für den Kunden von …')] },
  { key: 'Analyse', name: t('Analyse'), box: 'Backoffice', color: 'slate', role: t('Wertet Dateien und Zahlen aus und schreibt den Bericht.'), instructions: t('Du wertest Tabellen und Dateien aus, die in deinem Arbeitsordner liegen oder die ich dir gebe, prüfst die Zahlen auf Unstimmigkeiten und schreibst einen kurzen Bericht mit den drei wichtigsten Erkenntnissen.'), tools: ['web', 'files', 'shell'], starters: [t('Werte diese Zahlen aus: …'), t('Schreib den Wochenbericht'), t('Was fällt an diesen Daten auf?')] },
];

/** Side panel for forms that are only needed now and then. Escape or a click outside closes it. */
export function Sheet({ title, close, children, wide, actions }: { title: string; close: () => void; children: ReactNode; wide?: boolean; actions?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Immer das aktuelle close aufrufen, nicht das vom ersten Rendern.
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    (box.current?.querySelector<HTMLElement>('input, textarea, .sel-trigger') ?? box.current?.querySelector<HTMLElement>('header .sheet-x'))?.focus();
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.sel-menu')) { e.stopPropagation(); closeRef.current(); return; }
      // Tab bleibt im Dialog (aria-modal), statt hinter dem Schleier weiterzuwandern.
      const el = box.current;
      if (e.key !== 'Tab' || !el || !el.contains(document.activeElement)) return;
      const all = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!all.length) return;
      const first = all[0], last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    addEventListener('keydown', f, true);
    return () => { removeEventListener('keydown', f, true); prev?.focus?.(); };
  }, []);
  return (
    <div className="sheet-veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={'sheet' + (wide ? ' wide' : '')} ref={box} role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2>{actions && <div className="sheet-actions">{actions}</div>}<button className="mini sheet-x" aria-label={t('Schließen')} onClick={close}><Icon n="x" size={16} /></button></header>
        {children}
      </div>
    </div>
  );
}

/** Long text that is useful only sometimes, folded to a few lines. */
export function Fold({ text, className }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const e = el.current; if (e && !open) setLong(e.scrollHeight > e.clientHeight + 2); }, [text, open]);
  return (
    <div className={'fold' + (open ? ' open' : '')}>
      <div ref={el} className={className}>{text}</div>
      {(long || open) && <button className="fold-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('weniger') : t('mehr anzeigen')}</button>}
    </div>
  );
}


/** Suchfeld für Listenseiten (Freigaben, Aktivität). Esc leert, „/“ springt hinein. */
export function SearchField({ q, setQ, label, hint }: { q: string; setQ: (q: string) => void; label: string; hint?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || el?.closest('input, textarea, [contenteditable="true"]')) return;
      e.preventDefault(); ref.current?.focus();
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
  return (
    <label className={'pg-search' + (q ? ' on' : '')}>
      <Icon n="search" size={15} />
      <input ref={ref} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={label} aria-label={label} enterKeyHint="search"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (q) setQ(''); else e.currentTarget.blur(); } }} />
      {q ? <button type="button" onClick={() => { setQ(''); ref.current?.focus(); }} aria-label={t('Suche leeren')}><Icon n="x" size={12} /></button> : hint ? <kbd>{hint}</kbd> : null}
    </label>
  );
}
/** Trifft die Suche? Alle Wörter müssen irgendwo vorkommen, Groß/klein egal. */
export function matches(q: string, ...parts: (string | undefined)[]) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = parts.filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}
