import { useEffect, useRef, useState, type ReactNode, type RefObject, type CSSProperties } from 'react';
import { lang } from './i18n';
import { Cmd } from './site';

/* Ausführliche Anleitungen für die kniffligen Funktionen: /guides und /guides/<slug>. Seit 30.11.
   Die Karten unter /install („Mehr, wenn du willst“) bleiben kurz und verlinken hierher.
   Alles hier ist aus dem Code abgelesen (server/calls.ts, agentmail.ts, composio.ts, telegram.tsx, claude.tsx, phone.tsx).
   Ändert sich dort ein Menüname, ein Feld oder eine Env-Variable, hier mitziehen. Deutsch und Englisch gemeinsam pflegen.
   Ton wie im Blog: einfach, direkt, ehrlich über Kosten und Grenzen. */

type Step = { h: string; p: string[]; cmd?: string[] };
type Guide = { title: string; teaser: string; time: string; cost: string; need: string[]; steps: Step[]; test: string; trouble: string[] };
type Entry = { slug: string; color: string; icon: keyof typeof ICONS; de: Guide; en: Guide };

const ENV = 'sudo nano /opt/plush/.env';
const RESTART = 'sudo plush restart';

export const GUIDES: Entry[] = [
  {
    slug: 'phone-calls',
    color: 'clay',
    icon: 'phone',
    de: {
      title: 'Plush ruft dich an',
      teaser: 'Wartet eine Freigabe, klingelt dein Handy. Du gibst deinen PIN ein und entscheidest per Taste. Läuft über dein eigenes Twilio-Konto.',
      time: 'ca. 15 Minuten',
      cost: 'Testkonto kostenlos, danach eine Nummer für etwa 1 bis 2 € im Monat plus wenige Cent pro Minute',
      need: ['Plush auf einem Server mit eigener Adresse. Auf dem Mac (localhost) erreicht Twilio Plush nicht.', 'Ein Konto bei twilio.com', 'Dein Handy'],
      steps: [
        { h: 'Twilio-Konto anlegen', p: ['Registrier dich auf twilio.com. Dabei bestätigst du deine Handynummer per SMS. Merk dir das, im Testkonto darf Twilio nur bestätigte Nummern anrufen.'] },
        { h: 'Zugangsdaten kopieren', p: ['Auf der Startseite der Twilio Console stehen Account SID und Auth Token. Die SID beginnt mit AC und hat 34 Zeichen, der Token hat 32. Beides kommt gleich in Plush.'] },
        { h: 'Eine Nummer holen', p: ['In der Console unter Phone Numbers holst du dir eine Nummer. Das Testkonto bringt eine mit. Notier sie mit + und Ländervorwahl, also etwa +1 415 … oder +49 30 ….'] },
        { h: 'In Plush eintragen', p: ['Öffne Plush mit der Adresse deines Servers, nicht über localhost. Geh zu Verbindungen → Anrufe über Twilio und trag Account SID, Auth Token und die Twilio-Nummer ein. Dann Speichern. Unter Einstellungen → Benachrichtigungen → Anrufe aufs Handy kommen deine Handynummer und ein PIN mit 4 bis 8 Ziffern dazu.', 'Beim Speichern merkt sich Plush auch die Adresse, unter der Twilio deinen Server erreicht. Deshalb ist die richtige Adresse in diesem Schritt wichtig.'] },
        { h: 'Einschalten und Zeitpunkt wählen', p: ['Schalt „Bei Freigaben anrufen“ ein. Unter „Wann anrufen“ hast du drei Möglichkeiten: „Wenn ich nicht reagiere“ (erst die Mitteilung, nach der Wartezeit der Anruf), „Sofort bei jeder Freigabe“ oder „Nur wenn ein Agent es für nötig hält“. Mit der letzten kannst du einem Agenten auch sagen: „Ruf mich an, wenn …“.'] },
      ],
      test: 'Tipp auf „Testanruf“. Im Testkonto kommt zuerst eine kurze Ansage von Twilio, dann drückst du eine Taste. Danach fragt Plush nach deinem PIN und liest die offenen Freigaben vor: 1 Ja, 2 Nein, 3 Wiederholen, 0 Später in der App.',
      trouble: [
        'Plush zeigt „Es fehlt noch: Server-Adresse“: Öffne Plush über die echte Adresse deines Servers und speichere den Twilio-Zugang unter Verbindungen noch einmal.',
        'Der Testanruf kommt nicht: Im Testkonto muss deine Handynummer unter Phone Numbers → Verified Caller IDs stehen.',
        'Es klingelt nachts nicht: Absicht. In den Ruhezeiten ruft Plush nie an, und höchstens so oft pro Stunde, wie du eingestellt hast.',
        'Eine Freigabe lässt sich am Telefon nur ablehnen: Was etwas löscht oder überschreibt, gibst du nur in der App frei.',
      ],
    },
    en: {
      title: 'Plush calls you',
      teaser: 'When an approval is waiting, your phone rings. You enter your PIN and decide with a key press. Runs on your own Twilio account.',
      time: 'about 15 minutes',
      cost: 'Free trial, then a number for about €1–2 a month plus a few cents per minute',
      need: ['Plush on a server with its own address. On a Mac (localhost), Twilio can’t reach Plush.', 'A twilio.com account', 'Your phone'],
      steps: [
        { h: 'Create a Twilio account', p: ['Sign up at twilio.com. You’ll confirm your mobile number by SMS. Keep that in mind: on a trial account, Twilio can only call verified numbers.'] },
        { h: 'Copy your credentials', p: ['The Twilio Console home page shows your Account SID and Auth Token. The SID starts with AC and is 34 characters long, the token is 32. Both go into Plush in a moment.'] },
        { h: 'Get a number', p: ['Under Phone Numbers in the Console, get a number. The trial comes with one. Write it down with + and the country code, e.g. +1 415 … or +49 30 ….'] },
        { h: 'Enter it in Plush', p: ['Open Plush at your server’s address, not via localhost. Go to Connections → Calls via Twilio and enter the Account SID, the Auth Token, and the Twilio number. Then Save. Under Settings → Notifications → Phone calls, add your mobile number and a PIN with 4 to 8 digits.', 'When you save, Plush also remembers the address Twilio uses to reach your server. That’s why the right address matters here.'] },
        { h: 'Turn it on and pick when', p: ['Turn on “Call me for approvals”. Under “When to call” you have three choices: “If I don’t respond” (notification first, call after the waiting time), “Right away for every approval”, or “Only when an agent thinks it’s needed”. With the last one you can also tell an agent: “Call me when …”.'] },
      ],
      test: 'Tap “Test call”. On a trial account you first hear a short Twilio message, then press a key. After that Plush asks for your PIN and reads out the open approvals: 1 yes, 2 no, 3 repeat, 0 later in the app.',
      trouble: [
        'Plush says the server address is missing: open Plush at your server’s real address and save your Twilio access under Connections again.',
        'The test call never arrives: on a trial account your mobile number has to be listed under Phone Numbers → Verified Caller IDs.',
        'It doesn’t ring at night: on purpose. Plush never calls during quiet hours, and no more often per hour than you set.',
        'You can only reject an approval by phone: anything that deletes or overwrites something can only be approved in the app.',
      ],
    },
  },
  {
    slug: 'agent-email',
    color: 'sky',
    icon: 'mail',
    de: {
      title: 'Eigene E-Mail-Adresse für jeden Agenten',
      teaser: 'Lisa bekommt lisa@agenten.deinefirma.de, liest Mails, die dort ankommen, und antwortet mit deiner Freigabe. Läuft über dein eigenes Resend-Konto.',
      time: 'ca. 30 Minuten, plus Wartezeit, bis die DNS-Einträge greifen',
      cost: 'Resend hat einen kostenlosen Einstieg, die Preise stehen auf resend.com',
      need: ['Plush auf einem Server mit eigener Adresse', 'Ein Konto bei resend.com', 'Eine Domain, deren DNS-Einträge du ändern kannst'],
      steps: [
        { h: 'Eine Subdomain wählen', p: ['Nimm nicht deine Hauptdomain, sondern eine Subdomain wie agenten.deinefirma.de. Für den Empfang setzt du MX-Einträge, und auf der Hauptdomain würden die deine normalen Mails zu Resend umleiten.'] },
        { h: 'Domain bei Resend anlegen', p: ['In Resend unter Domains die Subdomain hinzufügen und Senden und Empfangen einschalten. Resend zeigt dir dann ein paar DNS-Einträge.'] },
        { h: 'DNS-Einträge setzen', p: ['Trag genau diese Einträge bei deinem Domain-Anbieter ein. Bis Resend die Domain als bestätigt anzeigt, können ein paar Minuten bis einige Stunden vergehen.'] },
        { h: 'Webhook für eingehende Mails', p: ['In Resend unter Webhooks einen neuen Webhook anlegen, Ereignis email.received, und als Adresse die deines Servers mit /api/mail/inbound dahinter:'], cmd: ['https://plush.deinefirma.de/api/mail/inbound'] },
        { h: 'Schlüssel und Secret kopieren', p: ['Leg unter API Keys einen Schlüssel mit vollem Zugriff an. Plush braucht ihn nicht nur zum Senden, sondern auch, um Text und Anhänge eingehender Mails abzuholen. Kopier außerdem das Signing Secret des Webhooks, es beginnt mit whsec_.'] },
        { h: 'Auf dem Server eintragen', p: ['Öffne die Einstellungsdatei und trag die drei Werte ein:'], cmd: [ENV, 'RESEND_API_KEY=re_…\nAGENT_MAIL_DOMAIN=agenten.deinefirma.de\nRESEND_WEBHOOK_SECRET=whsec_…', RESTART] },
      ],
      test: 'Öffne einen Agenten. Seine Adresse steht jetzt in seinem Profil. Schick von deinem normalen Postfach eine Mail an ihn. Er bekommt ein eigenes Gespräch für den Mail-Verlauf, und wenn er antworten will, siehst du vorher eine Freigabe-Karte.',
      trouble: [
        'Beim Agenten steht keine Adresse: Einer der drei Werte fehlt oder Plush wurde nicht neu gestartet. Fehlt einer, bleibt die Agenten-Mail einfach aus.',
        'Mails kommen nicht an: In Resend prüfen, ob die Domain bestätigt ist und der Webhook Fehler zeigt. Meist ist die Adresse falsch oder der Server nicht erreichbar.',
        'Du willst lieber dein Gmail benutzen: Das geht unabhängig davon unter Verbindungen als Postfach.',
      ],
    },
    en: {
      title: 'An email address for every agent',
      teaser: 'Lisa gets lisa@agents.yourcompany.com, reads what arrives there, and replies once you approve. Runs on your own Resend account.',
      time: 'about 30 minutes, plus waiting for DNS',
      cost: 'Resend has a free tier, pricing is on resend.com',
      need: ['Plush on a server with its own address', 'A resend.com account', 'A domain whose DNS records you can change'],
      steps: [
        { h: 'Pick a subdomain', p: ['Don’t use your main domain. Use a subdomain like agents.yourcompany.com. Receiving mail needs MX records, and on your main domain those would send your regular email to Resend.'] },
        { h: 'Add the domain in Resend', p: ['In Resend under Domains, add the subdomain and turn on sending and receiving. Resend then shows you a few DNS records.'] },
        { h: 'Set the DNS records', p: ['Add exactly those records at your domain provider. It can take a few minutes to a few hours until Resend shows the domain as verified.'] },
        { h: 'Webhook for incoming mail', p: ['In Resend under Webhooks, create a webhook for the event email.received, pointing to your server’s address with /api/mail/inbound:'], cmd: ['https://plush.yourcompany.com/api/mail/inbound'] },
        { h: 'Copy the key and secret', p: ['Create an API key with full access under API Keys. Plush needs it not just to send, but also to fetch the text and attachments of incoming mail. Also copy the webhook’s signing secret, which starts with whsec_.'] },
        { h: 'Add them on the server', p: ['Open the settings file and add the three values:'], cmd: [ENV, 'RESEND_API_KEY=re_…\nAGENT_MAIL_DOMAIN=agents.yourcompany.com\nRESEND_WEBHOOK_SECRET=whsec_…', RESTART] },
      ],
      test: 'Open an agent. Its address now shows in its profile. Send it an email from your usual inbox. It gets its own conversation for the thread, and before it replies you’ll see an approval card.',
      trouble: [
        'The agent has no address: one of the three values is missing or Plush wasn’t restarted. If any is missing, agent email simply stays off.',
        'Mail doesn’t arrive: check in Resend whether the domain is verified and whether the webhook shows errors. Usually the URL is wrong or the server isn’t reachable.',
        'You’d rather use your Gmail: that works separately under Connections as a mailbox.',
      ],
    },
  },
  {
    slug: 'connect-apps',
    color: 'lime',
    icon: 'plug',
    de: {
      title: 'Gmail, Kalender, Notion und Co. verbinden',
      teaser: 'Rund 170 Dienste verbindet Plush über Composio. Du meldest dich direkt beim Dienst an, Plush speichert keine Passwörter.',
      time: 'ca. 10 Minuten',
      cost: 'Composio hat einen kostenlosen Einstieg, die Preise stehen auf composio.dev',
      need: ['Ein Konto bei composio.dev', 'Zugang zu deinem Server per Terminal'],
      steps: [
        { h: 'Composio-Key holen', p: ['Leg auf composio.dev ein Konto an und erstell in den Einstellungen einen API-Key. Er bleibt auf deinem Server, er wird nicht mit uns geteilt.'] },
        { h: 'Auf dem Server eintragen', p: ['Öffne die Einstellungsdatei, füll COMPOSIO_API_KEY aus und starte Plush neu:'], cmd: [ENV, 'COMPOSIO_API_KEY=…', RESTART] },
        { h: 'Dienst verbinden', p: ['In Plush links auf Verbindungen, den Dienst auswählen und anmelden. Das Anmeldefenster kommt direkt vom Dienst, also etwa von Google oder Notion.'] },
        { h: 'Dem Agenten freigeben', p: ['Öffne den Agenten, der den Dienst nutzen soll, und schalt ihn dort unter Verbindungen ein. So sieht nicht jeder Agent automatisch alles.'] },
      ],
      test: 'Bitte den Agenten um etwas Kleines, zum Beispiel: „Welche Termine habe ich morgen?“ Was nach außen geht oder etwas ändert, legt er dir wie gewohnt zur Freigabe vor.',
      trouble: [
        'Die Dienste fehlen in der Liste oder verlangen Client-ID und Secret: Der Key ist nicht gesetzt oder Plush wurde nicht neu gestartet.',
        'Gut zu wissen: Die Zugriffe laufen über Composio in den USA. Wer das nicht will, verbindet Postfächer direkt per IMAP unter Verbindungen, ganz ohne Composio.',
      ],
    },
    en: {
      title: 'Connect Gmail, Calendar, Notion and more',
      teaser: 'Plush connects around 170 services through Composio. You sign in directly with the service, Plush doesn’t store passwords.',
      time: 'about 10 minutes',
      cost: 'Composio has a free tier, pricing is on composio.dev',
      need: ['A composio.dev account', 'Terminal access to your server'],
      steps: [
        { h: 'Get a Composio key', p: ['Create an account on composio.dev and generate an API key in the settings. It stays on your server and isn’t shared with us.'] },
        { h: 'Add it on the server', p: ['Open the settings file, fill in COMPOSIO_API_KEY, and restart Plush:'], cmd: [ENV, 'COMPOSIO_API_KEY=…', RESTART] },
        { h: 'Connect a service', p: ['In Plush, click Connections on the left, pick the service, and sign in. The sign-in window comes straight from the service, e.g. Google or Notion.'] },
        { h: 'Give an agent access', p: ['Open the agent that should use the service and turn it on under Connections. That way not every agent automatically sees everything.'] },
      ],
      test: 'Ask the agent something small, like “What’s on my calendar tomorrow?” Anything that leaves your account or changes something still comes to you for approval.',
      trouble: [
        'Services are missing or ask for a client ID and secret: the key isn’t set or Plush wasn’t restarted.',
        'Good to know: access runs through Composio in the US. If you don’t want that, connect mailboxes directly via IMAP under Connections, no Composio involved.',
      ],
    },
  },
  {
    slug: 'telegram',
    color: 'violet',
    icon: 'send',
    de: {
      title: 'Mit deinen Agenten über Telegram schreiben',
      teaser: 'Aufträge per Telegram schicken, auch als Sprachnachricht, und Freigaben mit einem Tipp erledigen. Du brauchst dafür nur einen eigenen Bot.',
      time: 'ca. 5 Minuten',
      cost: 'Kostenlos',
      need: ['Telegram auf dem Handy oder Rechner', 'Admin-Rechte in Plush'],
      steps: [
        { h: 'Bot anlegen', p: ['Schreib in Telegram @BotFather an und schick ihm /newbot. Er fragt nach einem Namen und einem Benutzernamen, der auf „bot“ endet. Danach bekommst du einen Token, der etwa so aussieht: 123456:ABC….'] },
        { h: 'Token in Plush eintragen', p: ['In Plush auf Verbindungen, bei Telegram & Anrufe die Telegram-Karte öffnen, den Token eintragen und speichern. Dann „Chat über Telegram“ einschalten.'] },
        { h: 'Dich selbst verbinden', p: ['Unter „Person verbinden“ erzeugt Plush einen Befehl. Such in Telegram deinen Bot und schick ihm genau diese Nachricht. Der Befehl gilt nur kurz und nur einmal. Für jede weitere Person erzeugst du einen neuen.', 'Nur verbundene Personen können dem Bot schreiben, alle anderen weist er ab.'] },
        { h: 'Freigaben aufs Handy', p: ['In der Telegram-Karte unter „Freigaben aufs Handy“ dem Bot schreiben und „Chat finden“. Dann unter Einstellungen → Benachrichtigungen „Freigaben per Telegram“ einschalten. Ja und Nein kommen dann direkt in Telegram. In Gruppen kann jedes Mitglied freigeben.'] },
      ],
      test: 'Schick dem Bot eine kurze Nachricht oder eine Sprachnachricht. Der Agent antwortet im selben Chat. Die Sprachnachricht wird auf deinem Server in Text umgewandelt.',
      trouble: [
        'Plush zeigt „Konflikt“: Ein anderes Programm benutzt denselben Bot, meist ein zweites Plush, etwa lokal auf deinem Rechner. Stopp es oder gib ihm einen eigenen Bot.',
        'Der Befehl wird nicht angenommen: Er ist abgelaufen oder wurde schon benutzt. Einfach einen neuen erzeugen.',
      ],
    },
    en: {
      title: 'Talk to your agents on Telegram',
      teaser: 'Send tasks on Telegram, voice messages included, and handle approvals with one tap. All you need is your own bot.',
      time: 'about 5 minutes',
      cost: 'Free',
      need: ['Telegram on your phone or computer', 'Admin rights in Plush'],
      steps: [
        { h: 'Create a bot', p: ['Message @BotFather in Telegram and send /newbot. It asks for a name and a username ending in “bot”. Then you get a token that looks like 123456:ABC….'] },
        { h: 'Add the token in Plush', p: ['In Plush, open Connections, find the Telegram card under Telegram & calls, paste the token, and save. Then turn on “Chat via Telegram”.'] },
        { h: 'Connect yourself', p: ['Under “Connect a person”, Plush generates a command. Find your bot in Telegram and send it exactly that message. The command works only briefly and only once. Generate a new one for each person.', 'Only connected people can message the bot, everyone else is turned away.'] },
        { h: 'Approvals on your phone', p: ['In the Telegram card under “Approvals on your phone”, message the bot and click “Find chat”. Then turn on “Approvals via Telegram” under Settings → Notifications. Yes and no then come straight to Telegram. In groups, any member can approve.'] },
      ],
      test: 'Send the bot a short message or a voice message. The agent replies in the same chat. Voice messages are transcribed on your server.',
      trouble: [
        'Plush shows a conflict: another program is using the same bot, usually a second Plush, for example running locally on your computer. Stop it or give it its own bot.',
        'The command isn’t accepted: it expired or was already used. Just generate a new one.',
      ],
    },
  },
  {
    slug: 'connect-claude',
    color: 'teal',
    icon: 'link',
    de: {
      title: 'Plush in Claude benutzen',
      teaser: 'Sag in Claude „Frag in Plush …“ und Claude gibt deinen Agenten Aufträge, liest Gespräche und das Postfach. Geht in claude.ai und in Claude Code.',
      time: 'ca. 5 Minuten',
      cost: 'Kostenlos',
      need: ['Ein Claude-Konto', 'Für claude.ai: Plush auf einem Server mit eigener Adresse. Claude Code auf demselben Rechner geht auch mit localhost.'],
      steps: [
        { h: 'Adresse kopieren', p: ['In Plush unter Einstellungen → Claude verbinden steht deine Adresse. Sie endet auf /api/mcp. Kopier sie.'] },
        { h: 'In claude.ai, am Mac oder iPhone', p: ['In Claude unter Einstellungen → Konnektoren auf „Eigenen Konnektor hinzufügen“. Name Plush, die Adresse einfügen, hinzufügen und auf Verbinden tippen. Dann meldest du dich bei Plush an und erlaubst den Zugriff.'] },
        { h: 'Oder in Claude Code', p: ['Im Terminal diesen Befehl ausführen, mit deiner Adresse:'], cmd: ['claude mcp add --transport http teamwerk https://plush.deinefirma.de/api/mcp'] },
        { h: 'In Claude Code anmelden', p: ['Danach in Claude Code /mcp aufrufen, Plush auswählen und anmelden.'] },
      ],
      test: 'Schreib in einem neuen Chat: „Frag in Plush, welche Freigaben gerade offen sind.“ Claude handelt dabei als du. Was deine Agenten nur mit Freigabe tun dürfen, braucht auch dann deine Freigabe.',
      trouble: [
        'claude.ai findet Plush nicht: Die Adresse zeigt auf localhost. claude.ai braucht die Adresse deines Servers.',
        'Du willst den Zugriff wieder wegnehmen: Unter Einstellungen → Claude verbinden auf Trennen.',
      ],
    },
    en: {
      title: 'Use Plush inside Claude',
      teaser: 'Say “Ask Plush …” in Claude and it gives your agents tasks, reads conversations and the inbox. Works in claude.ai and in Claude Code.',
      time: 'about 5 minutes',
      cost: 'Free',
      need: ['A Claude account', 'For claude.ai: Plush on a server with its own address. Claude Code on the same machine also works with localhost.'],
      steps: [
        { h: 'Copy the address', p: ['In Plush, Settings → Connect Claude shows your address. It ends in /api/mcp. Copy it.'] },
        { h: 'In claude.ai, on Mac or iPhone', p: ['In Claude, go to Settings → Connectors and choose “Add custom connector”. Name it Plush, paste the address, add it, and tap Connect. Then sign in to Plush and allow access.'] },
        { h: 'Or in Claude Code', p: ['Run this in your terminal, with your address:'], cmd: ['claude mcp add --transport http teamwerk https://plush.yourcompany.com/api/mcp'] },
        { h: 'Sign in from Claude Code', p: ['Then run /mcp in Claude Code, pick Plush, and sign in.'] },
      ],
      test: 'In a new chat, write: “Ask Plush which approvals are open right now.” Claude acts as you. Anything your agents may only do with approval still needs your approval.',
      trouble: [
        'claude.ai can’t find Plush: the address points to localhost. claude.ai needs your server’s address.',
        'You want to revoke access: Settings → Connect Claude, then Disconnect.',
      ],
    },
  },
];

const en = lang === 'en';
const T = (e: Entry) => (en ? e.en : e.de);
/** Für /install: Titel der Anleitung in der aktuellen Sprache. */
export const guideTitle = (e: Entry) => T(e).title;

/** Schlichte Linien-Icons, 24er Raster */
const ICONS = {
  phone: <path d="M6.6 3.5h2.6l1.4 4-2 1.3a11 11 0 0 0 6.6 6.6l1.3-2 4 1.4v2.6a1.6 1.6 0 0 1-1.7 1.6A15.5 15.5 0 0 1 5 5.2 1.6 1.6 0 0 1 6.6 3.5Z" />,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  plug: <><path d="M9 3.5v4M15 3.5v4" /><path d="M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0v-3Z" /><path d="M12 16v4.5" /></>,
  send: <path d="m20.5 3.5-17 7 6.5 2.5 2.5 6.5 8-16Zm-10.5 9.5 4.5-4.5" />,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
};
const GIcon = ({ e }: { e: Entry }) => (
  <span className={`gd-ic tint-${e.color}`} aria-hidden="true">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{ICONS[e.icon]}</svg>
  </span>
);

/* ---------- Bewegung ----------
   Szenen oben: eine kleine Geschichte in Schritten (useTimeline), läuft nur sichtbar und in Ruhe (1,5 s pro Schritt,
   am Ende kurz stehen, dann von vorn). Schritte und Kästen blenden beim Scrollen ein (useReveal).
   Reduzierte Bewegung (System oder Plush „ruhig“): alles steht sofort da, die Szene zeigt ihr letztes Bild. */

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'calm';

function useTimeline(n: number, ref: RefObject<HTMLElement | null>, ms = 1500) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (calm()) { setStep(n); return; }
    let vis = false, timer = 0, cur = 0;
    const tick = () => { if (!vis) return; cur = cur >= n ? 0 : cur + 1; setStep(cur); timer = window.setTimeout(tick, cur === n ? ms * 2.6 : cur === 0 ? 700 : ms); };
    const io = new IntersectionObserver(([e]) => { const was = vis; vis = e.isIntersecting; if (vis && !was) timer = window.setTimeout(tick, 600); if (!vis) clearTimeout(timer); }, { threshold: 0.35 });
    if (ref.current) io.observe(ref.current);
    return () => { io.disconnect(); clearTimeout(timer); };
  }, [n, ms, ref]);
  return step;
}

function useReveal(ref: RefObject<HTMLElement | null>, dep: unknown) {
  useEffect(() => {
    const els = ref.current?.querySelectorAll<HTMLElement>('[data-reveal]') ?? [];
    if (calm() || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [ref, dep]);
}

const on = (s: number, i: number) => (s >= i ? ' on' : '');
const Check = () => <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Anruf: Handy klingelt, Ansage, Tastenfeld, die 1 wird gedrückt, freigegeben. */
function ScenePhone({ s }: { s: number }) {
  return (
    <div className="gs gs-phone">
      <div className="gs-card gs-call">
        <div className={`gs-ring${s < 3 ? ' ringing' : ''}`}><span /><span /><span />
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">{ICONS.phone}</svg></div>
        <div><b>Plush</b><small>{s < 3 ? (en ? 'Incoming call …' : 'Eingehender Anruf …') : (en ? 'Call · 0:24' : 'Anruf · 0:24')}</small></div>
      </div>
      <p className={`gs-say${on(s, 1)}`}>{en ? '“Lisa wants to send an email to FitPoint. Press 1 for yes.”' : '„Lisa möchte eine Mail an FitPoint senden. Drück die 1 für Ja.“'}</p>
      <div className={`gs-keys${on(s, 2)}`}>
        {[['1', en ? 'Yes' : 'Ja'], ['2', en ? 'No' : 'Nein'], ['3', en ? 'Repeat' : 'Nochmal']].map(([k, l]) => <span key={k} className={k === '1' && s >= 3 ? 'press' : ''}><b>{k}</b>{l}</span>)}
      </div>
      <p className={`gs-done${on(s, 4)}`}><Check />{en ? 'Approved, the email is out' : 'Freigegeben, die Mail ist raus'}</p>
    </div>
  );
}

/** Agenten-Mail: Postfach von Lisa, neue Mail kommt rein, Lisa schreibt einen Entwurf, Freigabe, gesendet. */
function SceneMail({ s }: { s: number }) {
  return (
    <div className="gs gs-mail">
      <div className="gs-card gs-inbox">
        <p className="gs-addr"><span className="gs-dotc" />{en ? 'lisa@agents.yourcompany.com' : 'lisa@agenten.deinefirma.de'}</p>
        <div className={`gs-row new${on(s, 1)}`}><i /><span><b>K. Weber</b>{en ? 'Quote for March?' : 'Angebot für März?'}</span><small>{en ? 'now' : 'jetzt'}</small></div>
        <div className="gs-row"><i className="read" /><span><b>Lieferant Nord</b>{en ? 'Invoice 1024' : 'Rechnung 1024'}</span><small>{en ? 'Mon' : 'Mo'}</small></div>
      </div>
      <div className={`gs-card gs-draft${on(s, 2)}`}>
        <p className="gs-meta">{en ? 'Lisa drafted a reply' : 'Lisa hat eine Antwort entworfen'}</p>
        <p className="gs-line">{en ? 'Hi Ms Weber, happy to send you a quote for March …' : 'Hallo Frau Weber, gern schicke ich Ihnen ein Angebot für März …'}</p>
        <div className="gs-btns"><span className="gs-btn">{en ? 'Edit' : 'Ändern'}</span><span className={`gs-btn dark${s >= 3 ? ' press' : ''}`}>{s >= 4 ? <><Check />{en ? 'Sent' : 'Gesendet'}</> : (en ? 'Approve' : 'Freigeben')}</span></div>
      </div>
    </div>
  );
}

/** Apps: Plush in der Mitte, vier Dienste verbinden sich nacheinander. */
function SceneApps({ s }: { s: number }) {
  const apps: [string, string, number, number][] = [['Gmail', 'gmail', 18, 22], [en ? 'Calendar' : 'Kalender', 'googlecalendar', 82, 22], ['Notion', 'notion', 18, 78], ['Slack', 'slack', 82, 78]];
  return (
    <div className="gs gs-apps">
      <svg className="gs-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {apps.map(([n, , x, y], i) => <line key={n} x1="50" y1="50" x2={x} y2={y} className={on(s, i + 1).trim()} />)}
      </svg>
      <span className="gs-hub"><img src="/app-icon.png" alt="" width={26} height={26} />Plush</span>
      {apps.map(([n, logo, x, y], i) => (
        <span key={n} className={`gs-app${on(s, i + 1)}`} style={{ left: `${x}%`, top: `${y}%` } as CSSProperties}>
          <img src={`/logos/${logo}.png`} alt="" width={18} height={18} onError={(ev) => { (ev.currentTarget as HTMLImageElement).style.display = 'none'; }} />{n}
          <em><Check /></em>
        </span>
      ))}
    </div>
  );
}

/** Telegram: Auftrag per Sprachnachricht, Bot antwortet mit Entwurf, Ja gedrückt, erledigt. */
function SceneTelegram({ s }: { s: number }) {
  const bars = [5, 9, 14, 8, 17, 22, 12, 19, 25, 15, 10, 20, 13, 7];
  return (
    <div className="gs gs-tg">
      <div className="gs-chat">
        <p className="gs-chat-h"><span className="gs-av" />Plush Bot<small>{en ? 'bot' : 'Bot'}</small></p>
        <div className={`gs-msg me${on(s, 1)}`}><span className="gs-play" /><span className="gs-wave">{bars.map((h, i) => <i key={i} style={{ height: h }} />)}</span><small>0:04</small></div>
        <div className={`gs-msg${on(s, 2)}`}>{en ? 'Cancellation for FitPoint is drafted. Send it?' : 'Kündigung an FitPoint ist fertig. Senden?'}
          <div className="gs-tgbtns"><span className={s >= 3 ? 'press' : ''}>✓ {en ? 'Yes' : 'Ja'}</span><span>✕ {en ? 'No' : 'Nein'}</span></div>
        </div>
        <div className={`gs-msg${on(s, 4)}`}><Check />{en ? 'Sent. I’ll let you know when they confirm.' : 'Gesendet. Ich sag dir, wenn sie bestätigen.'}</div>
      </div>
    </div>
  );
}

/** Claude: Frage wird getippt, Claude fragt Plush, Antwort kommt. */
function SceneClaude({ s }: { s: number }) {
  const q = en ? 'Ask Plush which approvals are open' : 'Frag in Plush, welche Freigaben offen sind';
  return (
    <div className="gs gs-claude">
      <div className="gs-card gs-input"><span className={`gs-type${on(s, 1)}`} style={{ '--n': q.length } as CSSProperties}>{q}</span><span className="gs-send" /></div>
      <p className={`gs-tool${on(s, 2)}`}><img src="/app-icon.png" alt="" width={16} height={16} />{en ? 'Plush · checked approvals' : 'Plush · Freigaben abgefragt'}</p>
      <div className={`gs-card gs-answer${on(s, 3)}`}>
        <p>{en ? 'Two approvals are waiting:' : 'Zwei Freigaben warten:'}</p>
        <ul><li>{en ? 'Lisa: reply to K. Weber' : 'Lisa: Antwort an K. Weber'}</li><li>{en ? 'Max: book dentist for Tuesday' : 'Max: Zahnarzt am Dienstag eintragen'}</li></ul>
      </div>
    </div>
  );
}

const SCENES: Record<string, { C: (p: { s: number }) => ReactNode; n: number }> = {
  'phone-calls': { C: ScenePhone, n: 4 }, 'agent-email': { C: SceneMail, n: 4 }, 'connect-apps': { C: SceneApps, n: 4 }, telegram: { C: SceneTelegram, n: 4 }, 'connect-claude': { C: SceneClaude, n: 3 },
};

function Cover({ e }: { e: Entry }) {
  const ref = useRef<HTMLDivElement>(null);
  const sc = SCENES[e.slug];
  const s = useTimeline(sc?.n ?? 0, ref);
  if (!sc) return null;
  return (
    <div ref={ref} className={`bp-cover gd-cover tint-${e.color}`} aria-hidden="true">
      <sc.C s={s} />
      <span className="gd-cover-note">{en ? 'Example' : 'Beispiel'}</span>
    </div>
  );
}

function useMeta(title: string, desc: string) {
  useEffect(() => {
    document.title = title;
    document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', desc);
  }, [title, desc]);
}

function Index() {
  const root = useRef<HTMLElement>(null);
  useReveal(root, 'index');
  useMeta(en ? 'Guides · Plush' : 'Anleitungen · Plush', en ? 'Step-by-step guides for phone calls, agent email, apps, Telegram, and Claude.' : 'Schritt für Schritt: Anrufe, Agenten-Mail, Apps, Telegram und Claude einrichten.');
  return (
    <section ref={root} className="band doc"><div className="frame doc-in gd">
      <p className="kicker">{en ? 'Guides' : 'Anleitungen'}</p>
      <h1>{en ? 'The trickier parts, step by step' : 'Die kniffligen Sachen, Schritt für Schritt'}</h1>
      <p className="lede">{en ? <>Plush runs without any of this. These are extras that need an account somewhere else. Not installed yet? Start with the <a href="/install">installation guide</a>.</> : <>Plush läuft auch ohne all das. Hier geht es um Extras, für die du ein Konto bei einem anderen Dienst brauchst. Noch nicht installiert? Dann fang mit der <a href="/install">Installation</a> an.</>}</p>
      <ul className="gd-list">
        {GUIDES.map((e, i) => { const g = T(e); return (
          <li key={e.slug} data-reveal style={{ '--d': `${i * 70}ms` } as CSSProperties}><a href={`/guides/${e.slug}`}>
            <GIcon e={e} />
            <span className="gd-li-text"><b>{g.title}</b><span>{g.teaser}</span><small>{g.time} · {g.cost.split(',')[0]}</small></span>
            <span className="gd-arrow" aria-hidden="true">→</span>
          </a></li>
        ); })}
      </ul>
    </div></section>
  );
}

const Para = ({ s }: { s: string }) => <p>{s}</p>;

function Article({ e }: { e: Entry }) {
  const g = T(e);
  useMeta(`${g.title} · Plush`, g.teaser);
  const others = GUIDES.filter((x) => x !== e);
  const root = useRef<HTMLElement>(null);
  useReveal(root, e.slug);
  return (
    <article ref={root} className="band doc"><div className="frame doc-in gd gd-post">
      <a className="blog-back" href="/guides">← {en ? 'All guides' : 'Alle Anleitungen'}</a>
      <div className="gd-head"><GIcon e={e} /><p className="kicker">{en ? 'Guide' : 'Anleitung'}</p></div>
      <h1>{g.title}</h1>
      <p className="lede">{g.teaser}</p>
      <Cover e={e} />

      <dl className="gd-facts" data-reveal>
        <div><dt>{en ? 'Time' : 'Dauer'}</dt><dd>{g.time}</dd></div>
        <div><dt>{en ? 'Cost' : 'Kosten'}</dt><dd>{g.cost}</dd></div>
        <div className="wide"><dt>{en ? 'You need' : 'Du brauchst'}</dt><dd><ul>{g.need.map((n) => <li key={n}>{n}</li>)}</ul></dd></div>
      </dl>

      <ol className="gd-steps">
        {g.steps.map((st, i) => (
          <li key={st.h} className="gd-step" data-reveal>
            <span className="gd-num" aria-hidden="true">{i + 1}</span>
            <div>
              <h2>{st.h}</h2>
              {st.p.map((p) => <Para key={p} s={p} />)}
              {st.cmd?.map((c) => <Cmd key={c}>{c}</Cmd>)}
            </div>
          </li>
        ))}
      </ol>

      <section className="gd-box ok" data-reveal>
        <h2>{en ? 'Try it' : 'Ausprobieren'}</h2>
        <p>{g.test}</p>
      </section>
      <section className="gd-box" data-reveal>
        <h2>{en ? 'If something doesn’t work' : 'Wenn es hakt'}</h2>
        <ul>{g.trouble.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="note">{en ? 'Still stuck? Use “Need help?” at the bottom right.' : 'Kommst du nicht weiter? Schreib uns über „Hilfe nötig?“ unten rechts.'}</p>
      </section>

      <nav className="gd-more" data-reveal aria-label={en ? 'More guides' : 'Weitere Anleitungen'}>
        <p>{en ? 'More guides' : 'Weitere Anleitungen'}</p>
        <div>{others.map((x) => <a key={x.slug} href={`/guides/${x.slug}`}><GIcon e={x} />{T(x).title}</a>)}</div>
      </nav>
    </div></article>
  );
}

/** /guides oder /guides/<slug>; unbekannter Slug zeigt die Übersicht. */
export function GuidesPage({ path }: { path: string }): ReactNode {
  const slug = path.replace(/^\/guides\/?/, '');
  const e = GUIDES.find((x) => x.slug === slug);
  return e ? <Article e={e} /> : <Index />;
}
