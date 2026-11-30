import { useEffect, useRef, useState, type ReactNode, type KeyboardEvent as RKeyboardEvent } from 'react';
import { t, lang, LANGS, type Lang } from './i18n';
import './lang-menu.css';

/* Flags as inline SVG: emoji flags don't render on Windows (they show "DE"/"GB" letters). */
const FLAGS: Record<Lang, ReactNode> = {
  de: (
    <svg viewBox="0 0 5 3" aria-hidden="true">
      <rect width="5" height="1" y="0" fill="#000" />
      <rect width="5" height="1" y="1" fill="#DD0000" />
      <rect width="5" height="1" y="2" fill="#FFCE00" />
    </svg>
  ),
  en: (
    <svg viewBox="0 0 60 30" aria-hidden="true">
      <clipPath id="lm-uk-s"><path d="M0,0 v30 h60 v-30 z" /></clipPath>
      <clipPath id="lm-uk-t"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" /></clipPath>
      <g clipPath="url(#lm-uk-s)">
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" clipPath="url(#lm-uk-t)" stroke="#C8102E" strokeWidth="4" />
        <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  ),
};

const Flag = ({ l }: { l: Lang }) => <span className="lm-flag">{FLAGS[l]}</span>;

/** Language dropdown with flags. `up` opens the list above the button (e.g. at the bottom of the sign-in page). */
export function LangMenu({ onPick, up, className }: { onPick: (l: Lang) => void; up?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const cur = LANGS.find((l) => l.id === lang) ?? LANGS[0];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); root.current?.querySelector<HTMLButtonElement>('.lm-btn')?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    root.current?.querySelector<HTMLButtonElement>('.lm-item.on')?.focus();
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  function move(e: RKeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLButtonElement>('.lm-item') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  }

  return (
    <div ref={root} className={'lm' + (up ? ' lm-up' : '') + (className ? ' ' + className : '')}>
      <button type="button" className="lm-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${t('Sprache')}: ${cur.label}`} onClick={() => setOpen((o) => !o)}>
        <Flag l={cur.id} /><span className="lm-code">{cur.id.toUpperCase()}</span>
        <svg className="lm-chev" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className="lm-list" role="listbox" aria-label={t('Sprache')} onKeyDown={move}>
          {LANGS.map((l) => (
            <button key={l.id} type="button" role="option" aria-selected={l.id === lang} className={'lm-item' + (l.id === lang ? ' on' : '')}
              onClick={() => { setOpen(false); if (l.id !== lang) onPick(l.id); }}>
              <Flag l={l.id} /><span>{l.label}</span>
              {l.id === lang && <svg className="lm-check" viewBox="0 0 12 10" aria-hidden="true"><path d="M1 5l3.5 3.5L11 1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
