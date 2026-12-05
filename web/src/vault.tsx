import { useEffect, useRef, useState, type FormEvent } from 'react';
import { call, ago, varNames, suggestKey, type State, type VaultT, type AgentT } from './api';
import { Bot, Icon, SearchField, matches } from './ui';
import { act, toast, go, calm } from './bus';
import { AdminOnly, canAdmin } from './members';
import { t, locale } from './i18n';

type Form = {
  id?: string; kind: 'secret' | 'login'; name: string; key: string; keyTouched: boolean; description: string;
  url: string; username: string; value: string; sharedWithAll: boolean; agentIds: string[];
};
const blank = (kind: Form['kind'] = 'secret', p: Partial<Form> = {}): Form => ({ kind, name: '', key: '', keyTouched: false, description: '', url: '', username: '', value: '', sharedWithAll: false, agentIds: [], ...p });
const fromEntry = (e: VaultT): Form => ({ id: e.id, kind: e.kind, name: e.name, key: e.key, keyTouched: true, description: e.description, url: e.url ?? '', username: e.username ?? '', value: '', sharedWithAll: e.sharedWithAll, agentIds: e.agentIds });

const holders = (s: State, e: VaultT) => (e.sharedWithAll ? s.agents : s.agents.filter((a) => e.agentIds.includes(a.id)));

/** The figure on the bench: a machined key tag. Grey until the entry has a name. */
function Safe({ kind, empty, done, size = 64 }: { kind: Form['kind']; empty?: boolean; done?: boolean; size?: number }) {
  return (
    <span className={'vd-safe' + (empty ? ' empty' : '') + (done ? ' done' : '')} style={{ ['--s' as any]: size + 'px' }} aria-hidden="true">
      <Icon n={done ? 'lock' : kind === 'login' ? 'user' : 'key'} size={Math.round(size * 0.42)} />
    </span>
  );
}

export function Vault({ s }: { s: State }) {
  const [f, setF] = useState<Form | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | Form['kind']>('all');
  const [menu, setMenu] = useState(false);
  const newRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const m = (e: MouseEvent) => { if (!newRef.current?.contains(e.target as Node)) setMenu(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); } };
    addEventListener('mousedown', m); addEventListener('keydown', k, true);
    return () => { removeEventListener('mousedown', m); removeEventListener('keydown', k, true); };
  }, [menu]);
  const admin = canAdmin(s);
  const list = [...s.vault].sort((a, b) => a.name.localeCompare(b.name, locale));
  const nLogin = list.filter((e) => e.kind === 'login').length;
  const shown = list.filter((e) => (kind === 'all' || e.kind === kind) && matches(q, e.name, e.key, e.description, e.url, e.username));
  const create = (k: Form['kind']) => { setMenu(false); setF(blank(k)); };
  const FILTERS: ['all' | Form['kind'], string, number][] = [['all', t('Alle'), list.length], ['login', t('Logins'), nLogin], ['secret', t('Schlüssel'), list.length - nLogin]];
  return (
    <div className="page">
      <header className="title">
        <div className="grow"><h1>{t('Tresor')}</h1><p>{t('Agenten nutzen {var}, nie den Wert.', { var: '§' }).split('§').map((x, k) => (k ? [<code key={k}>$NAME</code>, x] : x))}</p></div>
      </header>
      <AdminOnly s={s} what="den Tresor" />

      <div className="vault-bar">
        <div className="seg vault-seg" role="tablist" aria-label={t('Einträge filtern')}>
          {FILTERS.map(([k, label, n]) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{label}<em>{n}</em></button>
          ))}
        </div>
        <span className="grow" />
        <SearchField q={q} setQ={setQ} label={t('Tresor durchsuchen')} />
        {admin && (
          <div className="vault-new" ref={newRef}>
            <button className="btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{t('Neues Element')}<span className="vault-chev"><Icon n="chev" size={13} /></span></button>
            {menu && (
              <div className="g2-menu below right vault-menu" role="menu">
                <button className="g2-mi" role="menuitem" onClick={() => create('login')}><Icon n="user" size={15} /><span className="grow">{t('Login')}<small>{t('Benutzername und Passwort')}</small></span></button>
                <button className="g2-mi" role="menuitem" onClick={() => create('secret')}><Icon n="key" size={15} /><span className="grow">{t('Schlüssel')}<small>{t('API-Key, Token oder Adresse')}</small></span></button>
              </div>
            )}
          </div>
        )}
      </div>

      {shown.length ? (
        <div className="vault-list">
          {shown.map((e) => {
            const who = holders(s, e);
            // Members see the entries; only an admin can change them.
            const Row: any = admin ? 'button' : 'div';
            return (
              <Row key={e.id} className="vault-row" onClick={admin ? () => setF(fromEntry(e)) : undefined}>
                <Safe kind={e.kind} size={34} />
                <span className="vault-main">
                  <span className="vault-name"><b>{e.name}</b><span className="pill">{e.kind === 'login' ? t('Login') : t('Schlüssel')}</span></span>
                  <span className="vault-vars">{varNames(e).map((v) => <code key={v}>${v}</code>)}{e.url ? <small className="faint">{e.url.replace(/^https?:\/\//, '')}</small> : null}</span>
                </span>
                <span className="vault-who" title={e.sharedWithAll ? t('Alle Agenten, auch neue') : who.map((a) => a.name).join(', ')}>
                  {e.sharedWithAll ? <span className="pill ok">{t('Alle Agenten')}</span> : who.length ? <span className="stack">{who.slice(0, 4).map((a) => <Bot key={a.id} color={a.color} seed={a.id} size={22} />)}{who.length > 4 && <em>+{who.length - 4}</em>}</span> : <span className="pill">{t('niemand')}</span>}
                </span>
                <small className="vault-used">{e.lastUsedAt ? <>{e.lastUsedBy} · {ago(e.lastUsedAt)}</> : '–'}</small>
              </Row>
            );
          })}
        </div>
      ) : (
        <p className="vault-none">
          {list.length ? t('Nichts gefunden.') : admin ? t('Noch nichts gespeichert. Füge über „Neues Element“ ein Login oder einen Schlüssel hinzu.') : t('Noch nichts gespeichert.')}
        </p>
      )}

      {f && admin && <VaultDialog s={s} f={f} setF={setF} />}
    </div>
  );
}

/* New or changed entry, in the slim look of the "new bot" window: a small title, the kind as a quiet
   segmented control, the fields as one card of rows, access as a card of switch rows, one button. */
function VaultDialog({ s, f, setF }: { s: State; f: Form; setF: (f: Form | null) => void }) {
  const [phase, setPhase] = useState<'edit' | 'saving' | 'done'>('edit');
  const [show, setShow] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const id = setTimeout(() => setSure(false), 3500); return () => clearTimeout(id); }, [sure]);
  const firstRef = useRef<HTMLInputElement>(null);
  const set = (p: Partial<Form>) => setF({ ...f, ...p });
  const close = () => setF(null);
  const isNew = !f.id;
  const entry = s.vault.find((e) => e.id === f.id);
  const login = f.kind === 'login';
  const busy = phase !== 'edit';

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    if (isNew) firstRef.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); close(); };
    addEventListener('keydown', k, true);
    return () => { removeEventListener('keydown', k, true); prev?.focus?.(); };
  }, []);

  const ready = !!f.name.trim() && !!f.key && (isNew ? f.value.length >= 4 : true);
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!f.name.trim()) return toast(t('Gib dem Eintrag einen Namen.'));
    if (isNew && f.value.length < 4) return toast(login ? t('Das Passwort fehlt (mindestens 4 Zeichen).') : t('Der Wert fehlt (mindestens 4 Zeichen).'));
    const body: Record<string, unknown> = { name: f.name, key: f.key, description: f.description, sharedWithAll: f.sharedWithAll, agentIds: f.agentIds };
    if (isNew) body.kind = f.kind;
    if (login) { body.url = f.url; body.username = f.username; }
    if (f.value) body.value = f.value;
    setPhase('saving');
    act(isNew ? call('POST', '/vault', body) : call('PATCH', `/vault/${f.id}`, body)).then((r) => {
      if (!r) return setPhase('edit');
      setPhase('done');
      setTimeout(close, calm() ? 0 : 600);
    });
  };
  const del = () => {
    if (!sure) return setSure(true);
    act(call('DELETE', `/vault/${f.id}`)).then((r) => { if (r) { close(); toast(t('„{name}“ ist gelöscht.', { name: f.name })); } });
  };
  const toggle = (id: string) => set({ agentIds: f.agentIds.includes(id) ? f.agentIds.filter((x) => x !== id) : [...f.agentIds, id] });
  const title = isNew ? (login ? t('Neues Login') : t('Neuer Schlüssel')) : f.name || t('Eintrag');

  return (
    <div className="hd-veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="vs" role="dialog" aria-modal="true" aria-labelledby="vs-title" onSubmit={save} autoComplete="off">
        <header className="vs-head">
          <h1 id="vs-title">{title}</h1>
          <button type="button" className="hs-x" aria-label={t('Schließen')} onClick={close}><Icon n="x" size={16} /></button>
        </header>

        {isNew && (
          <div className="seg vault-seg vs-kind" role="radiogroup" aria-label={t('Art')}>
            {([['secret', 'key', t('Schlüssel')], ['login', 'user', t('Login')]] as const).map(([k, ic, l]) => (
              <button type="button" key={k} role="radio" aria-checked={f.kind === k} className={f.kind === k ? 'on' : ''} disabled={busy} onClick={() => set({ kind: k })}><Icon n={ic} size={14} />{l}</button>
            ))}
          </div>
        )}

        <div className="vs-card">
          <label className="vs-row"><span>{t('Name')}</span>
            <input ref={firstRef} value={f.name} onChange={(e) => set({ name: e.target.value, ...(f.keyTouched ? {} : { key: suggestKey(e.target.value) }) })} placeholder={login ? t('Kundenportal') : t('CRM API-Key')} maxLength={60} disabled={busy} />
          </label>
          <label className="vs-row" title={t('Agenten nutzen {var}, nie den Wert.', { var: '$' + (f.key || 'NAME') })}><span>{t('Variable')}</span>
            <span className="vs-var mono"><i>$</i><input value={f.key} onChange={(e) => set({ key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''), keyTouched: true })} placeholder="NAME" maxLength={48} spellCheck={false} disabled={busy} /></span>
          </label>
          {login && (
            <>
              <label className="vs-row"><span>{t('Website')}</span><input value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" disabled={busy} /></label>
              <label className="vs-row"><span>{t('Benutzername')}</span><input value={f.username} onChange={(e) => set({ username: e.target.value })} placeholder={t('E-Mail oder Name')} autoComplete="off" disabled={busy} /></label>
            </>
          )}
          <label className="vs-row"><span>{login ? t('Passwort') : t('Wert')}</span>
            <input className="mono" type={show ? 'text' : 'password'} value={f.value} onChange={(e) => set({ value: e.target.value })} autoComplete="new-password" spellCheck={false} disabled={busy}
              placeholder={isNew ? (login ? t('Passwort einfügen …') : t('Token, API-Key oder Adresse')) : t('Gespeichert · neu einfügen zum Ersetzen')} />
            {f.value && <button type="button" className="vs-show" onClick={() => setShow(!show)}>{show ? t('Verbergen') : t('Zeigen')}</button>}
          </label>
          <label className="vs-row"><span>{t('Wofür')}</span><input value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder={t('Optional, sieht der Agent')} disabled={busy} /></label>
        </div>

        <h2 className="vs-k">{t('Zugriff')}</h2>
        <div className="vs-card">
          <button type="button" role="switch" aria-checked={f.sharedWithAll} className="vs-row vs-sw" disabled={busy} onClick={() => set({ sharedWithAll: !f.sharedWithAll })}>
            <span className="grow"><b>{t('Alle Agenten')}</b><small>{t('Auch neue')}</small></span>
            <i className={'switch sm' + (f.sharedWithAll ? ' on' : '')} />
          </button>
          {!f.sharedWithAll && s.agents.map((a) => (
            <button type="button" key={a.id} role="switch" aria-checked={f.agentIds.includes(a.id)} className="vs-row vs-sw" disabled={busy} onClick={() => toggle(a.id)}>
              <Bot color={a.color} seed={a.id} size={22} />
              <span className="grow"><b>{a.name}</b>{!a.tools.includes('shell') && <small>{t('braucht „Befehle“')}</small>}</span>
              <i className={'switch sm' + (f.agentIds.includes(a.id) ? ' on' : '')} />
            </button>
          ))}
        </div>
        <p className="vs-note">{t('Jeder Befehl mit dem Eintrag braucht dein Ja.')}</p>

        <footer className="vs-foot">
          {!isNew && (
            <>
              <button type="button" className="vs-del" onClick={del} disabled={busy}>{sure ? t('Wirklich löschen?') : t('Löschen')}</button>
              <small className="vs-used">{entry?.lastUsedAt ? t('Zuletzt genutzt von {name}, {when}', { name: entry.lastUsedBy, when: ago(entry.lastUsedAt) }) : t('Noch nie genutzt')}</small>
            </>
          )}
          <button className={'hs-go vs-go' + (isNew ? ' wide' : '')} disabled={!ready || busy}>
            {phase === 'saving' ? <><i className="spin" />{t('Speichert …')}</> : phase === 'done' ? <><Icon n="check" size={15} />{t('Gespeichert')}</> : isNew ? t('In den Tresor') : t('Speichern')}
          </button>
        </footer>
      </form>
    </div>
  );
}

/** Card in an agent's settings: which entries it holds. */
export function AgentVault({ s, agent }: { s: State; agent: AgentT }) {
  const patch = (e: VaultT, on: boolean) => act(call('PATCH', `/vault/${e.id}`, { agentIds: on ? [...e.agentIds, agent.id] : e.agentIds.filter((x) => x !== agent.id) }));
  const shell = agent.tools.includes('shell');
  const admin = canAdmin(s);
  return (
    <section className="card">
      <div className="row"><h3 className="grow">{t('Tresor')}</h3><button className="btn ghost small" onClick={() => go('vault')}><Icon n="lock" size={14} />{t('Öffnen')}</button></div>
      {s.vault.length ? (
        <div className="opts one">
          {s.vault.map((e) => {
            const on = e.sharedWithAll || e.agentIds.includes(agent.id);
            return (
              <button key={e.id} className={'opt' + (on ? ' on' : '')} disabled={e.sharedWithAll || !admin} title={e.sharedWithAll ? t('Für alle Agenten freigegeben. Ändern im Tresor.') : !admin ? t('Nur Admins können das ändern.') : undefined} onClick={() => patch(e, !on)}>
                <i className="check"><Icon n="check" size={13} /></i>
                <span><b>{e.name}</b><small className="mono">{varNames(e).map((v) => '$' + v).join(' · ')}{e.sharedWithAll ? ' · ' + t('alle Agenten') : ''}</small></span>
              </button>
            );
          })}
        </div>
      ) : <p className="faint small">{t('Noch nichts im Tresor.')}</p>}
      {!shell && s.vault.some((e) => e.sharedWithAll || e.agentIds.includes(agent.id)) && <p className="hint">{t('Braucht das Werkzeug „Befehle“.')}</p>}
    </section>
  );
}
