import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { call, type State, type EndpointT } from './api';
import { PRESETS, presetOf, ownName, type Preset } from './providers';
import { ProviderLogo } from './provider-logo';
import { Icon } from './ui';
import { toast, act } from './bus';
import { Select } from './select';
import { calmNow } from './prefs';
import { t } from './i18n';
import './provider.css';

/** Weitere Anbieter: verbundene Liste mit Prüfen/Bearbeiten/Entfernen, darunter der Katalog zum Hinzufügen. */
export function EndpointForm({ s, preset, ep, onDone, onCancel }: { s: State; preset: Preset; ep?: EndpointT; onDone: (e: EndpointT) => void; onCancel: () => void }) {
  const api = ep?.api ?? preset.api ?? 'anthropic';
  const [name, setName] = useState(ep?.name ?? (ownName(preset) ? '' : preset.name));
  const [url, setUrl] = useState(ep?.baseUrl ?? preset.baseUrl);
  const [models, setModels] = useState((ep?.models ?? preset.models).join(', '));
  const [auth, setAuth] = useState<string>(ep?.auth ?? preset.auth);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  /* Modelle des Anbieters zum Anklicken (OpenCode-Liste oder GET /models). */
  const [avail, setAvail] = useState<{ id: string; name?: string; free?: boolean }[] | 'run' | null>(null);
  const [filter, setFilter] = useState('');
  const tail = ep ? s.settings.endpointKeys?.[ep.id] : '';
  const picked = models.split(/[\s,]+/).filter(Boolean);
  const toggle = (id: string) => setModels((picked.includes(id) ? picked.filter((m) => m !== id) : [...picked, id]).join(', '));
  const load = () => {
    if (api === 'openai' && !url.trim()) return toast(t('Trag die Adresse des Anbieters ein.'));
    setAvail('run');
    call<{ models: { id: string; name?: string; free?: boolean }[] }>('POST', '/provider/models', { api, baseUrl: url, key, id: ep?.id })
      .then((r) => setAvail(r.models), (er) => { setAvail(null); toast(er.message); });
  };
  useEffect(() => { if (api === 'opencode') load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return toast(t('Trag die Adresse des Anbieters ein.'));
    setBusy(true);
    const body = { name, baseUrl: url, models, auth: api === 'anthropic' ? auth : 'bearer', api, ...(key.trim() ? { key } : !ep && preset.noKey ? { key: 'ollama' } : {}), ...(ep ? {} : { preset: preset.id }) };
    call<EndpointT>(ep ? 'PATCH' : 'POST', ep ? `/provider/endpoints/${ep.id}` : '/provider/endpoints', body)
      .then((r) => { setKey(''); onDone(r); }, (er) => toast(er.message))
      .finally(() => setBusy(false));
  };
  const shownList = avail && avail !== 'run' ? avail.filter((m) => !filter || m.id.toLowerCase().includes(filter.toLowerCase()) || m.name?.toLowerCase().includes(filter.toLowerCase())) : [];
  return (
    <form className="form pv-custom pv-epform" onSubmit={save}>
      {preset.note && <p className="wide mut small">{t(preset.note)}</p>}
      <label>{t('Name')}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('z. B. LiteLLM im Büro')} autoComplete="off" /></label>
      <label>{t('Schlüssel')}{preset.keyUrl && !ep && <a className="pv-keylink" href={preset.keyUrl} target="_blank" rel="noreferrer">{t('Schlüssel holen')} ↗</a>}
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} autoFocus={!!preset.baseUrl && !preset.noKey}
          placeholder={tail ? t('Gespeichert {tail} · neu einfügen', { tail }) : preset.noKey ? t('nicht nötig') : t('Schlüssel einfügen')} /></label>
      {api !== 'opencode' && <label className="wide">{t('Adresse')}<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={api === 'openai' ? 'https://api.example.com/v1' : 'https://llm.example.com'} inputMode="url" autoComplete="off" spellCheck={false} autoFocus={!preset.baseUrl} /></label>}
      <label className="wide">{t('Modelle')}
        <span className="pv-models-row">
          <input value={models} onChange={(e) => setModels(e.target.value)} placeholder={t('z. B. deepseek-chat, glm-4.6')} autoComplete="off" spellCheck={false} />
          {api !== 'anthropic' && <button type="button" className="btn ghost small" disabled={avail === 'run'} onClick={load}>{avail === 'run' ? <i className="spin" /> : null}{t('Modelle laden')}</button>}
        </span>
      </label>
      {avail && avail !== 'run' && (
        <div className="wide pv-avail">
          {avail.length > 12 && <input className="pv-avail-q" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('Modelle durchsuchen')} aria-label={t('Modelle durchsuchen')} />}
          <div className="pv-chips">
            {shownList.slice(0, 80).map((m) => (
              <button type="button" key={m.id} className={'pv-chip' + (picked.includes(m.id) ? ' on' : '')} aria-pressed={picked.includes(m.id)} title={m.name ?? m.id} onClick={() => toggle(m.id)}>
                {picked.includes(m.id) && <Icon n="check" size={12} />}<span className="mono">{m.id}</span>{m.free && <em>{t('kostenlos')}</em>}
              </button>
            ))}
            {!shownList.length && <span className="mut small">{t('Keine Modelle gefunden.')}</span>}
          </div>
        </div>
      )}
      {api === 'anthropic' && <div className="field"><span>{t('Senden als')}</span><Select label={t('Senden als')} value={auth} options={[{ value: 'x-api-key', label: 'x-api-key' }, { value: 'bearer', label: t('Bearer-Token') }]} onChange={setAuth} /></div>}
      <p className="wide mut small">{api === 'anthropic'
        ? t('Modell-IDs mit Komma trennen. Bei jedem Agenten wählst du, welches Modell er nutzt. Alles, was ein Agent liest, geht an diesen Anbieter: Prüf vorher, wie er mit Daten umgeht.')
        : t('Plush übersetzt zwischen Claude Code und diesem Anbieter, deine Agenten behalten ihre Werkzeuge. Wie gut ein Modell mit Werkzeugen umgeht, ist sehr unterschiedlich. Alles, was ein Agent liest, geht an diesen Anbieter.')}</p>
      <div className="wide row"><button className="btn small" disabled={busy || !url.trim() || !models.trim()}>{busy ? <i className="spin" /> : null}{ep ? t('Speichern') : t('Hinzufügen und prüfen')}</button><button type="button" className="btn ghost small" onClick={onCancel}>{t('Abbrechen')}</button></div>
    </form>
  );
}

/** Claude verbinden oder ändern: Abo dieses Rechners, Abo-Token oder API-Key. Weitere Teams nur API-Key. */
export type ClaudeMode = 'subscription' | 'token' | 'apikey';
export function ClaudeForm({ s, mode: start, onDone, onCancel }: { s: State; mode?: ClaudeMode; onDone: () => void; onCancel: () => void }) {
  const p = s.settings;
  const modes: { id: ClaudeMode; title: string; sub: string }[] = [
    ...(p.apiKeyOnly ? [] : [
      ...(p.selfhost ? [] : [{ id: 'subscription' as const, title: t('Claude-Abo auf diesem Rechner'), sub: t('Anmeldung von Claude Code (Pro oder Max). Nichts einzutragen.') }]),
      { id: 'token' as const, title: t('Abo-Token für einen Server'), sub: t('Token im Terminal mit „claude setup-token“ erzeugen.') }]),
    { id: 'apikey', title: t('Anthropic API-Key'), sub: t('Abrechnung pro Token über die Anthropic Console.') },
  ];
  const cur = p.provider === 'custom' ? undefined : p.provider as ClaudeMode;
  const [mode, setMode] = useState<ClaudeMode>(start ?? (cur === 'subscription' && p.selfhost ? 'token' : cur) ?? (p.apiKeyOnly ? 'apikey' : p.selfhost ? 'token' : 'subscription'));
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const has = mode === 'token' ? p.hasToken : mode === 'apikey' ? p.hasApiKey : true;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!val.trim() && !has) return toast(mode === 'token' ? t('Füg zuerst deinen Abo-Token ein.') : t('Füg zuerst deinen API-Key ein.'));
    setBusy(true);
    const body = val.trim() ? (mode === 'token' ? { oauthToken: val } : { apiKey: val }) : { provider: mode };
    call('PATCH', '/settings', body).then(() => { setVal(''); onDone(); }, (er) => toast(er.message)).finally(() => setBusy(false));
  };
  return (
    <form className="pv-claudeform" onSubmit={save}>
      {p.apiKeyOnly && <p className="mut small">{t('Dein Team läuft mit deinem eigenen API-Key von Anthropic. Ein Claude-Abo geht auf diesem Server nicht. Den Key bekommst du unter console.anthropic.com → API Keys.')}</p>}
      <div className="pv-modes" role="radiogroup" aria-label={t('Art der Anmeldung')}>
        {modes.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={'pv-mode' + (mode === m.id ? ' on' : '')} onClick={() => { setMode(m.id); setVal(''); }}>
            <i className="radio" aria-hidden="true" /><span className="pv-t"><b>{m.title}</b><small>{m.sub}</small></span>
          </button>
        ))}
      </div>
      {mode !== 'subscription' && (
        <input type="password" autoComplete="off" autoFocus value={val} onChange={(e) => setVal(e.target.value)} aria-label={mode === 'token' ? t('Abo-Token') : t('API-Key')}
          placeholder={mode === 'token' ? (p.hasToken ? t('Gespeichert {tail} · neu einfügen', { tail: p.tokenTail }) : t('Token einfügen')) : (p.hasApiKey ? t('Gespeichert {tail} · neu einfügen', { tail: p.apiKeyTail }) : 'sk-ant-…')} />
      )}
      <div className="row"><button className="btn small" disabled={busy}>{busy ? <i className="spin" /> : null}{cur ? t('Speichern') : t('Hinzufügen und prüfen')}</button><button type="button" className="btn ghost small" onClick={onCancel}>{t('Abbrechen')}</button></div>
    </form>
  );
}

/** Alle Anbieter in einer Liste: Claude steht neben OpenRouter & Co., darunter der Katalog zum Hinzufügen. */
export function Endpoints({ s, onAdded }: { s: State; onAdded?: (x: 'claude' | EndpointT) => void }) {
  const p = s.settings;
  const list = p.endpoints ?? [];
  /* Claude gilt erst als verbunden, wenn auch etwas eingetragen ist (selbst gehostet gibt es kein Abo „auf diesem Rechner“). */
  const claudeOn = p.provider === 'subscription' ? !p.selfhost : p.provider === 'token' ? p.hasToken : p.provider === 'apikey' ? p.hasApiKey : false;
  const [adding, setAdding] = useState<Preset | 'claude' | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [claudeMode, setClaudeMode] = useState<ClaudeMode | undefined>();
  const [rm, setRm] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, ProviderStatusT | 'run'>>({});
  const test = (id: string) => {
    setTests((x) => ({ ...x, [id]: 'run' }));
    call<ProviderStatusT>('POST', id === 'claude' ? '/provider/claude/test' : `/provider/endpoints/${id}/test`)
      .then((r) => setTests((x) => ({ ...x, [id]: r })), (e) => setTests((x) => ({ ...x, [id]: { ok: false, source: '', model: '', error: e.message } })));
  };
  /* „Neu verbinden“ oben in der Statuskarte öffnet Claude hier zum Bearbeiten. */
  useEffect(() => {
    const on = (e: Event) => { const m = (e as CustomEvent<ClaudeMode | undefined>).detail; setClaudeMode(m); if (claudeOn) setEdit('claude'); else setAdding('claude');
      setTimeout(() => document.querySelector('.pv-claudeform')?.scrollIntoView({ block: 'center', behavior: calmNow() ? 'auto' : 'smooth' }), 80); };
    window.addEventListener('pv-claude', on);
    return () => window.removeEventListener('pv-claude', on);
  }, [claudeOn]);
  const removeEp = (e: EndpointT) => { setRm(null); void act(call('DELETE', `/provider/endpoints/${e.id}`)).then((r) => r && toast(t('{name} entfernt.', { name: e.name }))); };
  const removeClaude = () => { setRm(null); void act(call('PATCH', '/settings', { provider: 'custom', oauthToken: '', apiKey: '' })).then((r) => r && toast(t('{name} entfernt.', { name: 'Claude' }))); };
  const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };
  const presets = PRESETS.filter((x) => !(x.local && p.apiKeyOnly));
  const claudeSub = p.provider === 'token' ? `${t('Abo-Token')}${p.tokenTail ? ' ' + p.tokenTail : ''}` : p.provider === 'apikey' ? `${t('API-Key')}${p.apiKeyTail ? ' ' + p.apiKeyTail : ''}` : t('Claude-Abo auf diesem Rechner');
  const row = (id: string, logo: string, name: string, sub: string, onEdit: () => void, onRemove: () => void, form: ReactNode) => {
    const r = tests[id], st = r === 'run' ? 'run' : r ? (r.ok ? 'ok' : 'bad') : 'idle';
    return (
      <div key={id} className={'pv-ep s-' + st}>
        <div className="pv-ep-row">
          <ProviderLogo id={logo} size={22} />
          <span className="grow pv-t"><b>{name}</b><small className="mono">{sub}</small></span>
          {st !== 'idle' && <span className="pv-light"><i />{st === 'run' ? t('prüft …') : st === 'ok' ? t('verbunden') : t('keine Verbindung')}</span>}
          {rm === id
            ? <><button className="btn danger small" onClick={onRemove}>{t('Entfernen')}</button><button className="btn ghost small" onClick={() => setRm(null)}>{t('Abbrechen')}</button></>
            : <>
              <button className="btn ghost small" disabled={st === 'run'} onClick={() => test(id)}>{t('Prüfen')}</button>
              <button className="mini" title={t('Bearbeiten')} aria-label={t('{name} bearbeiten', { name })} onClick={onEdit}><Icon n="edit" size={14} /></button>
              <button className="mini danger" title={t('Anbieter entfernen')} aria-label={t('{name} entfernen', { name })} onClick={() => setRm(id)}><Icon n="trash" size={14} /></button>
            </>}
        </div>
        {r && r !== 'run' && !r.ok && <p className="pv-result bad"><Icon n="x" size={14} />{r.error || t('Keine Antwort erhalten.')}</p>}
        {r && r !== 'run' && r.ok && <p className="pv-result ok"><Icon n="check" size={14} />{t('Antwortet')}{r.model ? ` · ${r.model}` : ''}</p>}
        {edit === id && form}
      </div>
    );
  };
  const any = claudeOn || list.length > 0;
  return (
    <section className="card">
      <h3>{t('Anbieter')}<small className="faint" title={t('Schlüssel und Token werden nie an die Oberfläche zurückgegeben.')}>{t('Mehrere gleichzeitig · Schlüssel bleiben auf dem Server')}</small></h3>
      {any && (
        <div className="pv-eps">
          {claudeOn && row('claude', 'claude', 'Claude', claudeSub, () => { setClaudeMode(undefined); setEdit(edit === 'claude' ? null : 'claude'); }, removeClaude,
            <ClaudeForm s={s} mode={claudeMode} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); toast(t('Gespeichert.')); test('claude'); onAdded?.('claude'); }} />)}
          {list.map((e) => row(e.id, e.preset, e.name, `${host(e.baseUrl)} · ${e.models.join(', ')}${p.endpointKeys?.[e.id] ? ` · ${t('Schlüssel')} ${p.endpointKeys[e.id]}` : ''}`,
            () => setEdit(edit === e.id ? null : e.id), () => removeEp(e),
            <EndpointForm s={s} preset={presetOf(e.preset)} ep={e} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); toast(t('Gespeichert.')); test(e.id); }} />))}
        </div>
      )}
      {adding === 'claude'
        ? <div className="pv-adding"><b className="pv-adding-t"><ProviderLogo id="claude" size={20} />{t('{name} hinzufügen', { name: 'Claude' })}</b>
            <ClaudeForm s={s} mode={claudeMode} onCancel={() => setAdding(null)} onDone={() => { setAdding(null); toast(t('{name} ist verbunden. Wähle das Modell beim Agenten.', { name: 'Claude' })); test('claude'); onAdded?.('claude'); }} /></div>
        : adding
        ? <div className="pv-adding"><b className="pv-adding-t"><ProviderLogo id={adding.id} size={20} />{t('{name} hinzufügen', { name: ownName(adding) ? t(adding.name) : adding.name })}</b>
            <EndpointForm s={s} preset={adding} onCancel={() => setAdding(null)} onDone={(e) => { setAdding(null); toast(t('{name} ist verbunden. Wähle das Modell beim Agenten.', { name: e.name })); test(e.id); onAdded?.(e); }} /></div>
        : <>
          {!any && <p className="mut small pv-eps-empty">{t('Claude, GPT, Gemini, DeepSeek, GLM, Kimi, lokale Modelle über Ollama und alles mit einer Claude-kompatiblen Schnittstelle. Deine Agenten behalten ihre Werkzeuge.')}</p>}
          <div className="pv-cat">
            {!claudeOn && (
              <button className="pv-cat-i" onClick={() => { setClaudeMode(undefined); setAdding('claude'); }}>
                <ProviderLogo id="claude" size={22} />
                <span className="pv-cat-t"><b>Claude</b><small>{p.apiKeyOnly ? t('API-Key') : t('Abo oder API-Key')}</small></span>
              </button>
            )}
            {presets.map((x) => (
              <button key={x.id} className="pv-cat-i" onClick={() => setAdding(x)}>
                <ProviderLogo id={x.id} size={22} />
                <span className="pv-cat-t"><b>{ownName(x) ? t(x.name) : x.name}</b><small>{t(x.tag)}</small></span>
              </button>
            ))}
          </div>
        </>}
    </section>
  );
}

export type ProviderStatusT = { ok: boolean; source: string; model: string; error: string; auth?: boolean; at?: number };
