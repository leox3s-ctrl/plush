import { useRef, useState } from 'react';
import { call, type AgentT, type Status } from './api';
import { Bot, Icon, SHAPES, shapeOf } from './ui';
import { act } from './bus';
import { SHAPE_NAMES, randomLook, type Look } from './look';
import { t, lang } from './i18n';

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
// „Ton“ (colour) without t(): the same key means „Tone“ (tone of voice) in knowledge, and the dictionary knows only one version per word.
const COLOR_NAMES: Record<string, string> = { ember: t('Glut'), amber: t('Bernstein'), lime: t('Limette'), mint: t('Minze'), teal: t('Petrol'), sky: t('Himmel'), violet: t('Violett'), rose: t('Rose'), clay: lang === 'en' ? 'Clay' : 'Ton', slate: t('Schiefer') };

/**
 * Colour and silhouette. The large figure updates before the server answers, and every other
 * place in the app follows because they all read the same look.
 */
export function LookEditor({ agent, status }: { agent: AgentT; status: Status }) {
  const [mine, setMine] = useState<{ look: Look; color: string } | null>(null);
  const look = mine?.look ?? agent.look ?? {};
  const color = mine?.color ?? agent.color;
  const latest = useRef({ look, color });
  latest.current = mine ?? { look, color };
  const chief = !!agent.isChief;
  const shape = look.shape ?? shapeOf(agent.id);

  const save = (next: Look, nextColor = latest.current.color) => {
    const m = { look: next, color: nextColor };
    latest.current = m;
    setMine(m);
    const body: Partial<AgentT> = { look: next };
    if (nextColor !== agent.color) body.color = nextColor;
    void act(call('PATCH', `/agents/${agent.id}`, body)).then(() => setMine((cur) => (cur === m ? null : cur)));
  };
  const shuffle = () => save(randomLook(), chief ? color : COLORS[Math.floor(Math.random() * COLORS.length)]);

  return (
    <div className="lk">
      <div className="lk-stage">
        <Bot color={color} seed={agent.id} look={chief ? undefined : { shape }} status={status} size={148} />
        {!chief && <div className="lk-stage-act">
          <button className="btn ghost small" onClick={shuffle} title={t('Zufälliges Aussehen')}><Icon n="shuffle" size={14} />{t('Würfeln')}</button>
        </div>}
      </div>

      {!chief && <section className="lk-sec">
        <small>{t('Farbe')}</small>
        <div className="lk-opts" role="radiogroup" aria-label={t('Farbe')}>
          {COLORS.map((c) => (
            <button key={c} role="radio" aria-checked={color === c} className={'lk-opt' + (color === c ? ' on' : '')} title={COLOR_NAMES[c]} aria-label={COLOR_NAMES[c]} onClick={() => save(latest.current.look, c)}>
              <Bot color={c} seed={agent.id} look={{ shape }} size={40} />
            </button>
          ))}
        </div>
      </section>}

      {!chief && <section className="lk-sec">
        <small>{t('Form')}</small>
        <div className="lk-opts" role="radiogroup" aria-label={t('Form')}>
          {SHAPES.map((s) => (
            <button key={s} role="radio" aria-checked={shape === s} className={'lk-opt' + (shape === s ? ' on' : '')} title={SHAPE_NAMES[s]} aria-label={SHAPE_NAMES[s]} onClick={() => save({ shape: s })}>
              <Bot color={color} seed={agent.id + ':' + s} look={{ shape: s }} size={40} />
            </button>
          ))}
        </div>
      </section>}

      {chief && <p className="ap-hint">{t('Die Koordination ist der helle Stern, damit man sie im Team sofort erkennt.')}</p>}
    </div>
  );
}
