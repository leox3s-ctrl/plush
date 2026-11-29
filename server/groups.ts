import { db, upsert, remove, uid, log, save, emit, me, type Group, type GroupMember, type Thread, type Message } from './store.ts';
import { startRun, stopRun, groupHooks } from './runtime.ts';
import { t as tr } from './i18n/index.ts';

/**
 * Gruppenchat: the human writes, then the members answer one after another in their role.
 * Each member has a hidden thread per group (own model session), so it remembers what it said there;
 * every turn hands it only what the others wrote since its last post.
 *
 * Order of a round: Moderation first, then the others as listed. An agent can call someone with @Name
 * (that one speaks next), and end its part with [[Fertig]]. After the last round the Moderation, if
 * there is one, sums up for the human. A @Name in the human's message lets only those members answer.
 */

/** Role label that leads the round and sums it up. */
export const MODERATION = 'Moderation';
const MAX_MEMBERS = 8;
const MAX_TURNS = 16;

type Cycle = {
  /** agentIds still to speak in this round; closing: the Moderation's summary at the end. */
  queue: { agentId: string; closing?: boolean }[];
  roundsLeft: number; turns: number; budget: number;
  /** Members who said [[Fertig]]; they sit out the remaining rounds. */
  done: Set<string>;
  speaker?: string;
  closed: boolean;
};
const cycles = new Map<string, Cycle>();

const short = (s: string, n = 60) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
const nameOf = (id: string) => db.agents.find((a) => a.id === id)?.name ?? 'Agent';
const memberOf = (g: Group, agentId: string) => g.members.find((m) => m.agentId === agentId);
const isMod = (m?: GroupMember) => !!m && m.role.trim().toLowerCase() === MODERATION.toLowerCase();
const present = (g: Group) => g.members.filter((m) => db.agents.some((a) => a.id === m.agentId));

/** Members in speaking order: Moderation first. */
function order(g: Group): string[] {
  const ms = present(g);
  return [...ms.filter(isMod), ...ms.filter((m) => !isMod(m))].map((m) => m.agentId);
}

/** Members named with @Name in a text, in the order they appear. Longest names first, so "@Content Team" beats "@Content". */
function mentioned(g: Group, text: string, except?: string): string[] {
  const hits: { id: string; at: number }[] = [];
  const ms = present(g).filter((m) => m.agentId !== except).map((m) => ({ id: m.agentId, name: nameOf(m.agentId) })).sort((a, b) => b.name.length - a.name.length);
  const lower = text.toLowerCase();
  for (const m of ms) {
    const at = lower.indexOf('@' + m.name.toLowerCase());
    if (at >= 0 && !hits.some((h) => at >= h.at && at < h.at + 30)) hits.push({ id: m.id, at });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.id);
}

/** The hidden conversation of one member in this group, created on first use. */
export function memberThread(g: Group, agentId: string): Thread {
  let t = db.threads.find((x) => x.groupId === g.id && x.agentId === agentId);
  if (!t) {
    const now = Date.now();
    t = { id: uid('t_'), agentId, title: tr('Gruppe: {title}', { title: g.title }), groupId: g.id, createdAt: now, updatedAt: now };
    upsert('threads', t);
  }
  return t;
}

function publish(g: Group) {
  const c = cycles.get(g.id);
  if (c && !c.closed) g.live = { speaker: c.speaker, queue: c.queue.map((q) => q.agentId) };
  else delete g.live;
  upsert('groups', g);
}

function postGroup(g: Group, m: Partial<Message> & { from: Message['from']; text: string }) {
  const msg: Message = { id: uid('m_'), agentId: '', ts: Date.now(), groupId: g.id, ...m };
  upsert('messages', msg);
  g.updatedAt = msg.ts;
  return msg;
}

const groupMsgs = (g: Group) => db.messages.filter((m) => m.groupId === g.id);

/** What the member hasn't seen yet: everything after its own last post (all of it, if its session is gone). */
function news(g: Group, agentId: string, t: Thread): string {
  const all = groupMsgs(g).filter((m) => (m.from === 'user' || m.from === 'agent') && m.text.trim());
  let from = 0;
  if (t.sessionId) for (let i = all.length - 1; i >= 0; i--) if (all[i].from === 'agent' && all[i].agentId === agentId) { from = i + 1; break; }
  const fresh = all.slice(from).slice(-40);
  return fresh.map((m) => {
    if (m.from === 'user') return `— ${m.by && m.by !== 'Du' ? `${m.by} (Mensch)` : 'Mensch'}:\n${m.text.trim()}`;
    const role = memberOf(g, m.agentId)?.role;
    return `— ${nameOf(m.agentId)}${role ? ` (${role})` : ''}:\n${m.text.trim().slice(0, 6000)}`;
  }).join('\n\n');
}

function turnPrompt(g: Group, agentId: string, closing: boolean): string {
  const t = memberThread(g, agentId);
  const n = news(g, agentId, t);
  const head = n ? `Neu im Gruppenchat „${g.title}“ seit deinem letzten Beitrag:\n\n${n}\n\n` : `Im Gruppenchat „${g.title}“ ist seit deinem letzten Beitrag nichts Neues dazugekommen.\n\n`;
  if (closing) return head + 'Die Runde ist durch. Fasse als Moderation für den Menschen zusammen: worin ihr euch einig seid, was offen ist und was ihr konkret vorschlagt. Kurz, als Liste wo es passt.';
  return head + (n ? 'Du bist dran.' : 'Du bist dran. Bring die Diskussion in deiner Rolle einen Schritt weiter.');
}

/** Starts the next turn, or ends the cycle when nobody is left. */
function advance(g: Group) {
  const c = cycles.get(g.id);
  if (!c || c.closed) return;
  for (;;) {
    let turn = c.queue.shift();
    if (!turn && c.roundsLeft > 0) {
      c.roundsLeft--;
      c.queue = order(g).filter((id) => !c.done.has(id)).map((agentId) => ({ agentId }));
      turn = c.queue.shift();
    }
    if (!turn) {
      // Closing summary by the Moderation, once, if anyone else spoke in this cycle.
      const mod = order(g).find((id) => isMod(memberOf(g, id)));
      if (mod && !c.done.has('#closing') && c.turns > 1 && c.budget > c.turns) { c.done.add('#closing'); turn = { agentId: mod, closing: true }; }
    }
    if (!turn) return finish(g);
    if (c.turns >= c.budget) return finish(g, tr('Die Runde ist an ihrer Länge angekommen. Du bist dran.'));
    if (!db.agents.some((a) => a.id === turn.agentId) || !memberOf(g, turn.agentId)) continue;
    if (c.done.has(turn.agentId) && !turn.closing) continue;
    c.turns++;
    c.speaker = turn.agentId;
    publish(g);
    const t = memberThread(g, turn.agentId);
    const run = startRun(turn.agentId, turnPrompt(g, turn.agentId, !!turn.closing), {
      trigger: 'group', by: `Gruppe „${g.title}“`, // m.by bleibt deutsch (wird in der Oberfläche ausgewertet) threadId: t.id, queue: true,
      skipIf: () => cycles.get(g.id) !== c || c.closed || c.speaker !== turn.agentId,
    });
    // Busy elsewhere: the turn waits in the agent's queue and starts when that work is done.
    if (!run && !db.runs.some((r) => r.agentId === turn.agentId && (r.status === 'running' || r.status === 'waiting'))) continue;
    return;
  }
}

function finish(g: Group, note?: string) {
  const c = cycles.get(g.id);
  if (c) c.closed = true;
  cycles.delete(g.id);
  if (note) postGroup(g, { from: 'system', text: note });
  publish(g);
}

groupHooks.ended = ({ thread, run, text, done }) => {
  const g = db.groups.find((x) => x.id === thread.groupId);
  const c = g && cycles.get(g.id);
  if (!g || !c || c.closed || c.speaker !== thread.agentId) return;
  c.speaker = undefined;
  if (run.status === 'stopped') return finish(g, tr('Runde angehalten.'));
  if (run.status === 'error') return finish(g, tr('{name} ist ausgefallen, die Runde ist beendet.', { name: nameOf(thread.agentId) }));
  const ends = done && isMod(memberOf(g, thread.agentId));
  if (done) {
    c.done.add(thread.agentId);
    // The Moderation ends the round, there is nothing left to sum up.
    if (ends) { c.queue = []; c.roundsLeft = 0; c.done.add('#closing'); }
  }
  // @Name: that member answers next, ahead of the round. Not after the Moderation has ended the round.
  if (!ends) for (const id of mentioned(g, text, thread.agentId).reverse()) {
    if (c.done.has(id)) continue;
    c.queue = c.queue.filter((q) => q.agentId !== id || q.closing);
    c.queue.unshift({ agentId: id });
  }
  advance(g);
};

groupHooks.system = (agent, thread) => {
  const g = db.groups.find((x) => x.id === thread.groupId);
  const me = g && memberOf(g, agent.id);
  if (!g || !me) return '';
  const cast = present(g).map((m) => `- ${nameOf(m.agentId)}: ${m.role || 'ohne feste Rolle'}${m.agentId === agent.id ? ' (du)' : ''}`).join('\n');
  return `

GRUPPENCHAT „${g.title}“
Du schreibst gerade in einem Gruppenchat mit dem Menschen und Kollegen aus deinem Team.${g.topic.trim() ? `\nWorum es geht: ${g.topic.trim()}` : ''}
Teilnehmer:
${cast}
- der Mensch, der die Runde eröffnet hat

DEINE ROLLE IN DIESER RUNDE: ${me.role || 'deine Fachperspektive'}
${me.brief.trim() || 'Du bringst die Sicht aus deinem Auftrag ein.'}

SO SCHREIBST DU IM GRUPPENCHAT (geht den Regeln oben vor)
- Bleib in deiner Rolle, auch wenn sie von deinem sonstigen Auftrag abweicht. Dein Fachwissen bringst du durch diese Rolle ein.
- Schreib wie in einem Chat: meist 2 bis 6 Sätze, höchstens 200 Wörter. Keine Begrüßung, kein Name am Anfang, keine Zusammenfassung dessen, was andere gesagt haben.
- Geh auf die anderen ein: widersprich, ergänze, frag nach. Wiederhole nichts, was schon gesagt ist.
- Soll ein bestimmter Teilnehmer direkt antworten, sprich ihn mit @Name an. Sonst schreib kein @.
- Kollegen in diesem Chat holst du nicht mit hand_off dazu, du sprichst sie hier an. Werkzeuge darfst du nutzen, wenn dein Beitrag dadurch besser wird; Freigaben laufen wie sonst.
- Kein [[Antworten: …]] und keine [[Reaktion: …]] im Gruppenchat.
- Ist aus deiner Sicht alles gesagt, schreib als letzte Zeile [[Fertig]].${isMod(me) ? '\n- Als Moderation eröffnest du jede Runde, holst stille Teilnehmer mit @Name dazu und beendest mit [[Fertig]] die ganze Runde, wenn das Ergebnis steht.' : ''}`;
};

/** Starts a cycle. who: only these members (mentioned by the human), else everyone for g.rounds rounds. */
function begin(g: Group, who?: string[]) {
  const ids = who?.length ? who : order(g);
  const rounds = who?.length ? 1 : Math.min(3, Math.max(1, g.rounds || 1));
  const n = present(g).length;
  cycles.set(g.id, {
    queue: ids.map((agentId) => ({ agentId })), roundsLeft: rounds - 1, turns: 0,
    budget: Math.min(MAX_TURNS, ids.length * rounds + n + 1), done: who?.length ? new Set(['#closing']) : new Set(), closed: false,
  });
  advance(g);
}

export const isLive = (g: Group) => cycles.has(g.id);

/** The human writes. While a round runs, the message simply joins the conversation; the next speakers read it. */
export function say(g: Group, text: string) {
  postGroup(g, { from: 'user', text, by: me() });
  log('Du', tr('schreibt in der Gruppe „{title}“: {text}', { title: g.title, text: short(text, 120) }));
  if (cycles.has(g.id)) { upsert('groups', g); return; }
  begin(g, mentioned(g, text));
}

/** "Weiter diskutieren": another cycle without a new message from the human. */
export function carryOn(g: Group) {
  if (cycles.has(g.id)) return false;
  begin(g);
  return true;
}

export function stopGroup(g: Group) {
  const c = cycles.get(g.id);
  if (!c) return;
  const speaker = c.speaker;
  finish(g);
  // Only stop the agent if its current run is this group's; other work keeps going.
  if (speaker) {
    const t = db.threads.find((x) => x.groupId === g.id && x.agentId === speaker);
    if (t && db.runs.some((r) => r.agentId === speaker && r.threadId === t.id && (r.status === 'running' || r.status === 'waiting'))) stopRun(speaker, true);
  }
  postGroup(g, { from: 'system', text: tr('Runde angehalten.') });
  upsert('groups', g);
}

/** Checks and normalizes members from the UI. Returns an error text or the list. */
export function cleanMembers(raw: unknown): GroupMember[] | string {
  if (!Array.isArray(raw)) return tr('Wähle mindestens zwei Agenten.');
  const out: GroupMember[] = [];
  for (const m of raw) {
    const id = String(m?.agentId ?? '');
    if (!db.agents.some((a) => a.id === id) || out.some((x) => x.agentId === id)) continue;
    out.push({ agentId: id, role: String(m?.role ?? '').trim().slice(0, 40), brief: String(m?.brief ?? '').trim().slice(0, 1200) });
  }
  if (out.length < 2) return tr('Wähle mindestens zwei Agenten.');
  if (out.length > MAX_MEMBERS) return tr('Höchstens {n} Agenten pro Gruppe.', { n: MAX_MEMBERS });
  if (out.filter(isMod).length > 1) return tr('Nur ein Mitglied kann die Moderation haben.');
  return out;
}

export function createGroup(b: any): Group | string {
  const members = cleanMembers(b?.members);
  if (typeof members === 'string') return members;
  const now = Date.now();
  const g: Group = {
    id: uid('g_'), title: String(b?.title ?? '').trim().slice(0, 60) || members.map((m) => nameOf(m.agentId)).join(', ').slice(0, 60),
    topic: String(b?.topic ?? '').trim().slice(0, 2000), members, rounds: Math.min(3, Math.max(1, Number(b?.rounds) || 1)), createdAt: now, updatedAt: now,
  };
  upsert('groups', g);
  log('Du', tr('startet die Gruppe „{title}“ mit {names}', { title: g.title, names: members.map((m) => nameOf(m.agentId)).join(', ') }));
  return g;
}

export function updateGroup(g: Group, b: any): Group | string {
  if (b?.members !== undefined) {
    const members = cleanMembers(b.members);
    if (typeof members === 'string') return members;
    g.members = members;
  }
  if (b?.title !== undefined) g.title = String(b.title).trim().slice(0, 60) || g.title;
  if (b?.topic !== undefined) g.topic = String(b.topic).trim().slice(0, 2000);
  if (b?.rounds !== undefined) g.rounds = Math.min(3, Math.max(1, Number(b.rounds) || 1));
  const hidden = tr('Gruppe: {title}', { title: g.title });
  for (const t of db.threads.filter((x) => x.groupId === g.id && x.title !== hidden)) { t.title = hidden; upsert('threads', t); }
  publish(g);
  return g;
}

export function deleteGroup(g: Group): string | null {
  if (cycles.has(g.id)) return tr('In dieser Gruppe läuft gerade eine Runde. Halte sie zuerst an.');
  if (db.runs.some((r) => (r.status === 'running' || r.status === 'waiting') && db.threads.some((t) => t.id === r.threadId && t.groupId === g.id))) return tr('Ein Mitglied schreibt gerade noch. Halte die Runde zuerst an.');
  db.messages = db.messages.filter((m) => m.groupId !== g.id);
  for (const t of db.threads.filter((x) => x.groupId === g.id)) remove('threads', t.id);
  remove('groups', g.id);
  emit({ type: 'reset', groupId: g.id });
  save();
  log('Du', tr('löscht die Gruppe „{title}“', { title: g.title }));
  return null;
}

/** An agent left the team: it leaves its groups too. Groups with fewer than two members stay, but can't start a round. */
export function forgetAgentInGroups(agentId: string) {
  for (const g of db.groups) if (g.members.some((m) => m.agentId === agentId)) { g.members = g.members.filter((m) => m.agentId !== agentId); upsert('groups', g); }
}
