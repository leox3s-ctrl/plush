import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import './select.css';
import { ProviderLogo } from './provider-logo';

/** groupLogo: Logo vor der Gruppen-Überschrift (Anbieter, siehe provider-logo.tsx). */
export type Opt = { value: string; label: string; hint?: string; group?: string; groupLogo?: string };
type Props = {
  value: string;
  options: Opt[];
  onChange: (v: string) => void;
  label?: string;
  variant?: 'field' | 'bare';
  placement?: 'auto' | 'up' | 'down';
  render?: (o: Opt) => ReactNode;
  newLabel?: string;
  id?: string;
};
const NEW = '\u0000new';

export function Select({ value, options, onChange, label, variant = 'field', placement = 'auto', render, newLabel, id }: Props) {
  const uid = useId(), base = id ?? 'sel' + uid.replace(/:/g, '');
  const [open, setOpen] = useState(false);
  const [act, setAct] = useState(0);
  const [up, setUp] = useState(false);
  const [right, setRight] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  const nav: Opt[] = newLabel ? [...options, { value: NEW, label: newLabel }] : options;
  const cur = options.find((o) => o.value === value) ?? { value, label: value };
  const oid = (i: number) => `${base}-o${i}`;

  const show = () => { const i = options.findIndex((o) => o.value === value); setAct(i < 0 ? 0 : i); setEdit(null); setOpen(true); };
  const close = (focus = true) => { setOpen(false); setEdit(null); if (focus) btn.current?.focus(); };
  const pick = (i: number) => { const o = nav[i]; if (!o) return; if (o.value === NEW) return setEdit(''); onChange(o.value); close(); };

  useLayoutEffect(() => {
    if (!open || !btn.current || !menu.current) return;
    const r = btn.current.getBoundingClientRect(), h = menu.current.offsetHeight, w = menu.current.offsetWidth, below = innerHeight - r.bottom;
    setUp(placement === 'up' || (placement === 'auto' && below < h + 8 && r.top > below));
    setRight(r.left + w > innerWidth - 8 && r.right - w >= 0);
    list.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => { if (open && edit === null) document.getElementById(oid(act))?.scrollIntoView({ block: 'nearest' }); }, [open, act, edit]);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) close(false); };
    document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f);
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    const k = e.key, n = nav.length;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (k === 'Tab') close();
    else if (!n) return;
    else if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); setAct((a) => (a + (k === 'ArrowDown' ? 1 : -1) + n) % n); }
    else if (k === 'Home' || k === 'End') { e.preventDefault(); setAct(k === 'Home' ? 0 : n - 1); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); pick(act); }
    else if (k.length === 1 && k.trim() && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const c = k.toLowerCase();
      for (let j = 1; j <= n; j++) { const i = (act + j) % n; if (nav[i].label.toLowerCase().startsWith(c)) { setAct(i); break; } }
    }
  };
  const onEditKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); const t = (edit ?? '').trim(); if (t) { onChange(t); close(); } }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEdit(null); list.current?.focus({ preventScroll: true }); }
    else if (e.key === 'Tab') close();
  };

  const row = (o: Opt, i: number, extra = '', body: ReactNode = render ? render(o) : o.label) => {
    const sel = o.value === value && o.value !== NEW;
    return (
      <div key={i} id={oid(i)} role="option" aria-selected={sel} className={'sel-opt' + extra + (i === act ? ' sel-on' : '') + (sel ? ' sel-cur' : '')}
        onMouseMove={() => i !== act && setAct(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)}>
        <span className="sel-lbl">{body}</span>
        {o.hint && <span className="sel-hint">{o.hint}</span>}
        <span className="sel-chk" aria-hidden="true" />
      </div>
    );
  };
  const chunks: { g?: string; items: [Opt, number][] }[] = [];
  options.forEach((o, i) => { if (!chunks.length || chunks[chunks.length - 1].g !== o.group) chunks.push({ g: o.group, items: [] }); chunks[chunks.length - 1].items.push([o, i]); });

  return (
    <div ref={wrap} className={`sel sel-${variant}` + (open ? ' sel-open' : '')}>
      <button ref={btn} type="button" id={id} className="sel-trigger" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? base + '-list' : undefined}
        aria-label={label ? `${label}: ${cur.label}` : undefined} onClick={() => (open ? close() : show())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); } }}>
        <span className="sel-val">{render ? render(cur) : cur.label || ' '}</span>
        {variant === 'field' && cur.hint && <span className="sel-hint">{cur.hint}</span>}
      </button>
      {open && (
        <div ref={menu} className={'sel-menu' + (up ? ' sel-up' : '') + (right ? ' sel-right' : '')}>
          <div ref={list} id={base + '-list'} role="listbox" tabIndex={-1} className="sel-list" aria-label={label}
            aria-activedescendant={edit === null && nav.length ? oid(act) : undefined} onKeyDown={onKey}>
            {chunks.map((c, ci) => c.g
              ? <div key={ci} role="group" aria-labelledby={`${base}-g${ci}`}><div id={`${base}-g${ci}`} className="sel-grp" aria-hidden="true">{c.items[0]?.[0].groupLogo && <ProviderLogo id={c.items[0][0].groupLogo} size={13} />}{c.g}</div>{c.items.map(([o, i]) => row(o, i))}</div>
              : <Fragment key={ci}>{c.items.map(([o, i]) => row(o, i))}</Fragment>)}
            {newLabel && edit === null && row(nav[options.length], options.length, ' sel-add', '+ ' + newLabel)}
          </div>
          {edit !== null && (
            <div className="sel-new">
              <input autoFocus className="sel-input" value={edit} placeholder={newLabel} aria-label={newLabel} onChange={(e) => setEdit(e.target.value)} onKeyDown={onEditKey} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
