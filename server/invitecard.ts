/**
 * Einladungs-Banner: Teambild in der Mitte, die Plüschfiguren des Teams drumherum.
 * - inviteInfo(): was die Seite hinter dem Einladungslink zeigt (web/src/login.tsx, InviteBanner).
 * - inviteCard(): dasselbe als PNG (1200×630) für die Link-Vorschau in WhatsApp, iMessage, Slack & Co.
 *   Ohne Schrift im Bild: Titel und Text der Vorschau kommen aus den og-Tags (inviteMeta), so braucht der
 *   Server keine Schriftdateien. Fehlt das Teambild, steht die Koordination im Kreis in der Mitte.
 * Alles nur mit gültigem Einladungscode (memberForInvite), der Code ist das Geheimnis.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp, { type OverlayOptions } from 'sharp';
import { db, type Member, type Agent } from './store.ts';
import { t as tr } from './i18n/index.ts';

/** So viele Figuren passen um das Bild, ohne dass es voll wirkt. */
const MAX_PLUSH = 5;
const FUR_COLORS = new Set(['sun', 'amber', 'ember', 'clay', 'rose', 'violet', 'sky', 'teal', 'mint', 'lime', 'slate']);
const FURS = new Set(['fluffy', 'smooth', 'shaggy']);

export type InvitePlush = { color: string; fur: string; cheeks: boolean };
export type InviteInfo = { email: string; by?: string; team: string; picture?: string; plush: InvitePlush[] };

/** Wie web/src/ui.tsx (Bot): Die Koordination trägt immer Sonne, unbekannte Farben werden Schiefer. */
const plushOf = (a: Agent): InvitePlush => {
  const color = a.isChief ? 'sun' : FUR_COLORS.has(a.color) ? a.color : 'slate';
  const fur = a.look?.fur && FURS.has(a.look.fur) ? a.look.fur : 'fluffy';
  return { color, fur, cheeks: !!a.look?.cheeks };
};

export function inviteInfo(m: Member): InviteInfo {
  const agents = [...db.agents].sort((a, b) => Number(!!b.isChief) - Number(!!a.isChief) || a.createdAt - b.createdAt);
  return { email: m.email, by: m.invitedBy, team: db.settings.workspace, picture: db.settings.picture, plush: agents.slice(0, MAX_PLUSH).map(plushOf) };
}

// ---------- Link-Vorschau ----------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** og-/Twitter-Tags für /app?einladung=<code>; kommen in den <head> von app.html. */
export function inviteMeta(m: Member, code: string, origin: string): string {
  const team = db.settings.workspace;
  const title = m.invitedBy ? tr('{name} lädt dich zu {team} ein', { name: m.invitedBy, team }) : tr('Einladung zu {team}', { team });
  const text = tr('Dein Team bei Plush wartet auf dich. Öffne den Link und leg dein Konto an.');
  const img = `${origin}/api/invite/${encodeURIComponent(code)}/card.png?v=${cardVersion(inviteInfo(m))}`;
  return [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Plush">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(text)}">`,
    `<meta property="og:image" content="${esc(img)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(tr('Teambild von {team} mit den Plüschfiguren des Teams', { team }))}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(text)}">`,
    `<meta name="twitter:image" content="${esc(img)}">`,
  ].join('');
}

/** Ändert sich, sobald Bild oder Figuren sich ändern: Messenger holen das Vorschaubild dann neu. */
const cardVersion = (i: InviteInfo) => createHash('sha1').update(JSON.stringify([i.picture ?? '', i.plush])).digest('hex').slice(0, 10);

// ---------- Bild malen ----------

const W = 1200, H = 630;
const BG = '#fbf7f2';
/** Zartes Leuchten in Plüschfarben hinter Bild und Figuren (wie die Startseite: hell, warm, ruhig). */
const TINT: Record<string, string> = { sun: '#f7e5c6', amber: '#f8e1c4', ember: '#f9dccd', clay: '#f1ddd2', rose: '#f6d8e0', violet: '#e6def5', sky: '#d6e7f7', teal: '#cfece8', mint: '#d3efe2', lime: '#e3efca', slate: '#e3e6ea' };

/** Plätze für die Figuren: Sie gucken vom unteren Rand hoch (die Fell-Renders sind unten gerade angeschnitten,
 *  wie auf der Startseite). Je nach Anzahl andere Plätze, damit es immer ausgewogen aussieht. */
const SPOT: Record<string, { x: number; s: number }> = {
  ll: { x: 128, s: 172 }, l: { x: 318, s: 215 }, m: { x: 600, s: 160 }, r: { x: 882, s: 215 }, rr: { x: 1072, s: 172 },
};
const LAYOUT = [[], ['m'], ['l', 'r'], ['l', 'm', 'r'], ['ll', 'l', 'r', 'rr'], ['ll', 'l', 'm', 'r', 'rr']];

let furDir = '';
/** Fell-Renders: aus dem Build (web/dist/fell), beim Entwickeln aus web/public/fell. */
export function setFurDir(dist: string) {
  furDir = [path.join(dist, 'fell'), path.resolve('web/public/fell')].find((d) => fs.existsSync(d)) ?? '';
}

/** Augen und Bäckchen wie web/src/site.tsx (Plushie), im 40er-Raster über dem Fell. */
const faceSvg = (s: number, cheeks: boolean) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 40 40">` +
  (cheeks ? `<g fill="#ff8fa3" opacity=".55"><ellipse cx="10.8" cy="26.4" rx="2.6" ry="1.6"/><ellipse cx="29.2" cy="26.4" rx="2.6" ry="1.6"/></g>` : '') +
  `<g fill="#fff"><ellipse cx="15.4" cy="21" rx="2.5" ry="3.6"/><ellipse cx="24.6" cy="21" rx="2.5" ry="3.6"/></g></svg>`);

/** Weiche Kuppel als Maske: Die Renders sind an den Seiten gerade angeschnitten, so verschwindet die Kante im Fell. */
const domeMask = (s: number) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">
  <defs><filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${(s * 0.025).toFixed(1)}"/></filter></defs>
  <ellipse cx="${s / 2}" cy="${s * 0.66}" rx="${s * 0.46}" ry="${s * 0.64}" fill="#000" filter="url(#b)"/></svg>`);

async function plushPng(p: InvitePlush, size: number): Promise<Buffer | null> {
  const file = [path.join(furDir, `${p.color}-${p.fur}.webp`), path.join(furDir, `${p.color}-fluffy.webp`)].find((f) => fs.existsSync(f));
  if (!file) return null;
  const fur = await sharp(file).resize(size, size).ensureAlpha().composite([{ input: domeMask(size), blend: 'dest-in' }]).png().toBuffer();
  return sharp(fur).composite([{ input: faceSvg(size, p.cheeks) }]).png().toBuffer();
}

/** Rund mit weißem Rand: das Teambild, oder ohne Teambild die Koordination auf zartem Grund. */
async function roundPng(img: Buffer, d: number): Promise<Buffer> {
  const ring = 14, full = d + ring * 2;
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}"/></svg>`);
  const round = await sharp(img).resize(d, d, { fit: 'cover' }).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const disc = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${full}" height="${full}"><circle cx="${full / 2}" cy="${full / 2}" r="${full / 2}" fill="#fff"/></svg>`);
  return sharp(disc).composite([{ input: round, left: ring, top: ring }]).png().toBuffer();
}

async function centerPng(i: InviteInfo, d: number): Promise<Buffer | null> {
  const m = i.picture && /^data:image\/(?:png|jpeg|webp);base64,(.+)$/.exec(i.picture);
  if (m) return roundPng(Buffer.from(m[1], 'base64'), d);
  const chief = i.plush[0];
  if (!chief) return null;
  const s = d; // größer geht nicht: sharp legt nichts über den Rand des Grundbilds hinaus
  const fig = await plushPng(chief, s);
  if (!fig) return null;
  const tile = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><rect width="${d}" height="${d}" fill="${TINT[chief.color] ?? TINT.amber}"/></svg>`);
  return roundPng(await sharp(tile).composite([{ input: fig, left: Math.round((d - s) / 2), top: d - Math.round(s * 0.8) }]).png().toBuffer(), d);
}

const cache = new Map<string, Buffer>();

export async function inviteCard(i: InviteInfo): Promise<Buffer> {
  const key = cardVersion(i);
  const hit = cache.get(key);
  if (hit) return hit;

  const around = i.picture ? i.plush : i.plush.slice(1);
  const glow = (i.plush.length ? i.plush : [{ color: 'amber' }]).slice(0, 3).map((p) => TINT[p.color] ?? TINT.amber);
  // Hintergrund: hell, drei weiche Farbflecken in den Plüschfarben, die Figuren stehen davor.
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      ${glow.map((c, k) => `<radialGradient id="g${k}"><stop offset="0" stop-color="${c}" stop-opacity=".95"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')}
    </defs>
    <rect width="${W}" height="${H}" fill="${BG}"/>
    <ellipse cx="600" cy="300" rx="520" ry="340" fill="url(#g0)"/>
    ${glow[1] ? `<ellipse cx="180" cy="420" rx="360" ry="300" fill="url(#g1)"/>` : ''}
    ${glow[2] ? `<ellipse cx="1030" cy="200" rx="360" ry="300" fill="url(#g2)"/>` : ''}
  </svg>`);

  const layers: OverlayOptions[] = [];
  const place = (buf: Buffer, cx: number, cy: number, w: number, h: number) => layers.push({ input: buf, left: Math.round(cx - w / 2), top: Math.round(cy - h / 2) });

  // Mitte zuerst (Teambild, sonst die Koordination im Kreis), die Figuren davor: Sie gucken vom unteren Rand hoch.
  const mid = await centerPng(i, 290);
  if (mid) place(mid, 600, 252, 318, 318);
  const shown = around.slice(0, MAX_PLUSH);
  for (const [k, p] of shown.entries()) {
    const sp = SPOT[LAYOUT[shown.length][k]];
    const buf = await plushPng(p, sp.s);
    // Leicht unter den Rand geschoben, damit die gerade Kante unten nicht zu sehen ist.
    if (buf) layers.push({ input: buf, left: Math.round(sp.x - sp.s / 2), top: H - sp.s + Math.round(sp.s * 0.08) });
  }

  const png = await sharp(bg).composite(layers).png({ compressionLevel: 9 }).toBuffer();
  if (cache.size > 50) cache.clear();
  cache.set(key, png);
  return png;
}
