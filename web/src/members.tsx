import { useEffect, useState, type FormEvent } from 'react';
import { ago, call, type MemberT, type RoleT, type State } from './api';
import { Icon } from './ui';
import { act, toast } from './bus';
import './members.css';

/* Menschen im Team: einladen, Rollen vergeben, entfernen. Der Zugang hängt an der E-Mail-Adresse:
   wer hier steht, sich registriert und die Adresse bestätigt, ist drin. */

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const ROLE: Record<RoleT, { label: string; icon: string; does: string }> = {
  admin: { label: 'Admin', icon: 'shield', does: 'Alles, was Mitglieder dürfen, und dazu Mitglieder einladen und entfernen, Modelle, Verbindungen, Tresor, Freiraum und Einstellungen ändern.' },
  member: { label: 'Mitglied', icon: 'user', does: 'Gibt den Agenten Aufträge, entscheidet Freigaben und pflegt Wissen und Automationen. Sieht alles, ändert aber keine Schlüssel oder Rechte.' },
};
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** Absichtlich ohne E-Mail im Link: die würde sonst in Server- und Proxy-Logs landen. */
export const inviteLink = () => `${location.origin}/?einladung=1`;

const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const initials = (name: string, email: string) => {
  const parts = (name || email).replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
};
/** Kleines Kachel-Avatar für Menschen, in den Farben der Agenten, aber eckig-rund statt Werkstück. */
export function Face({ m, size = 32 }: { m: Pick<MemberT, 'name' | 'email'>; size?: number }) {
  return <span className={`face c-${COLORS[hash(m.email) % COLORS.length]}`} style={{ ['--s' as any]: size + 'px' }} aria-hidden="true">{initials(m.name, m.email)}</span>;
}

function RoleSeg({ value, onChange, disabled, label }: { value: RoleT; onChange: (r: RoleT) => void; disabled?: boolean; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {(['member', 'admin'] as RoleT[]).map((r) => (
        <button key={r} type="button" role="radio" aria-checked={value === r} className={value === r ? 'on' : ''} disabled={disabled} onClick={() => value !== r && onChange(r)}>
          <span>{ROLE[r].label}</span>
        </button>))}
    </div>
  );
}

const copy = (text: string, ok: string) => navigator.clipboard.writeText(text).then(() => toast(ok), () => toast(text));

export function MembersSection({ s }: { s: State }) {
  const admin = s.me.role === 'admin';
  const fixed = new Set(s.fixedIds ?? []);
  const admins = s.members.filter((m) => m.role === 'admin').length;
  const list = [...s.members].sort((a, b) =>
    Number(b.id === s.me.id) - Number(a.id === s.me.id) || Number(!!b.joinedAt) - Number(!!a.joinedAt) || (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1) || a.name.localeCompare(b.name, 'de'));
  const open = s.members.filter((m) => !m.joinedAt).length;
  return (
    <>
      {!s.authOn && (
        <section className="card mem-note">
          <span className="prow-ic"><Icon n="lock" size={16} /></span>
          <div className="grow"><b>Die Anmeldung ist aus.</b><p className="mut">Teamwerk läuft gerade nur auf diesem Rechner, ohne Login. Die Liste kannst du schon pflegen; sie greift, sobald <code>SUPABASE_URL</code> gesetzt ist (siehe <code>.env.example</code>).</p></div>
        </section>
      )}
      <section className="card">
        <h3>Mitglieder <small className="faint">{s.members.length}{open ? ` · ${open} eingeladen` : ''}</small></h3>
        {list.length === 0
          ? <p className="mut mem-empty">Noch niemand. {s.authOn ? 'Wer in TEAMWERK_ALLOWED_EMAILS steht, erscheint hier nach der ersten Anmeldung.' : 'Lade unten die Ersten ein.'}</p>
          : <ul className="mem-list">{list.map((m) => <Row key={m.id} m={m} s={s} canEdit={admin} fixed={fixed.has(m.id)} lastAdmin={m.role === 'admin' && admins < 2} />)}</ul>}
      </section>
      {admin ? <Invite s={s} /> : (
        <section className="card mem-note">
          <span className="prow-ic"><Icon n="user" size={16} /></span>
          <div className="grow"><b>Du bist Mitglied.</b><p className="mut">Einladen und Rollen vergeben können nur Admins. Deinen eigenen Namen kannst du oben ändern.</p></div>
        </section>
      )}
      <section className="card">
        <h3>Rollen</h3>
        {(['admin', 'member'] as RoleT[]).map((r) => (
          <div className="prow" key={r}><div className="prow-main static">
            <span className="prow-ic on"><Icon n={ROLE[r].icon} size={16} /></span>
            <span className="grow"><b>{ROLE[r].label}</b><small>{ROLE[r].does}</small></span>
            <small className="faint mono">{s.members.filter((m) => m.role === r).length}</small>
          </div></div>))}
        <p className="faint small">Wer in <code>TEAMWERK_ALLOWED_EMAILS</code> steht, ist immer Admin und lässt sich nur dort entfernen. So sperrt sich niemand aus.</p>
      </section>
    </>
  );
}

function Row({ m, s, canEdit, fixed, lastAdmin }: { m: MemberT; s: State; canEdit: boolean; fixed: boolean; lastAdmin: boolean }) {
  const self = m.id === s.me.id;
  const [naming, setNaming] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3500); return () => clearTimeout(t); }, [sure]);
  const rename = (v: string) => { setNaming(false); const n = v.trim(); if (n && n !== m.name) act(call('PATCH', `/members/${m.id}`, { name: n })).then((r) => r && toast('Name gespeichert.')); };
  const setRole = (role: RoleT) => act(call('PATCH', `/members/${m.id}`, { role })).then((r) => r && toast(`${m.name} ist jetzt ${ROLE[role].label}.`));
  const drop = () => { if (!sure) return setSure(true); act(call('DELETE', `/members/${m.id}`)).then((r) => r && toast(`${m.name} hat keinen Zugang mehr.`)); };
  const status = !m.joinedAt
    ? <span className="pill waiting">eingeladen {ago(m.invitedAt).replace('gerade eben', 'eben')}</span>
    : self ? <span className="pill idle">das bist du</span>
    : <small className="faint" title={m.lastSeenAt ? new Date(m.lastSeenAt).toLocaleString('de-DE') : undefined}>{m.lastSeenAt ? `aktiv ${ago(m.lastSeenAt)}` : 'beigetreten'}</small>;
  const roleLocked = !canEdit || fixed || (lastAdmin && m.role === 'admin');
  return (
    <li className={'mem' + (self ? ' self' : '') + (!m.joinedAt ? ' pending' : '')}>
      <Face m={m} size={34} />
      <div className="mem-who grow">
        {naming
          ? <input autoFocus defaultValue={m.name} aria-label="Name" maxLength={40} onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setNaming(false); }} />
          : (self || canEdit)
            ? <button className="boxname" onClick={() => setNaming(true)} title="Umbenennen">{m.name}</button>
            : <b>{m.name}</b>}
        <small>{m.email}{fixed && <span className="mem-fixed" title="Steht in TEAMWERK_ALLOWED_EMAILS"><Icon n="lock" size={11} />fest</span>}</small>
      </div>
      <div className="mem-status">{status}</div>
      {canEdit
        ? <span title={fixed ? 'Fest eingetragen, bleibt Admin' : lastAdmin && m.role === 'admin' ? 'Es muss mindestens eine Person mit Admin-Rechten geben' : undefined}><RoleSeg value={m.role} onChange={setRole} disabled={roleLocked} label={`Rolle von ${m.name}`} /></span>
        : <span className="pill">{ROLE[m.role].label}</span>}
      <span className="mem-acts">
        {canEdit && !m.joinedAt && <button className="mini" title="Einladungslink kopieren" aria-label={`Einladungslink für ${m.name} kopieren`} onClick={() => copy(inviteLink(), `Link kopiert. Schick ihn an ${m.email}.`)}><Icon n="copy" size={14} /></button>}
        {canEdit && !self && !fixed && (sure
          ? <button className="btn danger small" onClick={drop}>Entfernen?</button>
          : <button className="mini danger" title="Entfernen" aria-label={`${m.name} entfernen`} disabled={lastAdmin} onClick={drop}><Icon n="trash" size={14} /></button>)}
      </span>
    </li>
  );
}

function Invite({ s }: { s: State }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<RoleT>('member');
  const [busy, setBusy] = useState(false);
  const taken = s.members.some((m) => m.email === email.trim().toLowerCase());
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(email) || taken) return;
    setBusy(true);
    const r = await act(call<MemberT>('POST', '/members', { email: email.trim(), name: name.trim(), role }));
    setBusy(false);
    if (!r) return;
    setEmail(''); setName(''); setRole('member');
    copy(inviteLink(), `${r.name} ist eingeladen. Link kopiert, schick ihn an ${r.email}.`);
  };
  return (
    <section className="card">
      <h3>Jemanden einladen</h3>
      <form className="mem-invite" onSubmit={submit}>
        <div className="form flat">
          <label>E-Mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@firma.de" autoComplete="off" required aria-invalid={taken || undefined} /></label>
          <label>Name <span className="faint">optional</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Wie das Team sie oder ihn sieht" maxLength={40} /></label>
        </div>
        <div className="row mem-invite-foot">
          <RoleSeg value={role} onChange={setRole} label="Rolle" />
          <small className="grow mut">{taken ? 'Diese Adresse ist schon im Team.' : ROLE[role].does.split('. ')[0] + '.'}</small>
          <button className="btn small" disabled={busy || !emailOk(email) || taken}><Icon n="plus" size={14} />Einladen</button>
        </div>
      </form>
      <p className="faint small">Teamwerk verschickt keine Mail. Nach dem Einladen liegt der Link in deiner Zwischenablage; wer sich damit mit genau dieser Adresse registriert und sie bestätigt, ist drin.</p>
    </section>
  );
}
