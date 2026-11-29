/**
 * Connectors built into Teamwerk for services without an MCP server of their own.
 * Only official APIs: LinkedIn "Share on LinkedIn" (own profile) and the WhatsApp Cloud API (business number).
 * Every outward step asks the human first, with the full text on the approval card.
 */
import { tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { secrets, upsert, type Connector } from './store.ts';
import { linkedinSessionTools } from './linkedin.ts';
import { t } from './i18n/index.ts';

/** Asks the human and resolves true only on an explicit yes. */
export type Approve = (a: { title: string; verb: string; channel: string; draft: string; strict?: boolean }) => Promise<boolean>;
export type NativeKind = 'linkedin' | 'whatsapp' | 'linkedin-session';
const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const TIMEOUT = 20000;
const LINKEDIN_VERSION = '202610';
const GRAPH = 'https://graph.facebook.com/v23.0';

/** null = not usable right now (missing setup or expired login); the reason lands on the connector. */
export function nativeServer(kind: NativeKind, con: Connector, approve: Approve) {
  const tools = nativeTools(kind, con, approve);
  return tools ? createSdkMcpServer({ name: kind, version: '1.0.0', tools }) : null;
}
export function nativeTools(kind: NativeKind, con: Connector, approve: Approve) {
  // LinkedIn-Konto: dein eigenes Konto per Sitzungs-Cookie, nicht die offizielle API (server/linkedin.ts).
  if (kind === 'linkedin-session') return linkedinSessionTools(con, approve);
  return kind === 'linkedin' ? linkedin(con, approve) : whatsapp(con, approve);
}

function expire(con: Connector, msg: string, status: 'login' | 'setup' = 'login') { Object.assign(con, { status, error: msg }); upsert('connectors', con); }

async function call(url: string, init: RequestInit & { headers: Record<string, string> }) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  const body = await r.text();
  let j: any = null;
  try { j = body ? JSON.parse(body) : null; } catch {}
  return { ok: r.ok, status: r.status, j, body, headers: r.headers };
}

// ---------------- LinkedIn ----------------
/** LinkedIn "little text": these characters must be escaped or the post is cut off. */
const little = (t: string) => t.replace(/[\\|{}@\[\]()<>#*_~]/g, (c) => '\\' + c);

function linkedin(con: Connector, approve: Approve) {
  const g = secrets().connectorOAuth?.[con.id];
  if (!g?.accessToken) return null;
  if (g.expiresAt && g.expiresAt < Date.now()) { expire(con, t('LinkedIn-Anmeldung abgelaufen (gilt 60 Tage). Bitte neu anmelden.')); return null; }
  const auth = { authorization: `Bearer ${g.accessToken}` };
  const me = async () => {
    const r = await call('https://api.linkedin.com/v2/userinfo', { headers: auth });
    if (r.status === 401) expire(con, t('LinkedIn-Anmeldung ungültig. Bitte neu anmelden.'));
    if (!r.ok) throw new Error(`LinkedIn antwortet mit ${r.status}: ${r.j?.message ?? r.body.slice(0, 200)}`);
    return r.j as { sub: string; name?: string; email?: string };
  };
  return [
      tool('linkedin_profile', 'Zeigt, mit welchem LinkedIn-Profil Teamwerk verbunden ist (Name, E-Mail).', {}, async () => {
        try { const u = await me(); return text(`Verbunden als ${u.name ?? 'unbekannt'}${u.email ? ` (${u.email})` : ''}.`); }
        catch (e: any) { return text(e.message); }
      }),
      tool('linkedin_post', 'Veröffentlicht einen Beitrag auf dem LinkedIn-Profil des Menschen. Der Mensch sieht den vollständigen Text und muss zustimmen, erst dann wird gepostet. Nur Text und optional ein Link; Bilder gehen nicht. Lesen von Feed, Nachrichten oder fremden Profilen ist über die offizielle API nicht möglich.',
        { text: z.string().min(1).max(3000).describe('Der vollständige Beitrag, genau so, wie er erscheinen soll. Kein Markdown, LinkedIn zeigt nur Klartext.'),
          link: z.string().url().optional().describe('Optional: Link, der als Vorschau-Karte angehängt wird'),
          link_title: z.string().max(200).optional().describe('Titel der Link-Karte, nötig wenn link gesetzt ist'),
          visibility: z.enum(['PUBLIC', 'CONNECTIONS']).optional().describe('PUBLIC (Standard) oder nur für Kontakte') },
        async (a) => {
          const vis = a.visibility ?? 'PUBLIC';
          const ok = await approve({ title: t('Auf LinkedIn posten?'), verb: t('Posten'), channel: `LinkedIn · ${vis === 'PUBLIC' ? t('öffentlich') : t('nur Kontakte')}`, draft: a.text + (a.link ? `\n\n${a.link}` : '') });
          if (!ok) return text('Nicht freigegeben. Der Beitrag wurde nicht veröffentlicht.');
          try {
            const u = await me();
            const body: any = {
              author: `urn:li:person:${u.sub}`, commentary: little(a.text), visibility: vis, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
              distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
            };
            if (a.link) body.content = { article: { source: a.link, title: a.link_title || a.link } };
            const r = await call('https://api.linkedin.com/rest/posts', {
              method: 'POST', body: JSON.stringify(body),
              headers: { ...auth, 'content-type': 'application/json', 'LinkedIn-Version': LINKEDIN_VERSION, 'X-Restli-Protocol-Version': '2.0.0' },
            });
            if (!r.ok) return text(`LinkedIn hat den Beitrag abgelehnt (${r.status}): ${r.j?.message ?? r.body.slice(0, 300)}`);
            const urn = r.headers.get('x-restli-id') ?? r.headers.get('x-linkedin-id') ?? '';
            return text(`Veröffentlicht.${urn ? ` https://www.linkedin.com/feed/update/${urn}/` : ''}`);
          } catch (e: any) { return text(`Fehler beim Posten: ${e.message}`); }
        }),
  ] as any[];
}

// ---------------- WhatsApp Cloud API ----------------
/** Digits with country code. A leading single 0 (national format) is rejected, it would reach the wrong number. */
const phone = (s: string) => {
  const d = s.replace(/[^\d]/g, '').replace(/^00/, '');
  return d.startsWith('0') ? '' : d;
};

function whatsapp(con: Connector, approve: Approve) {
  const token = secrets().connectorTokens?.[con.id];
  const id = con.config?.phoneNumberId;
  const waba = con.config?.wabaId;
  if (!token || !id) return null;
  const auth = { authorization: `Bearer ${token}` };
  const fail = (r: { status: number; j: any; body: string }) => {
    const e = r.j?.error;
    if (r.status === 401 || e?.code === 190) expire(con, t('WhatsApp-Token ungültig oder abgelaufen. Trag einen neuen ein.'), 'setup');
    if (e?.code === 131047 || e?.error_subcode === 2388019) return 'Außerhalb des 24-Stunden-Fensters: Der Kunde hat zuletzt vor mehr als 24 Stunden geschrieben. Nutze whatsapp_send_template mit einer freigegebenen Vorlage.';
    return `WhatsApp antwortet mit ${r.status}: ${e?.error_user_msg ?? e?.message ?? r.body.slice(0, 300)}`;
  };
  const send = async (payload: any) => {
    let r: Awaited<ReturnType<typeof call>>;
    try { r = await call(`${GRAPH}/${id}/messages`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }) }); }
    // Timeout or dropped connection: the message may still have gone out. Sending again could deliver it twice.
    catch { return text('Keine Antwort von WhatsApp. Ob die Nachricht angekommen ist, ist unklar. Schick sie nicht einfach noch einmal, sondern sag dem Menschen Bescheid.'); }
    return r.ok ? text(`Gesendet. Nachrichten-ID: ${r.j?.messages?.[0]?.id ?? 'unbekannt'}`) : text(fail(r));
  };
  const unreachable = 'WhatsApp ist gerade nicht erreichbar. Versuch es später noch einmal.';
  const tools = [
    tool('whatsapp_account', 'Zeigt die verbundene WhatsApp-Business-Nummer, den angezeigten Namen und die Qualitätsbewertung.', {}, async () => {
      const r = await call(`${GRAPH}/${id}?fields=display_phone_number,verified_name,quality_rating`, { headers: auth }).catch(() => null);
      if (!r) return text(unreachable);
      return text(r.ok ? `Nummer ${r.j.display_phone_number}, Name „${r.j.verified_name}“, Qualität ${r.j.quality_rating ?? 'unbekannt'}.` : fail(r));
    }),
    tool('whatsapp_send_text', 'Schickt eine WhatsApp-Textnachricht an einen Kunden. Geht nur, wenn der Kunde in den letzten 24 Stunden geschrieben hat; sonst whatsapp_send_template nutzen. Der Mensch sieht den Text und muss zustimmen.',
      { to: z.string().describe('Telefonnummer mit Ländervorwahl, z. B. +49 151 2345678'), text: z.string().min(1).max(4096).describe('Die vollständige Nachricht, genau so, wie sie ankommen soll') },
      async (a) => {
        const to = phone(a.to);
        if (to.length < 8) return text('Ungültige Telefonnummer. Sie braucht die Ländervorwahl, z. B. +49 151 2345678.');
        if (!(await approve({ title: t('WhatsApp-Nachricht senden?'), verb: t('Senden'), channel: t('WhatsApp an +{to}', { to }), draft: a.text }))) return text('Nicht freigegeben. Nichts gesendet.');
        return send({ recipient_type: 'individual', to, type: 'text', text: { body: a.text, preview_url: true } });
      }),
    tool('whatsapp_send_template', 'Schickt eine bei Meta freigegebene WhatsApp-Vorlage, z. B. für die erste Kontaktaufnahme oder Erinnerungen außerhalb des 24-Stunden-Fensters. Der Mensch muss zustimmen.',
      { to: z.string().describe('Telefonnummer mit Ländervorwahl'), template: z.string().describe('Name der Vorlage, siehe whatsapp_templates'),
        language: z.string().default('de').describe('Sprachcode der Vorlage, z. B. de oder en_US'),
        params: z.array(z.string()).optional().describe('Werte für die Platzhalter {{1}}, {{2}} … im Text der Vorlage, in dieser Reihenfolge') },
      async (a) => {
        const to = phone(a.to);
        if (to.length < 8) return text('Ungültige Telefonnummer. Sie braucht die Ländervorwahl, z. B. +49 151 2345678.');
        const draft = `${t('Vorlage „{name}“ ({lang})', { name: a.template, lang: a.language })}${a.params?.length ? `\n${t('Platzhalter:')} ${a.params.map((p, i) => `{{${i + 1}}} = ${p}`).join(', ')}` : ''}`;
        if (!(await approve({ title: t('WhatsApp-Vorlage senden?'), verb: t('Senden'), channel: t('WhatsApp an +{to}', { to }), draft }))) return text('Nicht freigegeben. Nichts gesendet.');
        return send({ to, type: 'template', template: { name: a.template, language: { code: a.language }, ...(a.params?.length ? { components: [{ type: 'body', parameters: a.params.map((p) => ({ type: 'text', text: p })) }] } : {}) } });
      }),
  ];
  if (waba) tools.push(tool('whatsapp_templates', 'Listet die WhatsApp-Vorlagen des Business-Kontos mit Status und Text.', {}, async () => {
    const r = await call(`${GRAPH}/${waba}/message_templates?fields=name,status,language,category,components&limit=100`, { headers: auth }).catch(() => null);
    if (!r) return text(unreachable);
    if (!r.ok) return text(fail(r));
    const list = (r.j?.data ?? []).map((t: any) => `- ${t.name} (${t.language}, ${t.status}, ${t.category}): ${t.components?.find((c: any) => c.type === 'BODY')?.text ?? ''}`);
    return text(list.length ? list.join('\n') : 'Keine Vorlagen angelegt.');
  }) as any);
  return tools as any[];
}
