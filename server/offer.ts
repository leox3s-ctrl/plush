/**
 * „Verbinden“ direkt im Chat: Fehlt einem Agenten ein Dienst, ruft er offer_connection auf. Der Chat zeigt dann
 * eine Karte mit Knopf (web/src/connect-card.tsx), statt dass der Agent den Weg über „Verbindungen“ beschreibt.
 *
 * Hier wird nur entschieden, welcher Katalogeintrag gemeint ist und wie es um ihn steht. Angemeldet wird über
 * dieselben Wege wie auf der Seite „Verbindungen“.
 */
import { CATALOG, type CatalogEntry } from './catalog.ts';
import { withComposio } from './composio.ts';
import { withGoogleClient } from './google.ts';
import { db, type Agent, type Attachment } from './store.ts';
import { t } from './i18n/index.ts';

/** Andere Namen, unter denen Leute einen Dienst kennen. */
const ALIAS: Record<string, string> = {
  googlemail: 'gmail-imap', mail: 'imap', email: 'imap', gmx: 'imap', webde: 'imap', ionos: 'imap', postfach: 'imap',
  kalender: 'gcal', googlecalendar: 'gcal', drive: 'gdrive', googledrive: 'gdrive', sheets: 'gsheets', docs: 'gdocs',
  meet: 'gmeet', maps: 'gmaps', ms365: 'outlook', office365: 'outlook', microsoft365: 'outlook', msteams: 'teams',
  insta: 'instagram', fb: 'facebook', meta: 'facebook',
};
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** Was dieser Server anbietet (ohne „Bald verfügbar“). */
const offered = (): CatalogEntry[] => withComposio(withGoogleClient(CATALOG)).filter((e) => !e.soon);

export function findService(name: string): CatalogEntry | undefined {
  const want = norm(name);
  if (!want) return undefined;
  const list = offered();
  const byId = (id: string) => list.find((e) => e.id === id);
  return byId(name.trim().toLowerCase()) ?? byId(ALIAS[want] ?? '')
    ?? list.find((e) => norm(e.name) === want || norm(e.id) === want || norm(e.composio ?? '') === want)
    // „Google Kalender“ für „Kalender von Google“, „HubSpot CRM“ für „HubSpot“
    ?? (want.length >= 4 ? list.find((e) => norm(e.name).startsWith(want) || (norm(e.name).length >= 4 && want.startsWith(norm(e.name)))) : undefined);
}

/**
 * Karte für den Chat und Antwort an den Agenten.
 * - free: verbunden und für den Agenten freigegeben, keine Karte.
 * - grant: verbunden, aber nicht für ihn freigegeben. Die Karte gibt frei.
 * - new: noch nicht verbunden. Die Karte meldet an.
 * - missing: kein fertiger Dienst. Die Karte führt zur eigenen MCP-Adresse.
 */
export function offerConnection(agent: Agent, service: string, why?: string): { card?: Extract<Attachment, { kind: 'connect' }>; reply: string } {
  const e = findService(service);
  const reason = why?.trim().slice(0, 160) || undefined;
  if (!e) {
    const name = service.trim().slice(0, 40);
    return {
      card: { kind: 'connect', name, state: 'missing', text: t('{name} verbinden', { name }), ...(reason ? { why: reason } : {}) },
      reply: `${name} gibt es in Teamwerk nicht als fertigen Dienst. Unter deiner Antwort steht jetzt eine Karte, mit der der Mensch eine eigene MCP-Adresse für ${name} hinterlegen kann. Sag ihm das in einem Satz, ohne die Schritte aufzuzählen.`,
    };
  }
  const mine = db.connectors.filter((c) => c.catalogId === e.id);
  const ready = mine.filter((c) => c.status === 'ready');
  if (ready.some((c) => agent.connectors.includes(c.id))) return { reply: `${e.name} ist schon verbunden und für dich freigegeben (siehe DEINE VERBINDUNGEN). Nutze die Werkzeuge direkt.` };
  const state = ready.length ? 'grant' : 'new';
  return {
    card: { kind: 'connect', catalogId: e.id, name: t(e.name), state, text: t('{name} verbinden', { name: t(e.name) }), ...(reason ? { why: reason } : {}) },
    reply: state === 'grant'
      ? `${e.name} ist verbunden, aber nicht für dich freigegeben. Unter deiner Antwort steht jetzt ein Knopf, mit dem der Mensch es für dich freigibt. Sag ihm das in einem Satz und warte. Danach bekommst du die Werkzeuge im nächsten Lauf.`
      : `Unter deiner Antwort steht jetzt ein Knopf „${e.name} verbinden“. Der Mensch meldet sich damit an, die Verbindung wird dabei für dich freigegeben. Sag ihm das in einem Satz, ohne die Schritte in Teamwerk aufzuzählen, und warte. Danach bekommst du die Werkzeuge im nächsten Lauf.`,
  };
}
