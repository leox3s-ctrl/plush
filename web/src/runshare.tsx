import { useState, type FormEvent } from 'react';
import { call, type State, type RunT } from './api';
import { Bot, Icon, Sheet } from './ui';
import { go, act, toast } from './bus';
import './runshare.css';
import { t } from './i18n';

/** Einen gespeicherten Lauf an einen Agenten geben: er bekommt Auftrag, Schritte und Ergebnis als Kontext in sein Hauptgespräch. */
export function ShareRun({ s, r, close }: { s: State; r: RunT; close: () => void }) {
  const agents = s.agents;
  const chief = agents.find((a) => a.isChief);
  // Vorauswahl: die Koordination, sonst der erste, der den Lauf nicht selbst gemacht hat.
  const [to, setTo] = useState(chief && chief.id !== r.agentId ? chief.id : (agents.find((a) => a.id !== r.agentId) ?? agents[0])?.id);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const target = agents.find((a) => a.id === to);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!target || busy) return;
    setBusy(true);
    act(call<{ ok: boolean; how: 'started' | 'queued' }>('POST', `/runs/${r.id}/share`, { agentId: target.id, note: note.trim() || undefined })).then((res) => {
      setBusy(false);
      if (!res) return;
      toast(res.how === 'queued' ? t('{name} arbeitet gerade und schaut sich den Lauf danach an.', { name: target.name }) : t('An {name} gegeben.', { name: target.name }));
      close();
      go('a/' + target.id);
    });
  };
  return (
    <Sheet title={t('Lauf an Agent geben')} close={close}>
      <form className="rs" onSubmit={submit}>
        <p className="mut small">{t('„{title}“ geht mit Auftrag, Schritten und Ergebnis als Kontext ins Hauptgespräch.', { title: r.title })}</p>
        <div className="rs-who" role="radiogroup" aria-label={t('An wen')}>
          {agents.map((a) => (
            <button type="button" key={a.id} role="radio" aria-checked={a.id === to} className={'rs-opt' + (a.id === to ? ' on' : '')} onClick={() => setTo(a.id)}>
              <Bot color={a.color} seed={a.id} size={22} /><span className="rs-name"><b>{a.name}</b>{a.id === r.agentId ? <small>{t('hat ihn gemacht')}</small> : null}</span>
              {a.id === to ? <Icon n="check" size={14} /> : null}
            </button>
          ))}
        </div>
        <label className="rs-note"><span>{target ? t('Was soll {name} damit tun?', { name: target.name }) : t('Was soll der Agent damit tun?')} <small>{t('optional')}</small></span>
          <textarea rows={3} value={note} maxLength={2000} placeholder={t('z. B. Merk dir die Quellen für die nächste Recherche.')}
            onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e); }} />
        </label>
        <div className="actions"><button className="btn" disabled={!target || busy}>{busy ? <i className="spin" /> : <Icon n="send" size={14} />}{t('An {name} geben', { name: target?.name ?? t('Agent') })}</button><button type="button" className="btn ghost" onClick={close}>{t('Abbrechen')}</button></div>
      </form>
    </Sheet>
  );
}

/** Die Karte zum geteilten Lauf unter deiner Nachricht im Chat. */
export function SharedRunCard({ s, runId, title, agentId }: { s: State; runId: string; title: string; agentId: string }) {
  const by = s.agents.find((a) => a.id === agentId);
  const gone = !s.runs.some((x) => x.id === runId);
  const body = <>{by ? <Bot color={by.color} seed={by.id} size={20} /> : <span className="rs-ic"><Icon n="runs" size={13} /></span>}<span className="rs-t"><small>{by ? t('Lauf von {name}', { name: by.name }) : t('Lauf')}</small><b>{title}</b></span>{gone ? null : <Icon n="chev" size={13} />}</>;
  return gone ? <div className="rs-card gone" title={t('Dieser Lauf ist nicht mehr gespeichert.')}>{body}</div> : <a className="rs-card" href={'#/runs/' + runId}>{body}</a>;
}
