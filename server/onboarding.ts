import { db, MODES, type Mode } from './store.ts';
import { quick, parseJson } from './runtime.ts';
import { CATALOG } from './catalog.ts';
import { t, currentLang } from './i18n/index.ts';

/* Einrichtung nach der Registrierung (web/src/onboarding.tsx): Aus den Angaben zum Business entsteht ein Vorschlag,
   wie Teamwerk dort hilft: Agenten, Automationen, Apps, Wissen und Freiraum. Gespeichert wird hier nichts;
   die Oberfläche zeigt den Vorschlag und legt nur an, was der Mensch abhakt.
   scope 'team': erste Einrichtung durch einen Admin. scope 'me': ein neues Mitglied in einem eingerichteten Team. */

const str = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
const list = (v: unknown, n: number, len = 80) => (Array.isArray(v) ? v : []).map((x) => str(x, len)).filter(Boolean).slice(0, n);
const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const KINDS = ['weekdays', 'daily', 'weekly', 'monthly'];
const PAGES = ['Angebot', 'Zielgruppe', 'Ton', 'Regeln'] as const;

export type PlanInput = {
  scope: 'team' | 'me';
  company: string; industry: string; about: string; size: string; website: string;
  focus: string[]; tools: string[];
  name: string; role: string; pain: string;
};
const input = (b: any): PlanInput => ({
  scope: b?.scope === 'me' ? 'me' : 'team',
  company: str(b?.company, 80), industry: str(b?.industry, 80), about: str(b?.about, 1500), size: str(b?.size, 30), website: str(b?.website, 200),
  focus: list(b?.focus, 10), tools: list(b?.tools, 20, 40),
  name: str(b?.name, 40), role: str(b?.role, 120), pain: str(b?.pain, 800),
});

/** Agenten ohne Verlauf: Vorlagen aus dem Start, die die Einrichtung entfernen darf, wenn sie nicht passen. */
const untouched = (id: string) => !db.messages.some((m) => m.agentId === id) && !db.runs.some((r: any) => r.agentId === id) && !db.routines.some((r) => r.agentId === id);

export async function plan(body: any) {
  const p = input(body);
  const team = p.scope === 'team';
  const en = currentLang() === 'en';
  if (team && (!p.company || !p.about)) return { error: t('Sag uns kurz, wie dein Business heißt und was ihr macht.') };
  if (!team && !p.role && !p.focus.length && !p.pain) return { error: t('Sag uns kurz, was du machst und wobei Teamwerk helfen soll.') };

  const agents = db.agents.map((a) => `- ${a.name}${a.isChief ? ' (Koordination, bleibt immer)' : ''}: ${a.role}${!a.isChief && untouched(a.id) ? ' [Vorlage, noch unbenutzt]' : ''}`).join('\n');
  const apps = CATALOG.filter((e) => !e.soon).map((e) => `${e.id}: ${e.name} (${e.short})`).join('\n');
  const knows = db.pages.filter((x) => x.body.trim()).map((x) => `## ${x.title}\n${x.body.trim().slice(0, 600)}`).join('\n\n') || '(noch leer)';
  const biz = team
    ? `Firma: ${p.company}\nBranche: ${p.industry || 'k. A.'}\nGröße: ${p.size || 'k. A.'}\nWebsite: ${p.website || 'k. A.'}\nWas sie machen: ${p.about}\nWobei Teamwerk helfen soll: ${p.focus.join(', ') || 'k. A.'}\nGenutzte Tools: ${p.tools.join(', ') || 'k. A.'}`
    : `Neues Mitglied im Team „${db.settings.workspace}“\nName: ${p.name || 'k. A.'}\nRolle: ${p.role || 'k. A.'}\nWobei Teamwerk helfen soll: ${p.focus.join(', ') || 'k. A.'}\nWas gerade viel Zeit kostet: ${p.pain || 'k. A.'}\nGenutzte Tools: ${p.tools.join(', ') || 'k. A.'}`;

  const raw = await quick(`Teamwerk ist eine App, in der KI-Agenten für ein Unternehmen arbeiten: Sie recherchieren im Web, schreiben Texte und Entwürfe, arbeiten in verbundenen Apps (Postfach, Kalender, CRM …), laufen per Automation zu festen Zeiten und fragen vor allem, was nach außen geht, um Freigabe. Eine „Koordination“ nimmt Aufträge an und verteilt sie. Im „Wissen“ steht, was jeder Agent über den Betrieb weiß.

Jemand hat sich gerade registriert. Mach einen konkreten Vorschlag, wie ${team ? 'dieses Unternehmen' : 'diese Person'} Teamwerk nutzen sollte.

${biz}

Agenten, die es schon gibt:
${agents}

Wissen des Teams:
${knows}

Verfügbare Apps (id: Name):
${apps}

Regeln:
- Konkret für dieses Business, keine Allgemeinplätze. ${en ? 'Alle Texte auf Englisch (US), einfach und sachlich, Anrede „you“. Das gilt für summary, Namen, Rollen, Anweisungen, Startfragen, Automationen, Tipps und Wissen; nur die JSON-Schlüssel bleiben wie unten.' : 'Deutsch, Du-Form, sachlich.'}
- Nichts über das Unternehmen erfinden, was nicht oben steht. Wo etwas fehlt, lieber allgemeiner formulieren.
${team ? `- "agents": zwei bis vier NEUE Agenten, die es so noch nicht gibt und die den größten Hebel haben. Name ein bis zwei Wörter. "instructions": drei bis fünf Sätze in Du-Form, mit dem Hinweis, wofür der Agent eine Freigabe braucht (alles nach außen, Löschen, Geld).
- "drop": Namen von Agenten mit [Vorlage, noch unbenutzt], die für dieses Business keinen Sinn ergeben. Sonst leere Liste.` : `- "agents" und "drop" bleiben leere Listen; neue Agenten stellt ein Admin ein.`}
- "automations": zwei bis drei wiederkehrende Aufgaben. "agent" ist der Name eines vorhandenen oder vorgeschlagenen Agenten.
- "tips": drei erste Aufträge, die man sofort geben kann, je höchstens 15 Wörter. "agent" wie oben.
- "apps": bis zu fünf ids aus der Liste, zuerst die genannten Tools, dann was sonst am meisten hilft.
- "mode": empfohlener Freiraum: "ask" (fragt vor jeder Änderung), "edits" (arbeitet im eigenen Ordner frei, Standard), "auto" (Prüfer entscheidet nach Regeln). Nie "full".
${team ? '- "pages": kurze Einträge fürs Wissen, nur aus den Angaben oben ableitbar, sonst leerer Text. Als Stichpunkte, je Zeile ein Punkt mit "- ", kein Fließtext.' : '- "pages" bleibt leer.'}

Antworte nur mit JSON:
{
 "summary": "zwei Sätze: wo Teamwerk hier am meisten Zeit spart",
 "agents": [{"name":"…","role":"ein Satz, was er tut","instructions":"…","starters":["drei kurze typische Aufträge"],"why":"ein Satz, warum er hier hilft"}],
 "drop": [],
 "automations": [{"name":"zwei bis vier Wörter","agent":"…","kind":"weekdays|daily|weekly|monthly","weekday":1,"time":"HH:MM","prompt":"Auftrag in ein bis zwei Sätzen","why":"ein kurzer Satz"}],
 "tips": [{"agent":"…","text":"…"}],
 "apps": ["…"],
 "mode": "edits",
 "pages": {"Angebot":"","Zielgruppe":"","Ton":"","Regeln":""}
}
weekday: 1 = Montag … 5 = Freitag.`);
  const r = parseJson(raw);
  if (!r?.summary) return { error: t('Der Vorschlag war nicht lesbar. Versuch es noch einmal.') };

  const ids = new Set(CATALOG.filter((e) => !e.soon).map((e) => e.id));
  const taken = new Set(db.agents.map((a) => a.name.toLowerCase()));
  const used = db.agents.map((a) => a.color);
  const newAgents = !team ? [] : (Array.isArray(r.agents) ? r.agents : []).map((a: any, i: number) => ({
    name: str(a?.name, 40), role: str(a?.role, 200), instructions: str(a?.instructions, 1500), why: str(a?.why, 200),
    starters: list(a?.starters, 3, 120),
    color: COLORS.filter((c) => !used.includes(c))[i] ?? COLORS[(i * 3) % COLORS.length],
  })).filter((a: any) => a.name && a.role && a.instructions && !taken.has(a.name.toLowerCase())).slice(0, 4);
  const names = new Set([...db.agents.map((a) => a.name), ...newAgents.map((a: any) => a.name)]);
  const chief = db.agents.find((a) => a.isChief)?.name ?? '';
  const ref = (v: unknown) => { const n = str(v, 40); return names.has(n) ? n : chief; };
  const drop = !team ? [] : list(r.drop, 6, 40).filter((n) => db.agents.some((a) => a.name === n && !a.isChief && untouched(a.id)));
  const pages: Record<string, string> = {};
  if (team) for (const k of PAGES) { const v = str(r.pages?.[k], 1500); if (v && !/^(k\. ?a\.|n\/a|leer|empty|-|…)$/i.test(v)) pages[t(k)] = v; }

  return {
    summary: str(r.summary, 400),
    agents: newAgents,
    drop,
    automations: (Array.isArray(r.automations) ? r.automations : []).slice(0, 3).map((x: any) => ({
      name: str(x?.name, 60), agent: ref(x?.agent), prompt: str(x?.prompt, 600), why: str(x?.why, 160),
      kind: KINDS.includes(x?.kind) ? x.kind : 'weekdays', weekday: Math.min(7, Math.max(1, Number(x?.weekday) || 1)),
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(x?.time)) ? String(x.time) : '08:00',
    })).filter((x: any) => x.name && x.prompt && x.agent),
    tips: (Array.isArray(r.tips) ? r.tips : []).slice(0, 3).map((t: any) => ({ agent: ref(t?.agent), text: str(t?.text, 160) })).filter((t: any) => t.text),
    apps: list(r.apps, 5, 40).filter((x) => ids.has(x)),
    mode: (MODES as string[]).includes(r.mode) && r.mode !== 'full' ? (r.mode as Mode) : 'edits',
    pages,
  };
}
