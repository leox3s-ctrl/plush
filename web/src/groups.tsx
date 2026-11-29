import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { call, clock, dur, ago, openAsks, type State, type AgentT, type GroupT, type MessageT, type Attachment } from './api';
import { Bot, BotLink, Icon, Md, Sheet, SecLabel } from './ui';
import { Select, type Opt } from './select';
import { ApprovalCard, FileCard, FilePreview, LiveBubble, useMsgWindow, Mentions, cleanLive, plus, splitReplies, systemEvent, useSuggest, type FileRef } from './chat';
import { go, act, toast, markSeen, useSeen } from './bus';

/** Im Gruppengespräch beendet ein Agent seinen Beitrag mit [[Fertig]]; das gehört nicht in die Blase. */
const cleanGroupLive = (t: string) => cleanLive(t).replace(/\[\[\s*Fertig\s*\]\]/gi, '');

/* Gruppenchat: the human and several agents in one conversation, each agent in a role for this group. */

export const MODERATION = 'Moderation';
/** Ready-made roles. The brief goes into the agent's system prompt for this group and can be edited. */
export const ROLES: { role: string; brief: string }[] = [
  { role: MODERATION, brief: 'Du leitest die Runde: Du eröffnest, hältst den Faden, holst stille Teilnehmer mit @Name dazu und fasst am Ende Ergebnis, offene Punkte und nächste Schritte zusammen.' },
  { role: 'Fachperspektive', brief: 'Du bringst die Sicht und das Wissen aus deinem eigenen Auftrag ein.' },
  { role: 'Ideen', brief: 'Du bringst neue, auch ungewöhnliche Vorschläge ein und baust auf den Ideen der anderen auf. Menge vor Perfektion, bewerten tun die anderen.' },
  { role: 'Kritik', brief: 'Du bist der Advocatus Diaboli: Du suchst Schwachstellen, Risiken und falsche Annahmen. Hart in der Sache, fair im Ton. Zu jeder Kritik sagst du, was dich überzeugen würde.' },
  { role: 'Umsetzung', brief: 'Du denkst an die Umsetzung: Aufwand, Reihenfolge, Zuständigkeiten, Kosten. Du machst aus Ideen konkrete nächste Schritte.' },
  { role: 'Faktencheck', brief: 'Du prüfst die Behauptungen der anderen, recherchierst bei Bedarf im Web und nennst Quellen. Du trennst Belegtes von Vermutungen.' },
  { role: 'Kundensicht', brief: 'Du sprichst aus Sicht der Zielgruppe aus dem Wissen: Was versteht sie, was überzeugt sie, was schreckt sie ab?' },
];
const CUSTOM = '\u0000eigene';
const ROUNDS: Opt[] = [
  { value: '1', label: 'Einmal reihum', hint: 'jeder sagt einmal etwas' },
  { value: '2', label: 'Zweimal reihum', hint: 'sie reagieren aufeinander' },
  { value: '3', label: 'Dreimal reihum', hint: 'echte Diskussion, kostet mehr' },
];

export const seenKey = (g: GroupT) => 'g:' + g.id;
const membersOf = (s: State, g: GroupT) => g.members.map((m) => ({ ...m, agent: s.agents.find((a) => a.id === m.agentId) })).filter((m): m is typeof m & { agent: AgentT } => !!m.agent);
export const groupUnread = (s: State, seen: Record<string, number>, g: GroupT) => {
  const since = seen[seenKey(g)];
  if (since === undefined) return 0;
  return s.messages.filter((m) => m.groupId === g.id && m.from === 'agent' && m.ts > since).length;
};
export const plain = (t: string) => splitReplies(t).text.replace(/[#*`>\n]+/g, ' ').trim();

/** Up to three overlapping avatars. */
export function Stack({ s, g, size = 22, speaker }: { s: State; g: GroupT; size?: number; speaker?: string }) {
  const ms = membersOf(s, g).slice(0, 3);
  return (
    <span className="g-stack" style={{ '--sz': size + 'px' } as React.CSSProperties}>
      {ms.map((m) => <span key={m.agentId}><Bot color={m.agent.color} seed={m.agent.id} size={size} status={speaker === m.agentId ? 'running' : 'idle'} /></span>)}
    </span>
  );
}

/* ---------------- sidebar ---------------- */
export function GroupNav({ s, route, arg }: { s: State; route: string; arg?: string }) {
  const seen = useSeen();
  useEffect(() => { for (const g of s.groups ?? []) if (seen[seenKey(g)] === undefined) markSeen(seenKey(g), Math.max(0, ...s.messages.filter((m) => m.groupId === g.id).map((m) => m.ts))); }, [s.groups?.length]);
  const groups = [...(s.groups ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <div className="team g-nav">
      {/* Ohne Gruppen kein eigener Abschnitt, nur eine leise Zeile. */}
      {groups.length > 0 && <SecLabel text="Gruppen" n={groups.length}><button className="mini" title="Gruppenchat starten" aria-label="Gruppenchat starten" onClick={() => go('g/new')}><Icon n="plus" size={15} /></button></SecLabel>}
      {!groups.length && <button className="side-add" onClick={() => go('g/new')}><Icon n="chat" size={14} /><span>Gruppenchat starten</span></button>}
      {groups.map((g) => {
        const here = route === 'g' && arg === g.id;
        const unread = here ? 0 : groupUnread(s, seen, g);
        const asks = openAsks(s).filter((x) => x.groupId === g.id).length;
        const sp = g.live?.speaker ? s.agents.find((a) => a.id === g.live!.speaker) : undefined;
        const last = [...s.messages].reverse().find((m) => m.groupId === g.id && (m.from === 'agent' || m.from === 'user'));
        const sub = sp ? `${sp.name} schreibt …` : last ? `${last.from === 'user' ? 'Du' : s.agents.find((a) => a.id === last.agentId)?.name ?? 'Agent'}: ${plain(last.text).slice(0, 70)}` : membersOf(s, g).map((m) => m.agent.name).join(', ');
        return (
          <div key={g.id} className="agent-row">
            <button className={'agent' + (here ? ' on' : '') + (unread || asks ? ' unread' : '')} aria-current={here ? 'page' : undefined} onClick={() => go('g/' + g.id)} aria-label={asks ? `${g.title}, ${asks} ${asks === 1 ? 'wartet' : 'warten'} auf dich` : unread ? `${g.title}, ${unread} neu` : undefined}>
              <span className="av-wrap"><Stack s={s} g={g} speaker={g.live?.speaker} />{asks ? <em key={'ask' + asks} className="av-badge ask" title="Braucht dein Ja oder eine Antwort">{asks}</em> : unread ? <em key={unread} className="av-badge">{unread}</em> : null}</span>
              <span className="agent-t"><b>{g.title}</b><small className={sp ? 'live' : ''}>{sub}</small></span>
              {last && !sp ? <time>{ago(last.ts).replace('vor ', '')}</time> : null}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- create / edit ---------------- */
type Pick = { on: boolean; role: string; brief: string; custom: boolean };
/** preset: neue Gruppe mit diesen Agenten und diesem Thema vorbelegen (z. B. mehrere @ im Eingabefeld der Startseite). */
export function GroupSheet({ s, g, close, preset }: { s: State; g?: GroupT; close: () => void; preset?: { agents: string[]; topic?: string } }) {
  const [title, setTitle] = useState(g?.title ?? '');
  const [topic, setTopic] = useState(g?.topic ?? preset?.topic ?? '');
  const [rounds, setRounds] = useState(String(g?.rounds ?? 1));
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [picks, setPicks] = useState<Record<string, Pick>>(() => g ? Object.fromEntries(g.members.map((m) => [m.agentId, { on: true, role: m.role, brief: m.brief, custom: !ROLES.some((r) => r.role === m.role) }]))
    : Object.fromEntries((preset?.agents ?? []).map((id, i) => { const r = i === 0 ? ROLES[0] : ROLES[1]; return [id, { on: true, role: r.role, brief: r.brief, custom: false }]; })));
  const agents = [...s.agents].sort((a, b) => Number(!!b.isChief) - Number(!!a.isChief));
  const chosen = agents.filter((a) => picks[a.id]?.on);
  const modBy = chosen.find((a) => picks[a.id].role === MODERATION);
  const toggle = (a: AgentT) => setPicks((p) => {
    if (p[a.id]) return { ...p, [a.id]: { ...p[a.id], on: !p[a.id].on } };
    const hasMod = Object.values(p).some((x) => x.on && x.role === MODERATION);
    const r = a.isChief && !hasMod ? ROLES[0] : ROLES[1];
    return { ...p, [a.id]: { on: true, role: r.role, brief: r.brief, custom: false } };
  });
  const setRole = (a: AgentT, v: string) => setPicks((p) => {
    if (v === CUSTOM) return { ...p, [a.id]: { ...p[a.id], custom: true, role: '', brief: '' } };
    const r = ROLES.find((x) => x.role === v)!;
    return { ...p, [a.id]: { ...p[a.id], custom: false, role: r.role, brief: r.brief } };
  });
  const patch = (a: AgentT, x: Partial<Pick>) => setPicks((p) => ({ ...p, [a.id]: { ...p[a.id], ...x } }));
  const roleOpts = (a: AgentT): Opt[] => [
    ...ROLES.map((r) => ({ value: r.role, label: r.role, hint: r.role === MODERATION && modBy && modBy.id !== a.id ? `schon ${modBy.name}` : undefined })),
    { value: CUSTOM, label: 'Eigene Rolle …' },
  ];
  const save = (e: FormEvent) => {
    e.preventDefault();
    // Enter im Namensfeld schickt das Formular ab; doppelt gedrückt darf das keine zweite Gruppe anlegen.
    if (busy) return;
    if (chosen.length < 2) return toast('Wähle mindestens zwei Agenten.');
    if (chosen.filter((a) => picks[a.id].role === MODERATION).length > 1) return toast('Nur ein Mitglied kann die Moderation haben.');
    const body = { title, topic, rounds: Number(rounds), members: chosen.map((a) => ({ agentId: a.id, role: picks[a.id].role.trim(), brief: picks[a.id].brief.trim() })) };
    setBusy(true);
    act(g ? call<GroupT>('PATCH', `/groups/${g.id}`, body) : call<GroupT>('POST', '/groups', body)).then((r) => {
      setBusy(false);
      if (!r) return;
      close();
      if (!g) setTimeout(() => go('g/' + r.id), 0);
    });
  };
  const del = () => {
    if (!g || busy) return;
    if (!sure) return setSure(true);
    setBusy(true);
    act(call('DELETE', `/groups/${g.id}`)).then((r) => {
      setBusy(false);
      if (!r) return;
      close();
      // Zurück zu den Chats: zur Koordination, wie beim Start ohne Adresse.
      const chief = s.agents.find((a) => a.isChief);
      go(chief ? 'a/' + chief.id : 'chats');
      toast(`„${g.title}“ gelöscht.`);
    });
  };
  return (
    <Sheet title={g ? 'Gruppe bearbeiten' : 'Gruppenchat starten'} close={close} wide>
      <form className="g-form" onSubmit={save}>
        <label className="lbl">Name<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Launch-Planung, Preisrunde, Strategie-Check" /></label>
        <label className="lbl">Worum geht es? <small className="faint">optional, alle lesen es vor jedem Beitrag</small>
          <textarea rows={2} value={topic} maxLength={2000} onChange={(e) => setTopic(e.target.value)} placeholder="z. B. Wir planen den Start des neuen Angebots im Januar und wollen einen belastbaren Plan." />
        </label>
        <div className="lbl">
          <span>Wer ist dabei, in welcher Rolle?</span>
          <div className="g-picks">
            {agents.map((a) => {
              const p = picks[a.id];
              return (
                <div key={a.id} className={'g-pick' + (p?.on ? ' on' : '')}>
                  <label className="g-pick-h">
                    <input type="checkbox" checked={!!p?.on} onChange={() => toggle(a)} />
                    <Bot color={a.color} seed={a.id} size={26} />
                    <span className="grow"><b>{a.name}</b><small>{a.role}</small></span>
                  </label>
                  {p?.on && (
                    <div className="g-pick-b">
                      <div className="g-role-row">
                        <Select label={`Rolle von ${a.name}`} value={p.custom ? CUSTOM : p.role} options={roleOpts(a)} onChange={(v) => setRole(a, v)} />
                        {p.custom && <input value={p.role} maxLength={40} onChange={(e) => patch(a, { role: e.target.value })} placeholder="Name der Rolle, z. B. Finanzen" aria-label={`Eigene Rolle von ${a.name}`} />}
                      </div>
                      <textarea rows={2} value={p.brief} maxLength={1200} onChange={(e) => patch(a, { brief: e.target.value })} placeholder="Was diese Rolle in der Runde tut, in Du-Form an den Agenten" aria-label={`Beschreibung der Rolle von ${a.name}`} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {agents.length < 2 && <p className="hint">Für einen Gruppenchat brauchst du mindestens zwei Agenten. <button type="button" className="linkish" onClick={() => { close(); go('hire'); }}>Agent einstellen</button></p>}
        </div>
        <label className="lbl">Wie lange reden sie, bevor du wieder dran bist?
          <Select label="Runden" value={rounds} options={ROUNDS} onChange={setRounds} />
        </label>
        <p className="g-note"><Icon n="spark" size={13} /><span>Jeder Beitrag ist ein eigener Lauf des Agenten. {chosen.length >= 2 ? `Bei ${chosen.length} Agenten und ${rounds === '1' ? 'einer Runde' : `${rounds} Runden`} sind das etwa ${chosen.length * Number(rounds) + (modBy ? 1 : 0)} Beiträge pro Nachricht von dir.` : ''} Mit @Name antworten nur die Genannten.</span></p>
        <div className="actions">
          <button className="btn shine" disabled={busy || chosen.length < 2}>{g ? 'Speichern' : 'Gruppe starten'}</button>
          <button type="button" className="btn ghost" onClick={close}>Abbrechen</button>
          <span className="grow" />
          {g && <button type="button" className={'btn ' + (sure ? 'danger' : 'ghost')} disabled={busy} onClick={del} onMouseLeave={() => setSure(false)}><Icon n="trash" size={14} />{sure ? 'Wirklich löschen?' : 'Löschen'}</button>}
        </div>
      </form>
    </Sheet>
  );
}

/* ---------------- the group conversation ---------------- */
export function GroupView({ s, g }: { s: State; g: GroupT }) {
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<FileRef | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const ta = useRef<HTMLTextAreaElement>(null);
  const members = membersOf(s, g);
  const msgs = s.messages.filter((m) => m.groupId === g.id);
  const win = useMsgWindow(msgs, box, g.id);
  const threads = new Set((s.threads ?? []).filter((t) => t.groupId === g.id).map((t) => t.id));
  const inGroup = (runId: string) => { const r = s.runs.find((x) => x.id === runId); return !!r?.threadId && threads.has(r.threadId); };
  const speaker = members.find((m) => m.agentId === g.live?.speaker);
  const cur = speaker ? [...s.runs].reverse().find((r) => r.agentId === speaker.agentId && !!r.threadId && threads.has(r.threadId) && (r.status === 'running' || r.status === 'waiting')) : undefined;
  const live = cur ? s.live[cur.agentId] : undefined;
  const openAp = s.approvals.filter((a) => a.status === 'open' && inGroup(a.runId));
  const running = !!g.live;
  const roleOf = (agentId: string) => g.members.find((m) => m.agentId === agentId)?.role;
  const stickEnd = () => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; };
  useLayoutEffect(stickEnd, [msgs.length, live, openAp.length, cur?.steps.length, speaker?.agentId]);
  useEffect(() => { if (document.visibilityState === 'visible') markSeen(seenKey(g), msgs.at(-1)?.ts ?? Date.now()); }, [g.id, msgs.length]);
  // Kam etwas, während der Tab im Hintergrund war: beim Zurückkommen gilt es als gelesen.
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible') markSeen(seenKey(g), Date.now()); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [g.id]);
  useLayoutEffect(() => { const e = ta.current; if (e) { e.style.height = 'auto'; e.style.height = Math.min(e.scrollHeight, 200) + 'px'; } }, [text]);
  const sg = useSuggest({ ...s, agents: members.map((m) => m.agent) }, ta, text, setText, {});
  /* Ein Klick, eine Nachricht: solange der Server noch antwortet, gehen Enter und Buttons nicht noch einmal raus. */
  const [sending, setSending] = useState(false);
  const send = () => {
    const t = text.trim();
    if (!t || sending) return;
    stick.current = true;
    setSending(true);
    act(call('POST', `/groups/${g.id}/message`, { text: t })).then((r) => { setSending(false); if (r) { setText(''); sg.close(); } });
  };
  const carry = () => {
    if (sending) return;
    stick.current = true;
    setSending(true);
    act(call('POST', `/groups/${g.id}/continue`)).then(() => setSending(false));
  };
  const fileRefs = (m: MessageT) => (m.attachments ?? []).filter((a): a is Extract<Attachment, { kind: 'file' }> => a.kind === 'file').map((a) => ({ agentId: m.agentId, path: a.path, name: a.name }));

  const bubble = (m: MessageT) => {
    if (m.from === 'system') return systemEvent(m);
    if (m.from === 'user') return <div key={m.id} className="msg me">{m.by && m.by !== 'Du' && m.by !== s.me?.name && <span className="who-line"><b>{m.by}</b><time>{clock(m.ts)}</time></span>}<div className="bub"><Mentions s={{ ...s, agents: members.map((x) => x.agent) }} text={m.text} /></div></div>;
    if (m.from !== 'agent') return null;
    const a = s.agents.find((x) => x.id === m.agentId);
    const r = s.runs.find((x) => x.id === m.runId);
    const role = roleOf(m.agentId);
    const fs = fileRefs(m);
    const body = splitReplies(m.text).text;
    return (
      <div key={m.id} className={'msg agent g-msg c-' + (a?.color ?? 'slate')}>
        <span className="who-line">{a ? <BotLink agent={a} size={18} /> : <Icon n="user" size={14} />}<b>{a?.name ?? 'Agent (entfernt)'}</b>{role && <span className="g-role">{role}</span>}<time>{clock(m.ts)}</time>
          {m.steps?.length ? <details className="steps"><summary><Icon n="chev" size={12} />{m.steps.length} {m.steps.length === 1 ? 'Schritt' : 'Schritte'}{r?.endedAt ? ` · ${dur(r.endedAt - r.startedAt)}` : ''}</summary><ol>{m.steps.map((x, i) => <li key={i}><time>{r ? plus(x.ts - r.startedAt) : ''}</time>{x.label}</li>)}</ol></details> : null}
        </span>
        {body && <div className="bub"><Md text={body} /></div>}
        {fs.length > 0 && <div className="files">{fs.map((f) => <FileCard key={f.path} f={f} open={setPreview} />)}</div>}
      </div>
    );
  };

  const steps = cur?.steps ?? [];
  const queue = (g.live?.queue ?? []).map((id) => members.find((m) => m.agentId === id)?.agent.name).filter(Boolean);
  return (
    <div className="agent-view group-view">
      <header className="agent-head">
        <Stack s={s} g={g} size={30} speaker={g.live?.speaker} />
        <div className="grow"><h1>{g.title}</h1><p title={g.topic || undefined}>{g.topic || members.map((m) => m.agent.name).join(', ')}</p></div>
        {running ? <span className="pill running" role="status">{speaker ? `${speaker.agent.name} schreibt` : 'Runde läuft'}</span> : <span className="pill idle" role="status">du bist dran</span>}
        <button className="btn ghost small" onClick={() => setEdit(true)}><Icon n="gear" size={14} />Bearbeiten</button>
      </header>
      <div className="g-cast" aria-label="Teilnehmer">
        {members.map((m) => {
          const pos = (g.live?.queue ?? []).indexOf(m.agentId);
          const talking = g.live?.speaker === m.agentId;
          return (
            <button key={m.agentId} className={'g-member' + (talking ? ' talking' : '')} onClick={() => go('a/' + m.agentId)} title={m.brief || m.role}>
              <Bot color={m.agent.color} seed={m.agent.id} size={22} status={talking ? 'running' : 'idle'} />
              <span><b>{m.agent.name}</b><small>{m.role || 'ohne Rolle'}</small></span>
              {pos >= 0 && <em className="g-pos" title="kommt gleich dran">{pos + 1}</em>}
            </button>
          );
        })}
        {members.length < 2 && <span className="hint">Die Gruppe braucht mindestens zwei Agenten. <button className="linkish" onClick={() => setEdit(true)}>Mitglieder wählen</button></span>}
      </div>
      <div className={'msgs' + (speaker ? ' c-' + speaker.agent.color : '')} data-state={openAp.length ? 'wait' : running ? 'work' : undefined} ref={box} onScroll={(e) => { const b = e.currentTarget; win.onScroll(b); stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
        <div className="msgs-in">
          {!msgs.length && !running && (
            <div className="empty">
              <Stack s={s} g={g} size={44} />
              <h2>{g.title}</h2>
              <p>{members.map((m) => `${m.agent.name}${m.role ? ` (${m.role})` : ''}`).join(' · ')}</p>
              <p className="mut">Schreib die erste Nachricht. Danach antworten die Agenten nacheinander in ihrer Rolle und gehen aufeinander ein. Mit @Name sprichst du einzelne direkt an.</p>
            </div>
          )}
          {win.hidden > 0 && <button className="msgs-more" onClick={win.more}>Ältere Nachrichten ({win.hidden})</button>}
          {win.shown.map(bubble)}
          {speaker && (
            <div className={'msg agent live g-msg c-' + speaker.agent.color}>
              <span className="who-line"><BotLink agent={speaker.agent} size={18} status={openAp.length ? 'waiting' : 'running'} /><b>{speaker.agent.name}</b>{speaker.role && <span className="g-role">{speaker.role}</span>}
                {openAp.length ? <span className="wait-t">wartet auf dich</span> : cur ? <span className="typing" aria-label="schreibt"><i /><i /><i /></span> : <span className="wait-t">ist noch mit etwas anderem beschäftigt, schreibt danach</span>}</span>
              {cur && steps.length > 0 && (
                <ol className="live-steps" aria-live="polite">
                  {steps.slice(-3).map((x, i, arr) => <li key={x.ts + x.label} className={i === arr.length - 1 ? 'cur' : ''}><time>{plus(x.ts - cur.startedAt)}</time><span>{x.label}</span></li>)}
                </ol>
              )}
              {cur && <LiveBubble agentId={cur.agentId} clean={cleanGroupLive} onGrow={stickEnd} />}
            </div>
          )}
          {openAp.map((a) => <ApprovalCard key={a.id} s={s} a={a} compact />)}
        </div>
      </div>
      <div className="composer">
        <div className="composer-in">
          {running && queue.length > 0 && <p className="g-next">Danach: {queue.join(', ')}</p>}
          <div className="input">
            {sg.menu}
            <textarea ref={ta} rows={1} value={text} placeholder={running ? 'Dazwischenrufen … die Nächsten lesen es mit' : 'Nachricht an die Gruppe · @Name für einzelne'} aria-label={`Nachricht an ${g.title}`}
              onChange={(e) => { setText(e.target.value); sg.scan(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
              onKeyDown={(e) => { if (sg.onKey(e)) return; if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              onBlur={() => setTimeout(sg.close, 120)} />
            <div className="input-row">
              {!running && msgs.some((m) => m.from === 'agent') && members.length >= 2 && (
                <button className="chip" title="Noch eine Runde, ohne dass du etwas schreibst" disabled={sending} onClick={carry}><Icon n="play" size={12} />Weiter diskutieren</button>
              )}
              <span className="grow" />
              {running && <button className="round stop" aria-label="Runde anhalten" title="Runde anhalten" onClick={() => act(call('POST', `/groups/${g.id}/stop`))}><Icon n="stop" size={16} /></button>}
              <button className="round relief" aria-label="Abschicken" title="Abschicken (Enter)" disabled={!text.trim() || members.length < 2 || sending} onClick={send}><Icon n="send" size={17} /></button>
            </div>
          </div>
        </div>
      </div>
      {edit && <GroupSheet s={s} g={g} close={() => setEdit(false)} />}
      {preview && <FilePreview f={preview} close={() => setPreview(null)} />}
    </div>
  );
}
