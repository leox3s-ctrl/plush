import { useEffect, useRef, useState, type FormEvent } from 'react';
import { call, ago, varNames, suggestKey, type State, type VaultT, type AgentT } from './api';
import { Bot, Icon, SearchField, fitPop, matches } from './ui';
import { act, toast, go, calm } from './bus';
import { AdminOnly, canAdmin } from './members';
import { t, locale } from './i18n';

type Form = {
  id?: string; kind: 'secret' | 'login'; name: string; key: string; keyTouched: boolean; description: string;
  url: string; username: string; value: string; sharedWithAll: boolean; agentIds: string[];
};
const blank = (kind: Form['kind'] = 'secret', p: Partial<Form> = {}): Form => ({ kind, name: '', key: '', keyTouched: false, description: '', url: '', username: '', value: '', sharedWithAll: false, agentIds: [], ...p });
const fromEntry = (e: VaultT): Form => ({ id: e.id, kind: e.kind, name: e.name, key: e.key, keyTouched: true, description: e.description, url: e.url ?? '', username: e.username ?? '', value: '', sharedWithAll: e.sharedWithAll, agentIds: e.agentIds });

const IDEAS: { label: string; hint: string; f: Partial<Form> & { kind: Form['kind'] } }[] = [
  { label: t('API-Schlüssel'), hint: t('Token für ein CRM, Newsletter-Tool oder eine andere API.'), f: { kind: 'secret', name: t('CRM API-Key'), description: t('Für Abfragen an die CRM-API') } },
  { label: t('Website-Login'), hint: t('Benutzername und Passwort für ein Portal oder Backend.'), f: { kind: 'login', name: t('Kundenportal'), url: 'https://' } },
  { label: t('Datenbank-Adresse'), hint: t('Verbindungs-URL mit Passwort, am besten nur lesend.'), f: { kind: 'secret', name: t('Datenbank URL'), description: t('Nur lesend') } },
];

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

function VaultDialog({ s, f, setF }: { s: State; f: Form; setF: (f: Form | null) => void }) {
  const [pop, setPop] = useState<'kind' | 'who' | null>(null);
  const [phase, setPhase] = useState<'edit' | 'saving' | 'done'>('edit');
  const [show, setShow] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const id = setTimeout(() => setSure(false), 3500); return () => clearTimeout(id); }, [sure]);
  const valRef = useRef<HTMLInputElement>(null);
  const set = (p: Partial<Form>) => setF({ ...f, ...p });
  const close = () => setF(null);
  const isNew = !f.id;
  const entry = s.vault.find((e) => e.id === f.id);
  const login = f.kind === 'login';
  const vars = f.key ? varNames({ kind: f.kind, key: f.key }) : [];
  const [no] = useState(() => String(isNew ? s.vault.length + 1 : s.vault.findIndex((e) => e.id === f.id) + 1).padStart(2, '0'));

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    if (isNew) valRef.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); setPop((p) => { if (p) return null; close(); return p; }); };
    addEventListener('keydown', k, true);
    return () => { removeEventListener('keydown', k, true); prev?.focus?.(); };
  }, []);
  useEffect(() => { if (!pop) return; const m = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.hd-pop, .hd-chip')) setPop(null); }; addEventListener('mousedown', m); return () => removeEventListener('mousedown', m); }, [pop]);

  const ready = !!f.name.trim() && !!f.key && (isNew ? f.value.length >= 4 : true);
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!f.name.trim()) return toast(t('Gib dem Eintrag einen Namen.'));
    if (isNew && f.value.length < 4) return toast(login ? t('Das Passwort fehlt (mindestens 4 Zeichen).') : t('Der Wert fehlt (mindestens 4 Zeichen).'));
    const body: Record<string, unknown> = { name: f.name, key: f.key, description: f.description, sharedWithAll: f.sharedWithAll, agentIds: f.agentIds };
    if (isNew) body.kind = f.kind;
    if (login) { body.url = f.url; body.username = f.username; }
    if (f.value) body.value = f.value;
    setPhase('saving'); setPop(null);
    act(isNew ? call('POST', '/vault', body) : call('PATCH', `/vault/${f.id}`, body)).then((r) => {
      if (!r) return setPhase('edit');
      setPhase('done');
      setTimeout(close, calm() ? 0 : 900);
    });
  };
  const del = () => {
    if (!sure) return setSure(true);
    act(call('DELETE', `/vault/${f.id}`)).then((r) => { if (r) { close(); toast(t('„{name}“ ist gelöscht.', { name: f.name })); } });
  };
  const toggle = (id: string) => set({ sharedWithAll: false, agentIds: f.agentIds.includes(id) ? f.agentIds.filter((x) => x !== id) : [...f.agentIds, id] });
  const who = f.sharedWithAll ? t('Alle Agenten') : f.agentIds.length ? s.agents.filter((a) => f.agentIds.includes(a.id)).map((a) => a.name).join(', ') : t('Für niemanden');
  const useIdea = (i: (typeof IDEAS)[number]) => { setF(blank(i.f.kind, { ...i.f, key: suggestKey(i.f.name ?? ''), value: f.value, agentIds: f.agentIds, sharedWithAll: f.sharedWithAll })); requestAnimationFrame(() => valRef.current?.focus()); };

  return (
    <div className="hd-veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="hd vd" role="dialog" aria-modal="true" aria-labelledby="vd-title">
        <button className="mini hd-x" aria-label={t('Schließen')} onClick={close}><Icon n="x" size={17} /></button>

        <header className="hd-head">
          <div className={'hd-figure' + (phase === 'done' ? ' hired' : '')} key={f.kind}>
            <Safe kind={f.kind} empty={!f.name.trim() && phase === 'edit'} done={phase === 'done'} />
          </div>
          <p className="hd-kicker mono">{t('Eintrag Nr. {no}', { no })}{vars.length ? ` · ${vars.map((v) => '$' + v).join(' · ')}` : ''}</p>
          <h1 id="vd-title">{isNew ? t('Was kommt in den Tresor?') : f.name || t('Eintrag')}</h1>
        </header>

        <form className={'hd-compose vd-compose' + (phase !== 'edit' ? ' busy' : '')} onSubmit={save} autoComplete="off">
          {login && (
            <div className="vd-row2">
              <label><span>{t('Website')}</span><input value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" disabled={phase !== 'edit'} /></label>
              <label><span>{t('Benutzername')}</span><input value={f.username} onChange={(e) => set({ username: e.target.value })} placeholder={t('E-Mail oder Name')} autoComplete="off" disabled={phase !== 'edit'} /></label>
            </div>
          )}
          <div className="vd-secret">
            <input ref={valRef} type={show ? 'text' : 'password'} value={f.value} onChange={(e) => set({ value: e.target.value })} autoComplete="new-password" spellCheck={false} disabled={phase !== 'edit'}
              aria-label={login ? t('Passwort') : t('Wert')} placeholder={isNew ? (login ? t('Passwort einfügen …') : t('Schlüssel, Token oder Adresse einfügen …')) : t('Gespeichert · neu einfügen zum Ersetzen')}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); }} />
            {f.value && <button type="button" className="hd-link" onClick={() => setShow(!show)}>{show ? t('Verbergen') : t('Zeigen')}</button>}
          </div>
          <input className="vd-desc" value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder={t('Wofür? (optional, sieht der Agent)')} disabled={phase !== 'edit'} />
          <div className="hd-bar">
            <label className={'hd-chip name' + (f.name ? ' set' : '')}>
              <Icon n="tag" size={14} />
              <input value={f.name} onChange={(e) => set({ name: e.target.value, ...(f.keyTouched ? {} : { key: suggestKey(e.target.value) }) })} placeholder={t('Name geben …')} aria-label={t('Name')} maxLength={60} disabled={phase !== 'edit'} size={Math.max(10, f.name.length + 1)} />
            </label>
            <label className={'hd-chip name mono' + (f.key ? ' set' : '')} title={t('Variablenname')}>
              <span className="vd-dollar">$</span>
              <input value={f.key} onChange={(e) => set({ key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''), keyTouched: true })} placeholder="NAME" aria-label={t('Variablenname')} maxLength={48} disabled={phase !== 'edit'} size={Math.max(6, f.key.length + 1)} spellCheck={false} />
            </label>
            {isNew && (
              <div className="hd-anchor">
                <button type="button" className={'hd-chip' + (pop === 'kind' ? ' open' : '')} aria-expanded={pop === 'kind'} onClick={() => setPop(pop === 'kind' ? null : 'kind')}><Icon n={login ? 'user' : 'key'} size={14} />{login ? t('Login') : t('Schlüssel')}</button>
                {pop === 'kind' && (
                  <div className="hd-pop" role="menu" ref={fitPop}>
                    {([['secret', 'key', t('Schlüssel'), t('Ein Wert: Token, API-Key, Adresse')], ['login', 'user', t('Login'), t('Benutzername und Passwort')]] as const).map(([k, ic, l, h]) => (
                      <button type="button" key={k} role="menuitemradio" aria-checked={f.kind === k} className={'hd-opt' + (f.kind === k ? ' on' : '')} onClick={() => { set({ kind: k }); setPop(null); }}>
                        <i className="dotr" /><Icon n={ic} size={15} /><span><b>{l}</b><small>{h}</small></span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="hd-anchor">
              <button type="button" className={'hd-chip' + (f.sharedWithAll || f.agentIds.length ? ' set' : '') + (pop === 'who' ? ' open' : '')} aria-expanded={pop === 'who'} onClick={() => setPop(pop === 'who' ? null : 'who')}><Icon n="shield" size={14} /><span className="vd-who">{who}</span></button>
              {pop === 'who' && (
                <div className="hd-pop vd-pop" role="menu" ref={fitPop}>
                  <button type="button" role="menuitemcheckbox" aria-checked={f.sharedWithAll} className={'hd-opt' + (f.sharedWithAll ? ' on' : '')} onClick={() => set({ sharedWithAll: !f.sharedWithAll })}>
                    <i className="check"><Icon n="check" size={12} /></i><span><b>{t('Alle Agenten')}</b><small>{t('Auch neue')}</small></span>
                  </button>
                  {s.agents.map((a) => (
                    <button type="button" key={a.id} role="menuitemcheckbox" aria-checked={f.sharedWithAll || f.agentIds.includes(a.id)} className={'hd-opt' + (f.sharedWithAll || f.agentIds.includes(a.id) ? ' on' : '')} disabled={f.sharedWithAll} onClick={() => toggle(a.id)}>
                      <i className="check"><Icon n="check" size={12} /></i><Bot color={a.color} seed={a.id} size={20} /><span><b>{a.name}</b>{!a.tools.includes('shell') && <small>{t('braucht „Befehle“')}</small>}</span>
                    </button>
                  ))}
                  <p className="hd-pop-note">{t('Jeder Befehl mit dem Eintrag braucht dein Ja.')}</p>
                </div>
              )}
            </div>
            <span className="grow" />
            <button className="btn relief hd-go" disabled={!ready || phase !== 'edit'}>
              {phase === 'saving' ? <><i className="spin" />{t('Verschließt …')}</> : <>{isNew ? t('In den Tresor') : t('Speichern')}<Icon n="lock" size={15} /></>}
            </button>
          </div>
          {phase === 'done' && <span className="stamp approve hd-stamp">{t('Verschlossen')}</span>}
        </form>

        {isNew ? (
          <section className={'hd-ideas' + (phase !== 'edit' ? ' wait' : '')}>
            <div className="hd-ideas-head"><span><Icon n="spark" size={14} />{t('Häufige Einträge')}</span></div>
            <div className="hd-cards">
              {IDEAS.map((i) => (
                <button key={i.label} className="hd-card" onClick={() => useIdea(i)}>
                  <span className="hd-card-top"><Safe kind={i.f.kind} size={34} /></span>
                  <b>{i.label}</b>
                  <small>{i.hint}</small>
                  <span className="hd-use">{t('Übernehmen')}<Icon n="arrow" size={13} /></span>
                </button>
              ))}
            </div>
          </section>
        ) : (
          <footer className="vd-foot">
            <small className="faint">{entry?.lastUsedAt ? t('Zuletzt genutzt von {name}, {when}', { name: entry.lastUsedBy, when: ago(entry.lastUsedAt) }) : t('Noch nie genutzt')}</small>
            <span className="grow" />
            <button type="button" className="btn danger small" onClick={del}>{sure ? t('Wirklich löschen?') : t('Löschen')}</button>
          </footer>
        )}
      </div>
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
