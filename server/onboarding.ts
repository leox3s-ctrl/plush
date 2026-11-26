import { db } from './store.ts';
import { quick, parseJson } from './runtime.ts';
import { CATALOG } from './catalog.ts';

/* Kennenlern-Gespräch im Onboarding: der erste Agent stellt ein paar gezielte Fragen
   und fasst danach zusammen, was er sich merkt und wie er helfen kann.
   Gespeichert wird nichts hier: die Oberfläche zeigt den Entwurf und legt ihn erst auf dein Ja im Wissen ab. */

export type QA = { q: string; a: string };
const MAX_Q = 5;

const clean = (qa: unknown): QA[] =>
  (Array.isArray(qa) ? qa : []).slice(0, MAX_Q).map((x: any) => ({ q: String(x?.q ?? '').slice(0, 300), a: String(x?.a ?? '').slice(0, 1500) })).filter((x) => x.q);
const transcript = (qa: QA[]) => qa.map((x, i) => `F${i + 1}: ${x.q}\nA${i + 1}: ${x.a.trim() || '(übersprungen)'}`).join('\n\n');
const known = () => db.pages.filter((p) => p.body.trim()).map((p) => `## ${p.title}\n${p.body.trim().slice(0, 800)}`).join('\n\n') || '(noch leer)';
const persona = (agentId: string) => {
  const a = db.agents.find((x) => x.id === agentId) ?? db.agents.find((x) => x.isChief) ?? db.agents[0];
  if (!a) return null;
  return { a, intro: `Du bist „${a.name}“, ein neuer KI-Agent im Team „${db.settings.workspace}“. Deine Aufgabe: ${a.role || 'dem Menschen Arbeit abnehmen'}.` };
};

/** Nächste Frage oder done, wenn genug bekannt ist. */
export async function nextQuestion(body: any): Promise<{ done: true } | { done: false; question: string; options: string[] } | { error: string }> {
  const qa = clean(body?.qa);
  if (qa.length >= MAX_Q) return { done: true };
  const who = persona(String(body?.agentId ?? ''));
  if (!who) return { error: 'Es gibt noch keinen Agenten, der dich kennenlernen kann.' };
  const raw = await quick(`${who.intro}

Du lernst gerade den Menschen kennen, mit dem du ab jetzt arbeitest. Ziel: verstehen, wer er ist, was er erreichen will, welche Arbeit sich wiederholt oder lästig ist, mit welchen Tools er arbeitet und wie er Ergebnisse haben möchte. Daraus leitest du später ab, wie du konkret helfen kannst.

Was schon im Wissen des Teams steht (nicht noch einmal fragen):
${known()}

Bisheriges Gespräch:
${transcript(qa) || '(noch keine Frage)'}

Stell die nächste Frage. Regeln:
- Genau eine Frage, höchstens 20 Wörter, Du-Form, freundlich und direkt.
- Knüpf an die letzte Antwort an, wenn sie etwas Konkretes enthält. Frag nichts, was schon beantwortet ist.
- Keine Fragen nach Passwörtern, Kontodaten oder privaten Kontaktdaten.
- Gib zwei bis vier kurze Antwortvorschläge (je höchstens 6 Wörter), die zur Frage passen.
- Wenn du nach ${Math.max(3, qa.length)} Antworten genug weißt, um sinnvoll zu helfen, setz "done": true.

Antworte nur mit JSON:
{"done":false,"question":"…","options":["…","…"]}`);
  const r = parseJson(raw);
  if (r?.done && qa.length >= 3) return { done: true };
  if (!r?.question) return { error: 'Die Frage war nicht lesbar. Versuch es noch einmal.' };
  return { done: false, question: String(r.question).slice(0, 240), options: (Array.isArray(r.options) ? r.options : []).map((o: unknown) => String(o).slice(0, 60)).filter(Boolean).slice(0, 4) };
}

const PAGES = ['Angebot', 'Zielgruppe', 'Ton', 'Regeln'] as const;
const KINDS = ['weekdays', 'daily', 'weekly', 'monthly'];

/** Zusammenfassung des Gesprächs: Notiz „Über mich“, passende Wissensseiten, Ideen für Apps und Automationen. */
export async function summarize(body: any) {
  const qa = clean(body?.qa);
  if (!qa.some((x) => x.a.trim())) return { error: 'Beantworte mindestens eine Frage, dann kann ich mir etwas merken.' };
  const who = persona(String(body?.agentId ?? ''));
  if (!who) return { error: 'Es gibt noch keinen Agenten, der sich etwas merken kann.' };
  const { a, intro } = who;
  const apps = CATALOG.map((e) => `${e.id}: ${e.name} (${e.short})`).join('\n');
  const raw = await quick(`${intro}

Du hast den Menschen gerade kennengelernt:
${transcript(qa)}

Halte fest, was du dir merkst. Nur, was im Gespräch steht, nichts erfinden.

Verfügbare Apps (id: Name):
${apps}

Antworte nur mit JSON:
{
 "about": "Notiz in Markdown, 4 bis 8 knappe Stichpunkte über den Menschen, sachlich ohne Ich und Du (z. B. „Inhaber einer Webdesign-Agentur, 3 Leute“): was er macht, Ziele, wiederkehrende Aufgaben, Tools, Vorlieben für Ton und Rückmeldungen",
 "help": ["drei konkrete Arten, wie du (${a.name}) ab jetzt hilfst, je ein Satz in Ich-Form"],
 "pages": {"Angebot":"nur falls genannt, sonst leer","Zielgruppe":"…","Ton":"…","Regeln":"…"},
 "starters": ["drei kurze Aufträge, die der Mensch dir gleich geben könnte"],
 "apps": ["bis zu vier ids aus der Liste, die zu seinen genannten Tools passen"],
 "automations": [{"name":"zwei bis vier Wörter","kind":"weekdays|daily|weekly|monthly","weekday":1,"time":"HH:MM","prompt":"Auftrag an dich in ein bis zwei Sätzen"}]
}
Bei automations zwei bis drei Vorschläge, die eine genannte wiederkehrende Aufgabe übernehmen. weekday: 1 = Montag … 5 = Freitag.`);
  const r = parseJson(raw);
  if (!r?.about) return { error: 'Die Zusammenfassung war nicht lesbar. Versuch es noch einmal.' };
  const ids = new Set(CATALOG.map((e) => e.id));
  const pages: Record<string, string> = {};
  for (const k of PAGES) { const v = String(r.pages?.[k] ?? '').trim(); if (v && !/^(nur falls|leer|-|…)/i.test(v)) pages[k] = v.slice(0, 1500); }
  return {
    about: String(r.about).slice(0, 3000),
    help: (Array.isArray(r.help) ? r.help : []).map(String).slice(0, 3),
    pages,
    starters: (Array.isArray(r.starters) ? r.starters : []).map(String).filter(Boolean).slice(0, 3),
    apps: (Array.isArray(r.apps) ? r.apps : []).map(String).filter((x: string) => ids.has(x)).slice(0, 4),
    automations: (Array.isArray(r.automations) ? r.automations : []).slice(0, 3).map((x: any) => ({
      name: String(x?.name ?? '').slice(0, 60), prompt: String(x?.prompt ?? '').slice(0, 600),
      kind: KINDS.includes(x?.kind) ? x.kind : 'weekdays', weekday: Math.min(7, Math.max(1, Number(x?.weekday) || 1)),
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(x?.time)) ? String(x.time) : '08:00',
    })).filter((x: any) => x.name && x.prompt),
  };
}
