import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { ago, call, type MemberT, type RoleT, type State } from './api';
import { Icon, Sheet } from './ui';
import { act, toast } from './bus';
import { usePrefs, setPrefs } from './prefs';
import { Select } from './select';
import './routines.css';
import './members.css';

/* Mitglieder: Menschen im Team. Aufgebaut wie Automationen: Überblick oben, eine Karte pro Person,
   Kachel zum Einladen am Ende. Der Zugang hängt an der E-Mail-Adresse: wer hier steht, sich registriert
   und die Adresse bestätigt, ist drin. */

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const ROLE: Record<RoleT, { label: string; icon: string; short: string; does: string }> = {
  admin: { label: 'Admin', icon: 'shield', short: 'Verwaltet dazu Team, Modelle und Schlüssel.', does: 'Darf alles, was Mitglieder dürfen, und dazu Leute einladen und entfernen, Modelle, Verbindungen, Tresor, Freiraum und Einstellungen ändern.' },
  member: { label: 'Mitglied', icon: 'user', short: 'Arbeitet mit den Agenten.', does: 'Gibt den Agenten Aufträge, entscheidet Freigaben und pflegt Wissen und Automationen. Schlüssel und Rechte bleiben tabu.' },
};
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** Absichtlich ohne E-Mail im Link: die würde sonst in Server- und Proxy-Logs landen. */
export const inviteLink = () => `${location.origin}/app?einladung=1`;
const copy = (text: string, ok: string, fail = text) => (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast(ok), () => toast(fail));
/** Darf die angemeldete Person Einstellungen, Freiraum, Tresor und Verbindungen ändern? Der Server prüft es ebenso. */
export const canAdmin = (s: State) => s.me.role === 'admin';
/** Hinweis für Mitglieder auf Seiten, die nur Admins ändern dürfen. */
export function AdminOnly({ s, what }: { s: State; what: string }) {
  if (canAdmin(s)) return null;
  return <div className="mem-off" role="note"><Icon n="lock" size={15} /><span><b>Nur Admins können {what} ändern.</b> Du siehst hier, was gerade gilt.</span></div>;
}
const day = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });

const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const colorOf = (m: Pick<MemberT, 'email'>) => COLORS[hash(m.email) % COLORS.length];
const initials = (name: string, email: string) => {
  const parts = (name || email).replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
};
/** Kachel mit Initialen, in den Farben der Agenten. */
export function Face({ m, size = 32 }: { m: Pick<MemberT, 'name' | 'email'> & { avatar?: string }; size?: number }) {
  if (m.avatar) return <img className="face pic" src={m.avatar} alt="" style={{ ['--s' as any]: size + 'px' }} aria-hidden="true" draggable={false} />;
  return <span className={`face c-${colorOf(m)}`} style={{ ['--s' as any]: size + 'px' }} aria-hidden="true">{initials(m.name, m.email)}</span>;
}

/** Wer du bist: mit Anmeldung aus der Mitgliederliste, sonst aus den persönlichen Einstellungen. */
export function useMe(s: State) {
  const p = usePrefs();
  const signed = !!s.me.id;
  return {
    name: (signed ? s.me.name : p.name) || 'Du', email: s.me.email || '', signed,
    avatar: signed ? s.me.avatar : p.avatar,
  };
}
/** Speichert Name und/oder Profilbild am richtigen Ort. avatar: '' entfernt das Bild. */
export async function saveMe(s: State, patch: { name?: string; avatar?: string }) {
  if (!s.me.id) { setPrefs({ ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.avatar !== undefined ? { avatar: patch.avatar || undefined } : {}) }); return true; }
  return !!(await act(call('PATCH', `/members/${s.me.id}`, patch)));
}
/** Verkleinert ein Bild auf ein Quadrat (Mitte) mit 160 px Kante, als JPEG. */
export function squareImage(file: File, edge = 160): Promise<string> {
  return new Promise((ok, fail) => {
    if (!/^image\//.test(file.type)) return fail(new Error('Bitte wähle ein Bild (PNG, JPEG, WebP).'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const cv = document.createElement('canvas');
      cv.width = cv.height = edge;
      const g = cv.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, edge, edge);
      URL.revokeObjectURL(url);
      ok(cv.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error('Das Bild ließ sich nicht öffnen.')); };
    img.src = url;
  });
}

type Form = { email: string; name: string; role: RoleT };

export function Members({ s }: { s: State }) {
  const admin = s.me.role === 'admin';
  const [f, setF] = useState<Form | null>(null);
  const fixed = new Set(s.fixedIds ?? []);
  const admins = s.members.filter((m) => m.role === 'admin').length;
  const pending = s.members.filter((m) => !m.joinedAt).length;
  const recent = s.members.filter((m) => m.joinedAt && m.lastSeenAt && Date.now() - m.lastSeenAt < 864e5).length;
  const list = [...s.members].sort((a, b) =>
    Number(b.id === s.me.id) - Number(a.id === s.me.id) || Number(!!b.joinedAt) - Number(!!a.joinedAt) || (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1) || a.name.localeCompare(b.name, 'de'));
  const invite = (role: RoleT = 'member') => setF({ email: '', name: '', role });
  return (
    <div className="page rt-page mem-page">
      <header className="title">
        <div className="grow"><h1>Mitglieder</h1><p>Menschen, die mit diesem Teamwerk arbeiten, und was sie dürfen.</p></div>
        {admin && list.length > 0 && <button className="btn shine" onClick={() => invite()}><Icon n="plus" size={15} />Jemanden einladen</button>}
      </header>

      {!s.authOn && (
        <div className="mem-off"><Icon n="lock" size={15} /><span><b>Die Anmeldung ist aus.</b> Teamwerk läuft nur auf diesem Rechner, ohne Login. Die Liste greift, sobald <code>SUPABASE_URL</code> gesetzt ist.</span></div>
      )}
      {!admin && <AdminOnly s={s} what="Einladungen und Rollen" />}

      {list.length > 0 && (
        <section className="card rt-day mem-day">
          <div className="rt-day-head">
            <h2>Im Team</h2>
            <div className="rt-stats">
              <span><b key={admins}>{admins}</b> {admins === 1 ? 'Admin' : 'Admins'}</span>
              <span><b key={s.members.length - admins}>{s.members.length - admins}</b> {s.members.length - admins === 1 ? 'Mitglied' : 'Mitglieder'}</span>
              {pending > 0 && <span><b key={pending}>{pending}</b> eingeladen</span>}
              <span><b key={recent}>{recent}</b> heute aktiv</span>
            </div>
          </div>
          <div className="mem-row">
            {list.map((m, k) => (
              <span key={m.id} className={'mem-dot' + (m.joinedAt ? '' : ' pending')} style={{ '--k': k } as CSSProperties} title={`${m.name} · ${ROLE[m.role].label}${m.joinedAt ? '' : ' · eingeladen'}`}>
                <Face m={m} size={30} /><em>{m.id === s.me.id ? 'Du' : m.name.split(' ')[0]}</em>
              </span>))}
          </div>
        </section>
      )}

      {list.length ? (
        <div className="rt-grid">
          {list.map((m, i) => <Card key={m.id} m={m} i={i} s={s} canEdit={admin} fixed={fixed.has(m.id)} lastAdmin={m.role === 'admin' && admins < 2} />)}
          {admin && <button className="rt-add" style={{ '--i': list.length } as CSSProperties} onClick={() => invite()}><span><Icon n="plus" size={18} /></span><b>Jemanden einladen</b><small>Per E-Mail, als Mitglied oder Admin</small></button>}
        </div>
      ) : (
        <div className="rt-empty">
          <span className="rt-clock mem-icon" aria-hidden="true"><Icon n="user" size={30} /></span>
          <b>Noch niemand im Team</b>
          <p>{s.authOn ? `Wer in TEAMWERK_ALLOWED_EMAILS steht, erscheint hier nach der ersten Anmeldung.${admin ? ' Lade weitere Leute ein.' : ''}` : 'Lade die Ersten ein. Sobald die Anmeldung an ist, kommen sie mit ihrer E-Mail-Adresse rein.'}</p>
          {admin && (
            <div className="rt-tpls mem-tpls">
              {(['member', 'admin'] as RoleT[]).map((r, i) => (
                <button key={r} className="rt-tpl" style={{ '--i': i } as CSSProperties} onClick={() => invite(r)}>
                  <small className="mono">{ROLE[r].label}</small>
                  <b>{r === 'member' ? 'Mitglied einladen' : 'Admin einladen'}</b>
                  <span>{ROLE[r].does}</span>
                  <em>Übernehmen <Icon n="arrow" size={13} /></em>
                </button>))}
            </div>
          )}
        </div>
      )}

      {f && <InviteSheet s={s} f={f} setF={setF} />}
    </div>
  );
}

function Card({ m, i, s, canEdit, fixed, lastAdmin }: { m: MemberT; i: number; s: State; canEdit: boolean; fixed: boolean; lastAdmin: boolean }) {
  const self = m.id === s.me.id;
  const [naming, setNaming] = useState(false);
  const [sure, setSure] = useState(false);
  // Die eigenen Admin-Rechte abgeben lässt sich selbst nicht rückgängig machen: zweiter Klick bestätigt.
  const [down, setDown] = useState(false);
  useEffect(() => { if (!sure && !down) return; const t = setTimeout(() => { setSure(false); setDown(false); }, 3500); return () => clearTimeout(t); }, [sure, down]);
  const rename = (v: string) => { setNaming(false); const n = v.trim(); if (n && n !== m.name) act(call('PATCH', `/members/${m.id}`, { name: n })).then((r) => r && toast('Name gespeichert.')); };
  const setRole = (role: RoleT) => {
    if (self && role === 'member' && !down) return setDown(true);
    setDown(false);
    act(call('PATCH', `/members/${m.id}`, { role })).then((r) => r && toast(self ? `Du bist jetzt ${ROLE[role].label}.` : `${m.name} ist jetzt ${ROLE[role].label}.`));
  };
  const drop = () => { if (!sure) return setSure(true); act(call('DELETE', `/members/${m.id}`)).then((r) => r && toast(`${m.name} hat keinen Zugang mehr.`)); };
  const joined = !!m.joinedAt;
  const active = joined && !!m.lastSeenAt && Date.now() - m.lastSeenAt < 15 * 60_000;
  const state = !joined ? 'eingeladen' : self ? 'das bist du' : active ? 'gerade aktiv' : 'dabei';
  const roleLocked = !canEdit || fixed || lastAdmin;
  const lockWhy = fixed ? 'Fest eingetragen, bleibt Admin' : lastAdmin ? 'Es muss mindestens eine Person mit Admin-Rechten geben' : undefined;
  return (
    <section className={`card rt mem c-${colorOf(m)}` + (joined ? '' : ' off')} style={{ '--i': i } as CSSProperties}>
      <header className="rt-head">
        <Face m={m} size={34} />
        <div className="rt-name">
          {naming
            ? <input autoFocus defaultValue={m.name} aria-label="Name" maxLength={40} onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { (e.target as HTMLInputElement).value = m.name; setNaming(false); } }} />
            : (self || canEdit)
              ? <button className="mem-name" onClick={() => setNaming(true)} title="Umbenennen"><b>{m.name}</b></button>
              : <b title={m.name}>{m.name}</b>}
          <small className="mem-mail" title={m.email}>{m.email}</small>
        </div>
        <span className={'mem-state' + (!joined ? ' wait' : active || self ? ' on' : '')}>{state}</span>
      </header>
      <div className="rt-when">
        <div className="rt-time">
          <b>{!joined ? 'offen' : self ? 'jetzt' : m.lastSeenAt ? ago(m.lastSeenAt).replace(/^vor /, '') : '–'}</b>
          <small>{!joined ? `Einladung seit ${ago(m.invitedAt).replace(/^vor /, '')}` : self ? 'angemeldet' : 'zuletzt aktiv'}</small>
        </div>
        {canEdit
          ? <div className="seg" role="radiogroup" aria-label={`Rolle von ${m.name}`} title={lockWhy}>
              {(['member', 'admin'] as RoleT[]).map((r) => (
                <button key={r} type="button" role="radio" aria-checked={m.role === r} className={m.role === r ? 'on' : ''} disabled={roleLocked} onClick={() => m.role !== r && setRole(r)} title={down && r === 'member' ? 'Danach kann dich nur ein anderer Admin zurückstufen' : undefined}><span>{down && r === 'member' ? 'Wirklich abgeben?' : ROLE[r].label}</span></button>))}
            </div>
          : <span className="mem-role"><Icon n={ROLE[m.role].icon} size={13} />{ROLE[m.role].label}</span>}
      </div>
      <blockquote className="rt-prompt">{ROLE[m.role].short}{fixed && <> Fest eingetragen in <code>TEAMWERK_ALLOWED_EMAILS</code>.</>}</blockquote>
      <footer className="rt-foot">
        {canEdit && !joined && <button className="btn small rt-run" onClick={() => copy(inviteLink(), `Link kopiert. Schick ihn an ${m.email}.`)}><Icon n="copy" size={12} />Link kopieren</button>}
        <span className="rt-last">{joined ? `dabei seit ${day(m.joinedAt!)}` : `eingeladen${m.invitedBy ? ` von ${m.invitedBy}` : ''} · ${day(m.invitedAt)}`}</span>
        {canEdit && !self && !fixed && (sure
          ? <button className="btn danger small" onClick={drop}>Entfernen?</button>
          : <button className="mini" title={lastAdmin ? 'Es muss mindestens eine Person mit Admin-Rechten geben' : 'Entfernen'} aria-label={`${m.name} entfernen`} disabled={lastAdmin} onClick={drop}><Icon n="trash" size={15} /></button>)}
      </footer>
    </section>
  );
}

function InviteSheet({ s, f, setF }: { s: State; f: Form; setF: (f: Form | null) => void }) {
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Form>) => setF({ ...f, ...p });
  const taken = s.members.some((m) => m.email === f.email.trim().toLowerCase());
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(f.email)) return toast('Bitte gib eine gültige E-Mail-Adresse ein.');
    if (taken) return toast('Diese Adresse ist schon im Team.');
    setBusy(true);
    const r = await act(call<MemberT>('POST', '/members', { email: f.email.trim(), name: f.name.trim(), role: f.role }));
    setBusy(false);
    if (!r) return;
    setF(null);
    // Nach dem Warten auf den Server darf der Browser die Zwischenablage oft nicht mehr beschreiben.
    copy(inviteLink(), `${r.name} ist eingeladen. Link kopiert, schick ihn an ${r.email}.`, `${r.name} ist eingeladen. Den Link kopierst du auf der Karte.`);
  };
  return (
    <Sheet title="Jemanden einladen" close={() => setF(null)}>
      <form className="form sheet-form" onSubmit={submit}>
        <label className="wide">E-Mail<input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder="name@firma.de" autoComplete="off" required aria-invalid={taken || undefined} /></label>
        <label>Name (optional)<input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Wie das Team die Person sieht" maxLength={40} /></label>
        <div className="field"><span>Rolle</span><Select label="Rolle" value={f.role} options={(['member', 'admin'] as RoleT[]).map((r) => ({ value: r, label: ROLE[r].label }))} onChange={(v) => set({ role: v as RoleT })} /></div>
        <p className="wide mut small">{taken ? 'Diese Adresse ist schon im Team.' : ROLE[f.role].does}</p>
        <p className="wide faint small">Teamwerk verschickt keine Mail. Nach dem Einladen liegt der Link in deiner Zwischenablage. Wer sich damit mit genau dieser Adresse registriert und sie bestätigt, ist drin.</p>
        <div className="wide actions"><button className="btn" disabled={busy || !emailOk(f.email) || taken}>Einladen</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Abbrechen</button></div>
      </form>
    </Sheet>
  );
}
