import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { ago, call, type MemberT, type RoleT, type State } from './api';
import { Icon, Sheet } from './ui';
import { act, toast } from './bus';
import { usePrefs, setPrefs } from './prefs';
import { Select } from './select';
import { t, locale } from './i18n';
import './routines.css';
import './members.css';

/* Mitglieder: Menschen im Team. Aufgebaut wie Automationen: Überblick oben, eine Karte pro Person,
   Kachel zum Einladen am Ende. Der Zugang hängt an der E-Mail-Adresse: wer hier steht, sich über den
   Einladungslink registriert (und auf dem gemeinsamen Server die Adresse bestätigt), ist drin. */

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const ROLE: Record<RoleT, { label: string; icon: string; short: string; does: string }> = {
  admin: { label: t('Admin'), icon: 'shield', short: t('Verwaltet dazu Team, Modelle und Schlüssel.'), does: t('Darf alles, was Mitglieder dürfen, und dazu Leute einladen und entfernen, Modelle, Verbindungen, Tresor, Freiraum und Einstellungen ändern.') },
  member: { label: t('Mitglied'), icon: 'user', short: t('Arbeitet mit den Agenten.'), does: t('Gibt den Agenten Aufträge, entscheidet Freigaben und pflegt Wissen und Automationen. Schlüssel und Rechte bleiben tabu.') },
};
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** Link mit einmaligem Code statt E-Mail (die würde sonst in Server- und Proxy-Logs landen). Er füllt die Registrierung aus. */
export const inviteLink = (code: string) => `${location.origin}/app?einladung=${encodeURIComponent(code)}`;
const copy = (text: string, ok: string, fail = text) => (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast(ok), () => toast(fail));

/** Code einer offenen Einladung, vorab geladen: Teilen-Menü und Zwischenablage brauchen den Klick, ohne Warten dazwischen. */
function useInviteCode(m: MemberT, on: boolean, given?: string) {
  const [code, setCode] = useState(given ?? '');
  useEffect(() => {
    if (!on || code) return;
    let live = true;
    call<{ code: string }>('GET', `/members/${m.id}/invite`).then((r) => { if (live && r?.code) setCode(r.code); }, () => {});
    return () => { live = false; };
  }, [m.id, on, code]);
  return code;
}

/**
 * Plush verschickt selbst keine Mail: Die Einladung geht aus dem Mailprogramm oder Messenger der einladenden Person.
 * Mit Teilen-Menü (iPhone, Safari, Chrome) frei wählbar, sonst als fertige Mail (mailto, öffnen Mac- und iPhone-App im Mailprogramm).
 */
function sendInvite(m: MemberT, by: string, code: string) {
  const url = inviteLink(code);
  const subject = by ? t('{name} lädt dich zu Plush ein', { name: by }) : t('Einladung zu Plush');
  const text = t('Hallo {name}, ich habe dich zu unserem Plush eingeladen. Über diesen Link legst du dein Konto an, mit der Adresse {email}:', { name: m.name, email: m.email });
  if (typeof navigator.share === 'function') {
    navigator.share({ title: subject, text, url }).catch((e: Error) => { if (e?.name !== 'AbortError') copy(url, t('Teilen ging nicht. Link kopiert, schick ihn an {email}.', { email: m.email })); });
    return;
  }
  location.href = `mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`;
}

/** Die beiden Wege, eine Einladung loszuschicken: Teilen/Mail und Link kopieren. */
function InviteActions({ m, by, code, small }: { m: MemberT; by: string; code: string; small?: boolean }) {
  const cls = small ? 'btn small' : 'btn';
  return (
    <>
      <button type="button" className={cls + ' rt-run'} disabled={!code} onClick={() => sendInvite(m, by, code)}><Icon n="send" size={small ? 12 : 14} />{t('Einladung senden')}</button>
      <button type="button" className={cls + ' ghost'} disabled={!code} onClick={() => copy(inviteLink(code), t('Link kopiert. Schick ihn an {email}.', { email: m.email }))}><Icon n="copy" size={small ? 12 : 14} />{t('Link kopieren')}</button>
    </>
  );
}
/** Darf die angemeldete Person Einstellungen, Freiraum, Tresor und Verbindungen ändern? Der Server prüft es ebenso. */
export const canAdmin = (s: State) => s.me.role === 'admin';
/** Hinweis für Mitglieder auf Seiten, die nur Admins ändern dürfen. what wird hier übersetzt (deutscher Text wie „den Tresor“). */
export function AdminOnly({ s, what }: { s: State; what: string }) {
  if (canAdmin(s)) return null;
  return <div className="mem-off" role="note"><Icon n="lock" size={15} /><span><b>{t('Nur Admins können {what} ändern.', { what: t(what) })}</b> {t('Du siehst hier, was gerade gilt.')}</span></div>;
}
const day = (ts: number) => new Date(ts).toLocaleDateString(locale, { day: 'numeric', month: 'short' });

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
    name: (signed ? s.me.name : p.name) || t('Du'), email: s.me.email || '', signed,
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
    if (!/^image\//.test(file.type)) return fail(new Error(t('Bitte wähle ein Bild (PNG, JPEG, WebP).')));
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
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error(t('Das Bild ließ sich nicht öffnen.'))); };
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
    Number(b.id === s.me.id) - Number(a.id === s.me.id) || Number(!!b.joinedAt) - Number(!!a.joinedAt) || (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1) || a.name.localeCompare(b.name, locale));
  const invite = (role: RoleT = 'member') => setF({ email: '', name: '', role });
  return (
    <div className="page rt-page mem-page">
      <header className="title">
        <div className="grow"><h1>{t('Mitglieder')}</h1><p>{t('Menschen, die mit diesem Plush arbeiten, und was sie dürfen.')}</p></div>
        {admin && list.length > 0 && <button className="btn shine" onClick={() => invite()}><Icon n="plus" size={15} />{t('Jemanden einladen')}</button>}
      </header>

      {!s.authOn && (
        <div className="mem-off"><Icon n="lock" size={15} /><span><b>{t('Die Anmeldung ist aus.')}</b> {t('Plush läuft nur auf diesem Rechner, ohne Login. Die Liste greift, sobald')} <code>SUPABASE_URL</code> {t('gesetzt ist.')}</span></div>
      )}
      {!admin && <AdminOnly s={s} what="Einladungen und Rollen" />}

      {list.length > 0 && (
        <section className="card rt-day mem-day">
          <div className="rt-day-head">
            <h2>{t('Im Team')}</h2>
            <div className="rt-stats">
              <span><b key={admins}>{admins}</b> {admins === 1 ? t('Admin') : t('Admins')}</span>
              <span><b key={s.members.length - admins}>{s.members.length - admins}</b> {s.members.length - admins === 1 ? t('Mitglied') : t('Mitglieder')}</span>
              {pending > 0 && <span><b key={pending}>{pending}</b> {t('eingeladen')}</span>}
              <span><b key={recent}>{recent}</b> {t('heute aktiv')}</span>
            </div>
          </div>
          <div className="mem-row">
            {list.map((m, k) => (
              <span key={m.id} className={'mem-dot' + (m.joinedAt ? '' : ' pending')} style={{ '--k': k } as CSSProperties} title={`${m.name} · ${ROLE[m.role].label}${m.joinedAt ? '' : ' · ' + t('eingeladen')}`}>
                <Face m={m} size={30} /><em>{m.id === s.me.id ? t('Du') : m.name.split(' ')[0]}</em>
              </span>))}
          </div>
        </section>
      )}

      {list.length ? (
        <div className="rt-grid">
          {list.map((m, i) => <Card key={m.id} m={m} i={i} s={s} canEdit={admin} fixed={fixed.has(m.id)} lastAdmin={m.role === 'admin' && admins < 2} />)}
          {admin && <button className="rt-add" style={{ '--i': list.length } as CSSProperties} onClick={() => invite()}><span><Icon n="plus" size={18} /></span><b>{t('Jemanden einladen')}</b><small>{t('Per E-Mail, als Mitglied oder Admin')}</small></button>}
        </div>
      ) : (
        <div className="rt-empty">
          <span className="rt-clock mem-icon" aria-hidden="true"><Icon n="user" size={30} /></span>
          <b>{t('Noch niemand im Team')}</b>
          <p>{s.authOn ? t('Wer in TEAMWERK_ALLOWED_EMAILS steht, erscheint hier nach der ersten Anmeldung.') + (admin ? ' ' + t('Lade weitere Leute ein.') : '') : t('Lade die Ersten ein. Sobald die Anmeldung an ist, kommen sie mit ihrer E-Mail-Adresse rein.')}</p>
          {admin && (
            <div className="rt-tpls mem-tpls">
              {(['member', 'admin'] as RoleT[]).map((r, i) => (
                <button key={r} className="rt-tpl" style={{ '--i': i } as CSSProperties} onClick={() => invite(r)}>
                  <small className="mono">{ROLE[r].label}</small>
                  <b>{r === 'member' ? t('Mitglied einladen') : t('Admin einladen')}</b>
                  <span>{ROLE[r].does}</span>
                  <em>{t('Übernehmen')} <Icon n="arrow" size={13} /></em>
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
  useEffect(() => { if (!sure && !down) return; const tm = setTimeout(() => { setSure(false); setDown(false); }, 3500); return () => clearTimeout(tm); }, [sure, down]);
  const rename = (v: string) => { setNaming(false); const n = v.trim(); if (n && n !== m.name) act(call('PATCH', `/members/${m.id}`, { name: n })).then((r) => r && toast(t('Name gespeichert.'))); };
  const setRole = (role: RoleT) => {
    if (self && role === 'member' && !down) return setDown(true);
    setDown(false);
    act(call('PATCH', `/members/${m.id}`, { role })).then((r) => r && toast(self ? t('Du bist jetzt {role}.', { role: ROLE[role].label }) : t('{name} ist jetzt {role}.', { name: m.name, role: ROLE[role].label })));
  };
  const drop = () => { if (!sure) return setSure(true); act(call('DELETE', `/members/${m.id}`)).then((r) => r && toast(t('{name} hat keinen Zugang mehr.', { name: m.name }))); };
  const joined = !!m.joinedAt;
  const active = joined && !!m.lastSeenAt && Date.now() - m.lastSeenAt < 15 * 60_000;
  const state = !joined ? t('eingeladen') : self ? t('das bist du') : active ? t('gerade aktiv') : t('dabei');
  const code = useInviteCode(m, canEdit && !joined);
  const roleLocked = !canEdit || fixed || lastAdmin;
  const lockWhy = fixed ? t('Fest eingetragen, bleibt Admin') : lastAdmin ? t('Es muss mindestens eine Person mit Admin-Rechten geben') : undefined;
  return (
    <section className={`card rt mem c-${colorOf(m)}` + (joined ? '' : ' off')} style={{ '--i': i } as CSSProperties}>
      <header className="rt-head">
        <Face m={m} size={34} />
        <div className="rt-name">
          {naming
            ? <input autoFocus defaultValue={m.name} aria-label={t('Name')} maxLength={40} onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { (e.target as HTMLInputElement).value = m.name; setNaming(false); } }} />
            : (self || canEdit)
              ? <button className="mem-name" onClick={() => setNaming(true)} title={t('Umbenennen')}><b>{m.name}</b></button>
              : <b title={m.name}>{m.name}</b>}
          <small className="mem-mail" title={m.email}>{m.email}</small>
        </div>
        <span className={'mem-state' + (!joined ? ' wait' : active || self ? ' on' : '')}>{state}</span>
      </header>
      <div className="rt-when">
        <div className="rt-time">
          <b>{!joined ? t('offen') : self ? t('jetzt') : m.lastSeenAt ? ago(m.lastSeenAt, true) : '–'}</b>
          <small>{!joined ? t('Einladung seit {when}', { when: ago(m.invitedAt, true) }) : self ? t('angemeldet') : t('zuletzt aktiv')}</small>
        </div>
        {canEdit
          ? <div className="seg" role="radiogroup" aria-label={t('Rolle von {name}', { name: m.name })} title={lockWhy}>
              {(['member', 'admin'] as RoleT[]).map((r) => (
                <button key={r} type="button" role="radio" aria-checked={m.role === r} className={m.role === r ? 'on' : ''} disabled={roleLocked} onClick={() => m.role !== r && setRole(r)} title={down && r === 'member' ? t('Danach kann dich nur ein anderer Admin zurückstufen') : undefined}><span>{down && r === 'member' ? t('Wirklich abgeben?') : ROLE[r].label}</span></button>))}
            </div>
          : <span className="mem-role"><Icon n={ROLE[m.role].icon} size={13} />{ROLE[m.role].label}</span>}
      </div>
      <blockquote className="rt-prompt">{ROLE[m.role].short}{fixed && <> {t('Fest eingetragen in')} <code>TEAMWERK_ALLOWED_EMAILS</code>.</>}</blockquote>
      <footer className="rt-foot">
        {canEdit && !joined && <InviteActions m={m} by={s.me.id ? s.me.name : ''} code={code} small />}
        {!(canEdit && !joined) && <span className="rt-last">{joined ? t('dabei seit {date}', { date: day(m.joinedAt!) }) : `${m.invitedBy ? t('eingeladen von {name}', { name: m.invitedBy }) : t('eingeladen')} · ${day(m.invitedAt)}`}</span>}
        {canEdit && !self && !fixed && (sure
          ? <button className="btn danger small" onClick={drop}>{t('Entfernen?')}</button>
          : <button className="mini" title={lastAdmin ? t('Es muss mindestens eine Person mit Admin-Rechten geben') : t('Entfernen')} aria-label={t('{name} entfernen', { name: m.name })} disabled={lastAdmin} onClick={drop}><Icon n="trash" size={15} /></button>)}
      </footer>
    </section>
  );
}

function InviteSheet({ s, f, setF }: { s: State; f: Form; setF: (f: Form | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<MemberT & { invite?: string } | null>(null);
  const set = (p: Partial<Form>) => setF({ ...f, ...p });
  const taken = s.members.some((m) => m.email === f.email.trim().toLowerCase());
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(f.email)) return toast(t('Bitte gib eine gültige E-Mail-Adresse ein.'));
    if (taken) return toast(t('Diese Adresse ist schon im Team.'));
    setBusy(true);
    const r = await act(call<MemberT & { invite?: string }>('POST', '/members', { email: f.email.trim(), name: f.name.trim(), role: f.role }));
    setBusy(false);
    if (r) setDone(r);
  };
  // Zweiter Schritt: Nach dem Warten auf den Server dürfen Teilen-Menü und Zwischenablage oft nicht mehr, deshalb ein eigener Klick.
  if (done) return (
    <Sheet title={t('{name} ist eingeladen', { name: done.name })} close={() => setF(null)}>
      <div className="form sheet-form">
        <p className="wide mut small">{t('Jetzt nur noch den Link schicken, per Mail, Chat oder Messenger. Wer ihn öffnet, landet direkt bei der Registrierung, die Adresse {email} ist schon ausgefüllt.', { email: done.email })}</p>
        <div className="wide actions"><InviteActions m={done} by={s.me.id ? s.me.name : ''} code={done.invite ?? ''} /><button type="button" className="btn ghost" onClick={() => setF(null)}>{t('Fertig')}</button></div>
        <p className="wide faint small">{t('Später findest du beides auch auf der Karte der Person.')}</p>
      </div>
    </Sheet>
  );
  return (
    <Sheet title={t('Jemanden einladen')} close={() => setF(null)}>
      <form className="form sheet-form" onSubmit={submit}>
        <label className="wide">{t('E-Mail')}<input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder={t('name@firma.de')} autoComplete="off" required aria-invalid={taken || undefined} /></label>
        <label>{t('Name (optional)')}<input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={t('Wie das Team die Person sieht')} maxLength={40} /></label>
        <div className="field"><span>{t('Rolle')}</span><Select label={t('Rolle')} value={f.role} options={(['member', 'admin'] as RoleT[]).map((r) => ({ value: r, label: ROLE[r].label }))} onChange={(v) => set({ role: v as RoleT })} /></div>
        <p className="wide mut small">{taken ? t('Diese Adresse ist schon im Team.') : ROLE[f.role].does}</p>
        <p className="wide faint small">{t('Danach schickst du der Person einen Link, aus deinem Mailprogramm oder Messenger. Plush selbst verschickt keine Mail.')}</p>
        <div className="wide actions"><button className="btn" disabled={busy || !emailOk(f.email) || taken}>{t('Einladen')}</button><button type="button" className="btn ghost" onClick={() => setF(null)}>{t('Abbrechen')}</button></div>
      </form>
    </Sheet>
  );
}
