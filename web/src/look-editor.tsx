import { useRef, useState } from 'react';
import { call, type AgentT, type Status } from './api';
import { Bot, Icon } from './ui';
import { act } from './bus';
import { LOOK_NAMES, LOOK_OPTS, fullLook, randomLook, type Look, type LookKey } from './look';
import { t, lang } from './i18n';

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
// „Ton“ (colour) without t(): the same key means „Tone“ (tone of voice) in knowledge, and the dictionary knows only one version per word.
const COLOR_NAMES: Record<string, string> = { ember: t('Glut'), amber: t('Bernstein'), lime: t('Limette'), mint: t('Minze'), teal: t('Petrol'), sky: t('Himmel'), violet: t('Violett'), rose: t('Rose'), clay: lang === 'en' ? 'Clay' : 'Ton', slate: t('Schiefer') };
const PARTS: LookKey[] = ['eyes', 'mouth', 'extra', 'fur'];

/**
 * Put together an agent's look: large figure at the top, below it each option as a small figure that already wears
 * exactly that change. So you see what it will look like before clicking. Saves immediately, the figure changes everywhere in the app.
 */
export function LookEditor({ agent, status }: { agent: AgentT; status: Status }) {
  // Locally ahead of time, so the large figure switches without waiting for the server.
  const [mine, setMine] = useState<{ look: Look; color: string } | null>(null);
  const look = mine?.look ?? agent.look ?? {};
  const color = mine?.color ?? agent.color;
  const l = fullLook(look);
  // Latest state even between two clicks before the next render, otherwise the second overwrites the first.
  const latest = useRef({ look, color });
  latest.current = mine ?? { look, color };
  const chief = !!agent.isChief;
  /** The coordinator is always yellow (face-sun), in the small previews too. */
  const tint = chief ? 'sun' : color;

  const save = (next: Look, nextColor = latest.current.color) => {
    const m = { look: next, color: nextColor };
    latest.current = m;
    setMine(m);
    const body: Partial<AgentT> = { look: next };
    if (nextColor !== agent.color) body.color = nextColor;
    // Only reset if the next click hasn't already come in meanwhile.
    void act(call('PATCH', `/agents/${agent.id}`, body)).then(() => setMine((cur) => (cur === m ? null : cur)));
  };
  const set = (k: LookKey | 'cheeks', v: string | boolean) => save({ ...latest.current.look, [k]: v });
  const shuffle = () => save(randomLook(), chief ? color : COLORS[Math.floor(Math.random() * COLORS.length)]);

  return (
    <div className="lk">
      <div className="lk-stage">
        <Bot color={color} seed={agent.id} look={look} status={status} size={148} />
        <div className="lk-stage-act">
          <button className="btn ghost small" onClick={shuffle} title={t('Zufälliges Aussehen')}><Icon n="shuffle" size={14} />{t('Würfeln')}</button>
          {agent.look && <button className="btn ghost small" onClick={() => save({})} title={t('Zurück zum schlichten Plüsch')}>{t('Schlicht')}</button>}
        </div>
      </div>

      {!chief && <section className="lk-sec">
        <small>{t('Farbe')}</small>
        <div className="lk-opts" role="radiogroup" aria-label={t('Farbe')}>
          {COLORS.map((c) => (
            <button key={c} role="radio" aria-checked={color === c} className={'lk-opt' + (color === c ? ' on' : '')} title={COLOR_NAMES[c]} aria-label={COLOR_NAMES[c]} onClick={() => save(latest.current.look, c)}>
              <Bot color={c} seed={agent.id + ':c'} look={look} size={40} />
            </button>
          ))}
        </div>
      </section>}

      {PARTS.map((k) => (
        <section className="lk-sec" key={k}>
          <small>{LOOK_NAMES[k].title}</small>
          <div className="lk-opts" role="radiogroup" aria-label={LOOK_NAMES[k].title}>
            {LOOK_OPTS[k].map((v) => {
              const on = l[k] === v;
              return (
                <button key={v} role="radio" aria-checked={on} className={'lk-opt' + (on ? ' on' : '')} title={LOOK_NAMES[k].names[v]} onClick={() => set(k, v)}>
                  <Bot color={tint} seed={agent.id + ':' + k} look={{ ...look, [k]: v }} size={40} />
                  <span>{LOOK_NAMES[k].names[v]}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      <button className={'ap-sw' + (l.cheeks ? ' on' : '')} role="switch" aria-checked={l.cheeks} onClick={() => set('cheeks', !l.cheeks)}>
        <span className="ap-ic"><Icon n="smile" size={15} /></span>
        <span className="grow"><b>{t('Bäckchen')}</b><small>{t('Rosa Wangen unter den Augen')}</small></span>
        <i className={'switch sm' + (l.cheeks ? ' on' : '')} />
      </button>
      {chief && <p className="ap-hint">{t('Die Koordination behält ihr Gelb, damit man sie im Team sofort erkennt.')}</p>}
    </div>
  );
}
