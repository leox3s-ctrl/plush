import { useEffect, useRef, useState, type FormEvent } from 'react';
import { call, type State, type AgentT } from './api';
import { Bot, Icon, SHAPES, FACE, type Shape } from './ui';
import { go, act, calm } from './bus';
import { t } from './i18n';

/* New figure: pick a silhouette and a colour, give it a name. Nothing else.
   The figure then says hello by itself and asks, based on its name, what it should take care of
   (server: welcome() in runtime.ts); its job comes out of that conversation. */

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

/** team: from #/hire/<Team>, the figure joins that team. */
export function HireDialog({ s, close, team }: { s: State; close: () => void; team?: string }) {
  const taken = s.agents.map((a) => a.color);
  const [name, setName] = useState('');
  const [shape, setShape] = useState<Shape>(() => pick(SHAPES));
  const [color, setColor] = useState(() => pick(COLORS.filter((c) => !taken.includes(c)).length ? COLORS.filter((c) => !taken.includes(c)) : COLORS));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  /* Escape closes; focus comes back to where it was. */
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    input.current?.focus();
    const f = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); close(); };
    addEventListener('keydown', f, true);
    return () => { removeEventListener('keydown', f, true); prev?.focus?.(); };
  }, []);

  /** Guards against double clicks: each click would otherwise create another figure. */
  const create = async (e?: FormEvent) => {
    e?.preventDefault();
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    const box = team && s.settings.boxes.includes(team) ? team : undefined;
    const a = await act(call<AgentT>('POST', '/agents', { name: n, color, look: { shape }, tools: ['web', 'files'], welcome: true, ...(box ? { box } : {}) }));
    if (!a) return setBusy(false);
    setDone(true);
    setTimeout(() => go('a/' + a.id), calm() ? 0 : 420);
  };

  return (
    <div className="hd-veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="hs" role="dialog" aria-modal="true" aria-labelledby="hs-title" onSubmit={create}>
        <button type="button" className="hs-x" aria-label={t('Schließen')} onClick={close}><Icon n="x" size={16} /></button>
        <h1 id="hs-title" className="hs-title">{t('Neuer Bot')}</h1>

        <div className={'hs-figure' + (done ? ' done' : '')} key={shape + color}>
          <Bot color={color} seed="hire-new" shape={shape} status={busy ? 'running' : 'idle'} size={104} />
        </div>

        <input ref={input} className="hs-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Name')} aria-label={t('Name des Bots')} maxLength={40} disabled={busy} />
        <p className="hs-hint">{t('Zum Beispiel „YouTube-Skripte“ oder „Rechnungen“. Er stellt sich vor und fragt dich, wobei er helfen soll.')}</p>

        <div className="hs-pick">
          <div className="hs-row" role="radiogroup" aria-label={t('Form')}>
            {SHAPES.map((x) => (
              <button type="button" key={x} role="radio" aria-checked={shape === x} className={'hs-shape' + (shape === x ? ' on' : '')} onClick={() => setShape(x)}>
                <Bot color={color} seed={'pick:' + x} shape={x} size={30} />
              </button>
            ))}
          </div>
          <div className="hs-row dots" role="radiogroup" aria-label={t('Farbe')}>
            {COLORS.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c} className={'hs-dot' + (color === c ? ' on' : '')} style={{ background: FACE[c] }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>

        <button className="hs-go" disabled={!name.trim() || busy}>{busy ? <><i className="spin" />{t('Wird erstellt …')}</> : t('Erstellen')}</button>
      </form>
    </div>
  );
}
