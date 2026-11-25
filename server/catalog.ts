/**
 * Ready-made connections: official remote MCP servers of the services.
 * Every address comes from the MCP registry and was checked against the server's OAuth metadata (Nov 2026).
 *
 * auth:
 * - oauth: Teamwerk registers itself with the service (dynamic client registration). One click, then the service's login.
 * - app:   the service has no self-registration. You create an OAuth app there and enter client ID and secret once.
 * - none:  public, no login.
 * - fields: a few values from the service's developer portal (e.g. WhatsApp: phone number ID and token).
 * Every remote connection also accepts a token (API key) instead, for services that take one as a Bearer header.
 * - mailbox: an e-mail account via IMAP/SMTP, server, user and password (server/mail.ts). Any number of them.
 * - google: Gmail per Google-Login, IMAP/SMTP with XOAUTH2 (server/google.ts). One click, any number of accounts.
 * - composio: Google service via Composio's own Google app, for servers without a Google client (server/composio.ts).
 * google: true = Google service. With Teamwerk's own Google client (GOOGLE_CLIENT_ID/SECRET) it is one click instead of your own app.
 * native: built into Teamwerk (server/native.ts) because the service has no MCP server of its own.
 */
export type Audience = 'business' | 'creator' | 'life';
export type CatalogEntry = {
  id: string; name: string; cat: string; url: string; auth: 'oauth' | 'app' | 'none' | 'fields' | 'mailbox' | 'google' | 'composio';
  /** Google service: uses Teamwerk's Google client when the server has one (server/google.ts). */
  google?: boolean;
  /** Composio-Toolkit dieses Google-Dienstes. Ohne eigenen Google-Client, aber mit COMPOSIO_API_KEY läuft die Anmeldung darüber (server/composio.ts). */
  composio?: string;
  /** Not offered on this server yet (Google service without Teamwerk's Google client). The tile shows "Bald verfügbar". */
  soon?: boolean;
  /** A few words for the tile. */
  short: string;
  /** One sentence for the agent: what it can take off your plate. */
  does: string; for: Audience[]; note?: string; setup?: string;
  /** Scopes to request. Default: what the server publishes. */
  scopes?: string[];
  /** Extra parameters for the login page (e.g. Google needs offline access for a refresh token). */
  authParams?: Record<string, string>;
  /** Built-in connector instead of a remote MCP server. */
  native?: 'linkedin' | 'whatsapp';
  /** Fixed OAuth endpoints for services without MCP discovery. */
  endpoints?: { authorize: string; token: string; pkce?: boolean };
  /** Values to enter for auth "fields". secret ones go to secrets.json. */
  fields?: { key: string; label: string; secret?: boolean; optional?: boolean }[];
};

export const CATEGORIES = [
  'Büro & Kalender', 'Nachrichten', 'Kunden & Vertrieb', 'Recruiting', 'Finanzen & Verträge', 'Aufgaben & Projekte', 'Marketing & Newsletter',
  'Social Media', 'Design & Video', 'Website & Shop', 'Meetings', 'Automatisierung', 'Reisen & Alltag', 'Gesundheit & Sport',
] as const;

const GOOGLE_SETUP = 'https://console.cloud.google.com/apis/credentials';
const GOOGLE_NOTE = 'Auf diesem Server ist noch kein Google-Client für Teamwerk eingerichtet (GOOGLE_CLIENT_ID, siehe README). Bis dahin: eigenen OAuth-Client vom Typ „Webanwendung“ in der Google Cloud Console anlegen und die Weiterleitungsadresse eintragen.';
const GOOGLE_PARAMS = { access_type: 'offline', prompt: 'consent' };

export const CATALOG: CatalogEntry[] = [
  // Büro & Kalender
  { id: 'gmail-imap', name: 'Gmail', short: 'Ein Klick mit deinem Google-Konto', cat: 'Büro & Kalender', url: '', auth: 'google', google: true, composio: 'gmail', for: ['business', 'creator', 'life'],
    does: 'Liest und sortiert dein Gmail-Postfach, speichert Anhänge, legt Antworten als Entwurf an und verschickt nach deinem Ja.',
    note: 'Anmeldung über Google, kein Passwort. Teamwerk bekommt vollen Zugriff auf das Postfach (IMAP/SMTP); Agenten löschen trotzdem nichts und senden nur nach deinem Ja. Bei Google-Workspace-Konten muss der Admin IMAP und Drittanbieter-Apps erlauben.' },
  { id: 'gmail', name: 'Gmail (Google-MCP)', short: 'Lesen und Entwürfe über Googles MCP-Server', cat: 'Büro & Kalender', url: 'https://gmailmcp.googleapis.com/mcp/v1', auth: 'app', google: true, for: ['business', 'creator', 'life'],
    does: 'Sortiert den Posteingang, fasst lange Verläufe zusammen und legt Antworten als Entwurf an.', note: GOOGLE_NOTE, setup: GOOGLE_SETUP, authParams: GOOGLE_PARAMS,
    scopes: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose', 'https://www.googleapis.com/auth/gmail.labels'] },
  { id: 'imap', name: 'E-Mail-Postfach', short: 'Jedes Postfach per IMAP, z. B. GMX, Web.de, IONOS', cat: 'Büro & Kalender', url: '', auth: 'mailbox', for: ['business', 'creator', 'life'],
    does: 'Liest und sortiert dein Postfach, speichert Anhänge, legt Antworten als Entwurf an und verschickt nach deinem Ja.',
    note: 'Viele Anbieter verlangen ein App-Passwort statt deines normalen Passworts, oder dass IMAP in den Einstellungen eingeschaltet ist. Outlook.com und Microsoft 365 erlauben keine Anmeldung per Passwort mehr.' },
  { id: 'gcal', name: 'Google Kalender', short: 'Termine vorbereiten und eintragen', cat: 'Büro & Kalender', url: 'https://calendarmcp.googleapis.com/mcp/v1', auth: 'app', google: true, composio: 'googlecalendar', for: ['business', 'creator', 'life'],
    does: 'Bereitet Termine vor, findet freie Zeiten und trägt Termine nach deinem Ja ein.', note: GOOGLE_NOTE, setup: GOOGLE_SETUP, authParams: GOOGLE_PARAMS,
    scopes: ['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events'] },
  { id: 'gdrive', name: 'Google Drive', short: 'Dokumente finden und ablegen', cat: 'Büro & Kalender', url: 'https://drivemcp.googleapis.com/mcp/v1', auth: 'app', google: true, composio: 'googledrive', for: ['business', 'creator', 'life'],
    does: 'Findet Dokumente, liest Verträge und Angebote und legt Ergebnisse als Datei ab.', note: GOOGLE_NOTE, setup: GOOGLE_SETUP, authParams: GOOGLE_PARAMS,
    scopes: ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file'] },
  { id: 'notion', name: 'Notion', short: 'Notizen, Wikis und Protokolle pflegen', cat: 'Büro & Kalender', url: 'https://mcp.notion.com/mcp', auth: 'oauth', for: ['business', 'creator', 'life'],
    does: 'Pflegt Notizen, Wikis und Datenbanken, schreibt Protokolle und Wochenberichte.' },
  { id: 'slack', name: 'Slack', short: 'Kanäle zusammenfassen, Nachrichten entwerfen', cat: 'Nachrichten', url: 'https://mcp.slack.com/mcp', auth: 'app', for: ['business'],
    does: 'Fasst Kanäle zusammen, findet Entscheidungen wieder und entwirft Nachrichten.', setup: 'https://api.slack.com/apps',
    note: 'Slack verlangt eine eigene App mit Client-ID und Secret.' },
  { id: 'calendly', name: 'Calendly', short: 'Buchungen prüfen, Gespräche vorbereiten', cat: 'Büro & Kalender', url: 'https://mcp.calendly.com/', auth: 'oauth', for: ['business', 'creator'],
    does: 'Pflegt Terminarten, prüft Buchungen und bereitet gebuchte Gespräche vor.' },
  { id: 'bird', name: 'Bird', short: 'E-Mail, SMS und WhatsApp senden', cat: 'Nachrichten', url: 'https://mcp.bird.com/', auth: 'oauth', for: ['business'],
    does: 'Verschickt E-Mails, SMS und WhatsApp-Nachrichten, jeweils nach deiner Freigabe.' },

  // Nachrichten
  { id: 'whatsapp', name: 'WhatsApp Business', short: 'Kunden per WhatsApp antworten', cat: 'Nachrichten', url: 'native:whatsapp', auth: 'fields', native: 'whatsapp', for: ['business', 'creator'],
    does: 'Schickt WhatsApp-Nachrichten und freigegebene Vorlagen über deine Business-Nummer, jeweils erst nach deinem Ja.', setup: 'https://developers.facebook.com/apps',
    note: 'Läuft über die offizielle WhatsApp Cloud API von Meta mit einer Business-Nummer, nicht über dein privates WhatsApp. Hat der Kunde in den letzten 24 Stunden nicht geschrieben, gehen nur freigegebene Vorlagen.',
    fields: [{ key: 'phoneNumberId', label: 'Phone Number ID' }, { key: 'wabaId', label: 'WhatsApp Business Account ID', optional: true }, { key: 'token', label: 'Access Token', secret: true }] },
  { id: 'sent', name: 'Sent', short: 'WhatsApp, SMS und RCS an Kunden', cat: 'Nachrichten', url: 'https://mcp.sent.dm/mcp', auth: 'oauth', for: ['business'],
    does: 'Verschickt Kundennachrichten per WhatsApp, SMS und RCS und verwaltet Kontakte.' },

  // Kunden & Vertrieb
  { id: 'pipedrive', name: 'Pipedrive', short: 'Deals pflegen, Wiedervorlagen setzen', cat: 'Kunden & Vertrieb', url: 'https://mcp.pipedrive.ai/mcp', auth: 'oauth', for: ['business'],
    does: 'Pflegt Deals und Kontakte, legt Wiedervorlagen an und schreibt Gesprächsnotizen ins CRM.' },
  { id: 'salesflare', name: 'Salesflare', short: 'Kontakte und Chancen aktuell halten', cat: 'Kunden & Vertrieb', url: 'https://mcp.salesflare.com/mcp', auth: 'oauth', for: ['business'],
    does: 'Hält Kontakte und Chancen aktuell und erinnert an fällige Nachfassaktionen.' },
  { id: 'nutshell', name: 'Nutshell', short: 'Leads suchen, Berichte ziehen', cat: 'Kunden & Vertrieb', url: 'https://app.nutshell.com/mcp', auth: 'oauth', for: ['business'],
    does: 'Sucht Leads und Firmen, zieht Vertriebsberichte und zeigt den Verlauf eines Deals.' },

  // Recruiting
  { id: 'mandatswerk', name: 'Mandatswerk', short: 'Aufträge, Kandidaten und Pipeline', cat: 'Recruiting', url: 'https://www.mandatswerk.eu/api/mcp', auth: 'oauth', for: ['business'],
    does: 'Liest Suchaufträge, Kandidaten mit Score und Belegen und die No-Touch-Liste aus Mandatswerk, bereitet Gespräche und Kundenberichte vor und pflegt Bewertungen, Stufen und Notizen.',
    note: 'Melde dich mit deinem Mandatswerk-Konto an; der Agent sieht dann genau, was du in der App siehst. Recherche starten, Aufträge löschen und Kandidaten anschreiben gehen nur in Mandatswerk selbst. Kandidatendaten sind personenbezogen: Gib die Verbindung nur einem Agenten, der sie für die Besetzung braucht.' },

  // Finanzen & Verträge
  { id: 'stripe', name: 'Stripe', short: 'Zahlungen, Abos und Zahlungslinks', cat: 'Finanzen & Verträge', url: 'https://mcp.stripe.com/', auth: 'oauth', for: ['business', 'creator'],
    does: 'Prüft Zahlungen, Abos und Kündigungen, erstellt Zahlungslinks und Rechnungen.', note: 'Statt der Anmeldung geht auch ein eingeschränkter API-Key (rk_…) als Token.' },
  { id: 'paypal', name: 'PayPal', short: 'Rechnungen und Zahlungseingänge', cat: 'Finanzen & Verträge', url: 'https://mcp.paypal.com/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Erstellt Rechnungen, prüft Zahlungseingänge und bearbeitet Konflikte.' },
  { id: 'qonto', name: 'Qonto', short: 'Belege zuordnen, Rechnungen schreiben', cat: 'Finanzen & Verträge', url: 'https://mcp.qonto.com/mcp', auth: 'oauth', for: ['business'],
    does: 'Ordnet Belege zu, schreibt Kundenrechnungen und behält Konto und Karten im Blick.' },
  { id: 'xero', name: 'Xero', short: 'Gewinn, Liquidität, offene Posten', cat: 'Finanzen & Verträge', url: 'https://mcp.xero.com/mcp', auth: 'app', for: ['business'],
    does: 'Zeigt Gewinn, Liquidität und offene Posten und erklärt, was sich verändert hat.', setup: 'https://developer.xero.com/app/manage',
    note: 'Xero verlangt eine eigene App mit Client-ID und Secret.' },
  { id: 'docusign', name: 'Docusign', short: 'Verträge zur Unterschrift schicken', cat: 'Finanzen & Verträge', url: 'https://mcp.docusign.com/mcp', auth: 'app', for: ['business'],
    does: 'Bereitet Verträge zur Unterschrift vor und meldet, wer noch nicht unterschrieben hat.', setup: 'https://admindemo.docusign.com/apps-and-keys',
    note: 'Docusign verlangt eine eigene App mit Client-ID und Secret.' },

  // Aufgaben & Projekte
  { id: 'todoist', name: 'Todoist', short: 'Aufgaben anlegen, Tag planen', cat: 'Aufgaben & Projekte', url: 'https://ai.todoist.net/mcp', auth: 'oauth', for: ['business', 'creator', 'life'],
    does: 'Macht aus Mails und Gesprächen Aufgaben und plant deinen Tag.' },
  { id: 'clickup', name: 'ClickUp', short: 'Aufgaben und Status-Updates', cat: 'Aufgaben & Projekte', url: 'https://mcp.clickup.com/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Legt Aufgaben an, schreibt Status-Updates und findet, was liegen geblieben ist.' },
  { id: 'monday', name: 'monday.com', short: 'Boards und Projekte pflegen', cat: 'Aufgaben & Projekte', url: 'https://mcp.monday.com/mcp', auth: 'oauth', for: ['business'],
    does: 'Pflegt Boards und Projekte, verteilt Aufgaben und berichtet über den Stand.' },
  { id: 'trello', name: 'Trello', short: 'Boards lesen, Nächstes zeigen', cat: 'Aufgaben & Projekte', url: 'https://mcp.trello.com/v1', auth: 'oauth', for: ['business', 'creator', 'life'],
    does: 'Liest Boards und Karten und fasst zusammen, was als Nächstes dran ist.' },
  { id: 'airtable', name: 'Airtable', short: 'Tabellen lesen und füllen', cat: 'Aufgaben & Projekte', url: 'https://mcp.airtable.com/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Liest und füllt Tabellen, etwa Content-Pläne, Lieferanten oder Bewerberlisten.' },
  { id: 'linear', name: 'Linear', short: 'Tickets anlegen und sortieren', cat: 'Aufgaben & Projekte', url: 'https://mcp.linear.app/mcp', auth: 'oauth', for: ['business'],
    does: 'Legt Tickets an, sortiert den Rückstand und schreibt Release-Notizen.' },
  { id: 'asana', name: 'Asana', short: 'Aufgaben, Projekte, Statusberichte', cat: 'Aufgaben & Projekte', url: 'https://mcp.asana.com/v2/mcp', auth: 'app', for: ['business'],
    does: 'Koordiniert Aufgaben, Projekte und Ziele und schreibt Statusberichte.', setup: 'https://app.asana.com/0/my-apps',
    note: 'Asana verlangt eine eigene App mit Client-ID und Secret.' },

  // Marketing & Newsletter
  { id: 'klaviyo', name: 'Klaviyo', short: 'Shop-Mails und Flows bauen', cat: 'Marketing & Newsletter', url: 'https://mcp.klaviyo.com/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Wertet Kampagnen aus und baut neue Mails und Flows für deinen Shop.' },
  { id: 'beehiiv', name: 'beehiiv', short: 'Newsletter entwerfen und auswerten', cat: 'Marketing & Newsletter', url: 'https://mcp.beehiiv.com/mcp', auth: 'oauth', for: ['creator', 'business'],
    does: 'Schreibt Newsletter-Entwürfe, wertet Öffnungen aus und pflegt Segmente.' },
  { id: 'brevo', name: 'Brevo', short: 'Kampagnen analysieren und entwerfen', cat: 'Marketing & Newsletter', url: 'https://mcp.brevo.com/v1/anthropic/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Analysiert Kampagnen und Kontakte und legt neue Mailings als Entwurf an.' },
  { id: 'kajabi', name: 'Kajabi', short: 'Kurse, Blog und Sequenzen', cat: 'Marketing & Newsletter', url: 'https://mcp.kajabi.com/mcp', auth: 'oauth', for: ['creator'],
    does: 'Pflegt Kurse, Blog, Broadcasts und E-Mail-Sequenzen.' },
  { id: 'resend', name: 'Resend', short: 'Mails versenden, Listen pflegen', cat: 'Marketing & Newsletter', url: 'https://mcp.resend.com/', auth: 'oauth', for: ['business'],
    does: 'Verschickt Transaktions- und Marketing-Mails und pflegt Empfängerlisten.' },
  { id: 'openseo', name: 'OpenSEO', short: 'Rankings und Suchbegriffe', cat: 'Marketing & Newsletter', url: 'https://app.openseo.so/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Prüft deine Website, verfolgt Rankings und findet Suchbegriffe der Konkurrenz.' },

  // Social Media
  { id: 'buffer', name: 'Buffer', short: 'Beiträge planen und auswerten', cat: 'Social Media', url: 'https://mcp.buffer.com/mcp', auth: 'oauth', for: ['creator', 'business'],
    does: 'Plant Beiträge für alle Netzwerke vor und wertet aus, was gut lief.' },
  { id: 'linkedin', name: 'LinkedIn', short: 'Beiträge auf deinem Profil posten', cat: 'Social Media', url: 'native:linkedin', auth: 'app', native: 'linkedin', for: ['business', 'creator'],
    does: 'Veröffentlicht Beiträge auf deinem LinkedIn-Profil, jeweils erst nach deinem Ja.', setup: 'https://www.linkedin.com/developers/apps',
    note: 'LinkedIn verlangt eine eigene App. Füg dort die Produkte „Sign In with LinkedIn using OpenID Connect“ und „Share on LinkedIn“ hinzu und trag die Weiterleitungsadresse ein. Nachrichten und fremde Profile gibt die offizielle API nicht her.',
    endpoints: { authorize: 'https://www.linkedin.com/oauth/v2/authorization', token: 'https://www.linkedin.com/oauth/v2/accessToken', pkce: false },
    scopes: ['openid', 'profile', 'email', 'w_member_social'] },
  { id: 'taplio', name: 'Taplio', short: 'LinkedIn-Posts planen und auswerten', cat: 'Social Media', url: 'https://mcp.taplio.com/', auth: 'oauth', for: ['creator', 'business'],
    does: 'Plant LinkedIn-Beiträge, findet erfolgreiche Vorbilder und liefert deine LinkedIn-Analysen.', note: 'Braucht ein Taplio-Konto.' },
  { id: 'typefully', name: 'Typefully', short: 'Posts für X, LinkedIn, Threads', cat: 'Social Media', url: 'https://mcp.typefully.com/mcp', auth: 'oauth', for: ['creator', 'business'],
    does: 'Schreibt Beiträge und Threads für X, LinkedIn, Threads und Bluesky als Entwurf.' },
  { id: 'metricool', name: 'Metricool', short: 'Posten zur besten Zeit, Reports', cat: 'Social Media', url: 'https://ai.metricool.com/mcp', auth: 'oauth', for: ['creator', 'business'],
    does: 'Plant Beiträge zur besten Uhrzeit und erstellt Reports über alle Kanäle.' },
  { id: 'windsor-social', name: 'Windsor Social', short: 'Kommentare und Bewertungen beantworten', cat: 'Social Media', url: 'https://mcp.windsor.ai/social_media', auth: 'oauth', for: ['creator', 'business'],
    does: 'Liest Kommentare und Bewertungen auf Instagram, TikTok, YouTube und Google und entwirft Antworten.' },
  { id: 'vidiq', name: 'vidIQ', short: 'Themen und Suchbegriffe für Videos', cat: 'Social Media', url: 'https://mcp.vidiq.com/mcp', auth: 'oauth', for: ['creator'],
    does: 'Findet Themen, Suchbegriffe und Ausreißer-Videos für YouTube, Instagram und TikTok.' },

  // Design & Video
  { id: 'canva', name: 'Canva', short: 'Vorlagen füllen, Grafiken exportieren', cat: 'Design & Video', url: 'https://mcp.canva.com/mcp', auth: 'oauth', for: ['creator', 'business'],
    does: 'Sucht Designs, füllt Vorlagen mit neuen Texten und exportiert Grafiken.' },
  { id: 'adobe', name: 'Adobe', short: 'Bilder und PDFs bearbeiten', cat: 'Design & Video', url: 'https://adobe-creativity.adobe.io/mcp', auth: 'oauth', for: ['creator'],
    does: 'Bearbeitet Bilder und PDFs und kombiniert Dateien mit Adobe-Werkzeugen.' },
  { id: 'tella', name: 'Tella', short: 'Bildschirmvideos schneiden', cat: 'Design & Video', url: 'https://api.tella.com/mcp', auth: 'oauth', for: ['creator', 'business'],
    does: 'Schneidet Bildschirmvideos, setzt Texte und Hervorhebungen und veröffentlicht sie.' },
  { id: 'moda', name: 'Moda', short: 'Präsentationen und Anzeigen', cat: 'Design & Video', url: 'https://agents.moda.app/mcp', auth: 'oauth', for: ['creator', 'business'],
    does: 'Erstellt Präsentationen, Anzeigen und Social-Grafiken im Stil deiner Marke.' },

  // Website & Shop
  { id: 'webflow', name: 'Webflow', short: 'CMS-Inhalte und Seiten', cat: 'Website & Shop', url: 'https://mcp.webflow.com/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Pflegt CMS-Inhalte und Seiten und wertet den Traffic aus.' },
  { id: 'wordpress', name: 'WordPress.com', short: 'Beiträge schreiben und veröffentlichen', cat: 'Website & Shop', url: 'https://public-api.wordpress.com/wpcom/v2/mcp/v1', auth: 'oauth', for: ['business', 'creator'],
    does: 'Schreibt und veröffentlicht Beiträge nach deinem Ja und pflegt Seiten.', note: 'Gilt für Seiten auf WordPress.com, nicht für selbst gehostetes WordPress.' },
  { id: 'wix', name: 'Wix', short: 'Website und Shop verwalten', cat: 'Website & Shop', url: 'https://mcp.wix.com/mcp', auth: 'oauth', for: ['business', 'creator'],
    does: 'Verwaltet Website und Shop auf Wix.' },
  { id: 'hostinger', name: 'Hostinger', short: 'Domains, DNS und Server', cat: 'Website & Shop', url: 'https://mcp.hostinger.com/', auth: 'oauth', for: ['business', 'creator'],
    does: 'Verwaltet Domains, DNS, Websites und Server bei Hostinger.', note: 'Hat auch Zugriff auf VPS und DNS. Gib die Verbindung nur einem Agenten, dem du das zutraust.' },
  { id: 'fourthwall', name: 'Fourthwall', short: 'Merch entwerfen, Shop führen', cat: 'Website & Shop', url: 'https://mcp.fourthwall.com/app', auth: 'oauth', for: ['creator'],
    does: 'Entwirft Merch zu deiner Marke und verwaltet deinen Creator-Shop.' },

  // Meetings
  { id: 'fireflies', name: 'Fireflies', short: 'Meetings zusammenfassen', cat: 'Meetings', url: 'https://api.fireflies.ai/mcp', auth: 'oauth', for: ['business'],
    does: 'Fasst Meetings zusammen und zieht Aufgaben und Zusagen heraus.' },
  { id: 'zoom', name: 'Zoom', short: 'Aufzeichnungen und Nachfass-Mails', cat: 'Meetings', url: 'https://mcp.zoom.us/mcp/zoom/streamable', auth: 'app', for: ['business'],
    does: 'Findet Aufzeichnungen und schreibt Zusammenfassungen und Nachfass-Mails.', setup: 'https://marketplace.zoom.us/develop/create',
    note: 'Zoom verlangt eine eigene App mit Client-ID und Secret.' },

  // Automatisierung
  { id: 'zapier', name: 'Zapier', short: 'Brücke zu 9.000 weiteren Apps', cat: 'Automatisierung', url: 'https://mcp.zapier.com/api/v1/connect', auth: 'oauth', for: ['business', 'creator', 'life'],
    does: 'Brücke zu über 9.000 Apps, etwa Instagram, Lexoffice oder WhatsApp: alles, wofür es hier keinen eigenen Eintrag gibt.' },

  // Reisen & Alltag
  { id: 'otto', name: 'Otto Travel', short: 'Flüge und Hotels buchen', cat: 'Reisen & Alltag', url: 'https://api.ottotheagent.com/mcp', auth: 'oauth', for: ['business', 'life'],
    does: 'Sucht Flüge und Hotels und bucht nach deinem Ja.' },
  { id: 'letsfg', name: 'LetsFG', short: 'Flug- und Hotelpreise vergleichen', cat: 'Reisen & Alltag', url: 'https://letsfg.co/mcp', auth: 'oauth', for: ['life'],
    does: 'Vergleicht Flug- und Hotelpreise und rechnet die echten Reisekosten aus.' },
  { id: 'tripadvisor', name: 'Tripadvisor', short: 'Hotels nach Bewertungen', cat: 'Reisen & Alltag', url: 'https://production.ai-mcp-extensibility-prd.tamg.cloud/ogMvjY4De1G7CiHanMOAgddl/mcp', auth: 'none', for: ['life', 'business'],
    does: 'Vergleicht Hotels anhand echter Bewertungen.' },
  { id: 'xweather', name: 'Xweather', short: 'Wetter und Unwetterwarnungen', cat: 'Reisen & Alltag', url: 'https://mcp.api.xweather.com/mcp', auth: 'oauth', for: ['life', 'creator'],
    does: 'Wetter, Unwetterwarnungen und Luftqualität für Reisen, Drehs und Termine draußen.' },
  { id: 'taskrabbit', name: 'Taskrabbit', short: 'Helfer in deiner Nähe', cat: 'Reisen & Alltag', url: 'https://mcp.taskrabbit.com/mcp', auth: 'none', for: ['life'],
    does: 'Findet Helfer für Umzug, Montage und Reparaturen in deiner Nähe.', note: 'Nicht in Deutschland verfügbar, nur u. a. in Großbritannien, Frankreich, Spanien und den USA.' },

  // Gesundheit & Sport
  { id: 'athletedata', name: 'athletedata', short: 'Schlaf, HRV und Training', cat: 'Gesundheit & Sport', url: 'https://mcp.athletedata.health/mcp', auth: 'oauth', for: ['life'],
    does: 'Bündelt Garmin, WHOOP, Oura und Apple Health und wertet Schlaf, HRV und Training aus.', note: 'Gesundheitsdaten sind besonders schützenswert. Gib die Verbindung nur einem Agenten.' },
];

export const catalogEntry = (id?: string) => (id ? CATALOG.find((e) => e.id === id) : undefined);
