/**
 * Eingehende Agenten-Mails im Gateway (server/gateway.ts): an welches Team gehört eine Mail?
 * Eigenes Modul ohne Nebenwirkungen, damit es sich testen lässt (gateway.ts startet beim Laden Prozesse).
 */
import fs from 'node:fs';
import path from 'node:path';

const MAIL_DOMAIN = (process.env.AGENT_MAIL_DOMAIN ?? '').trim().toLowerCase().replace(/^@/, '');
const bareAddr = (s: unknown) => (String(s ?? '').match(/<([^>]+)>/)?.[1] ?? String(s ?? '')).trim().toLowerCase();
/** Adresse → Team, frisch aus den Datenbanken (Haupt-Team: name@domain, weitere: name.kuerzel@domain). */
export function mailOwners(list: { id: string; data: string }[], domain = MAIL_DOMAIN): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of list) {
    let d: any;
    try { d = JSON.parse(fs.readFileSync(path.join(p.data, 'db.json'), 'utf8')); } catch { continue; }
    const team = p.id ? String(d?.settings?.mailTeam ?? '') : '';
    if (p.id && !team) continue;
    for (const a of d?.agents ?? []) if (a?.mailName) { const addr = `${a.mailName}${team ? '.' + team : ''}@${domain}`; if (!out.has(addr) || p.id) out.set(addr, p.id); }
  }
  return out;
}
/** Teams, an die ein Resend-Ereignis gehört. Keins erkannt: das Haupt-Team (es protokolliert die unbekannte Adresse). */
export function mailTargets(body: string, owners: Map<string, string>): string[] {
  let d: any;
  try { d = JSON.parse(body)?.data; } catch { return ['']; }
  const rcpts = ['to', 'cc', 'received_for'].flatMap((k) => (Array.isArray(d?.[k]) ? d[k] : d?.[k] ? [d[k]] : [])).map(bareAddr);
  const ids = [...new Set(rcpts.map((a) => owners.get(a)).filter((x): x is string => x !== undefined))];
  return ids.length ? ids : [''];
}
