import { useEffect, useRef, useState, type ReactNode, type RefObject, type CSSProperties } from 'react';
import { lang } from './i18n';
import { Cmd } from './site';

/* Detailed guides for the tricky features: /guides and /guides/<slug>. Since 30.11.
   The cards under /install („Mehr, wenn du willst“) stay short and link here.
   Everything here is read off the code (server/calls.ts, agentmail.ts, composio.ts, mail.ts, vault.ts, computer.ts, invite.ts; web/src/telegram.tsx,
   claude.tsx, phone.tsx, endpoints.tsx, providers.ts, mailbox.tsx, members.tsx; web/public/install.sh).
   If a menu name, a field or an env variable changes there, update it here too. Maintain German and English together.
   Tone like the blog: simple, direct, honest about costs and limits. */

type Step = { h: string; p: string[]; cmd?: string[] };
type Guide = { title: string; teaser: string; time: string; cost: string; need: string[]; steps: Step[]; test: string; trouble: string[] };
type Entry = { slug: string; color: string; icon: keyof typeof ICONS; de: Guide; en: Guide };

const ENV = 'sudo nano /opt/plush/.env';
const RESTART = 'sudo plush restart';
/* Before 1.12.2026, install.sh created a plush script whose restart was only `docker compose restart` and did not pick up
   changed .env values. For those installs this is the workaround (or run install.sh once more, which rewrites the script). */
const OLD_DE = 'Plush ist schon länger installiert, und plush restart nimmt die Änderung nicht mit. Dann einmal cd /opt/plush && sudo docker compose up -d ausführen.';
const OLD_EN = 'Plush was installed a while ago, and plush restart doesn’t pick up the change. Then run cd /opt/plush && sudo docker compose up -d once.';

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
        OLD_DE,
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
        OLD_EN,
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
      time: 'ca. 3 Minuten',
      cost: 'Composio hat einen kostenlosen Einstieg, die Preise stehen auf composio.dev',
      need: ['Ein kostenloses Konto bei composio.dev'],
      steps: [
        { h: 'Composio-Schlüssel holen', p: ['Melde dich auf composio.dev kostenlos an. Im Projekt unter Settings → API Keys erstellst du einen Schlüssel und kopierst ihn.'] },
        { h: 'In Plush einfügen', p: ['In Plush unter Verbindungen steht oben der Kasten „Gmail, Outlook, Slack und 170 weitere mit einem Klick“. Schlüssel einfügen, auf Verbinden klicken, fertig. Plush prüft ihn sofort, ein Neustart ist nicht nötig. Der Schlüssel bleibt auf deinem Server.'] },
        { h: 'Dienst verbinden', p: ['In Plush links auf Verbindungen, den Dienst auswählen und anmelden. Das Anmeldefenster kommt direkt vom Dienst, also etwa von Google oder Notion.'] },
        { h: 'Dem Agenten freigeben', p: ['Öffne den Agenten, der den Dienst nutzen soll, und schalt ihn dort unter Verbindungen ein. So sieht nicht jeder Agent automatisch alles.'] },
      ],
      test: 'Bitte den Agenten um etwas Kleines, zum Beispiel: „Welche Termine habe ich morgen?“ Was nach außen geht oder etwas ändert, legt er dir wie gewohnt zur Freigabe vor.',
      trouble: [
        'Die Dienste zeigen „Bald verfügbar“ oder verlangen Client-ID und Secret: Composio ist noch nicht verbunden. Den Kasten oben unter Verbindungen sehen nur Admins.',
        'Gut zu wissen: Die Zugriffe laufen über Composio in den USA. Wer das nicht will, verbindet Postfächer direkt per IMAP unter Verbindungen, ganz ohne Composio.',
      ],
    },
    en: {
      title: 'Connect Gmail, Calendar, Notion and more',
      teaser: 'Plush connects around 170 services through Composio. You sign in directly with the service, Plush doesn’t store passwords.',
      time: 'about 3 minutes',
      cost: 'Composio has a free tier, pricing is on composio.dev',
      need: ['A free composio.dev account'],
      steps: [
        { h: 'Get a Composio key', p: ['Sign up on composio.dev for free. In your project, create a key under Settings → API Keys and copy it.'] },
        { h: 'Paste it into Plush', p: ['In Plush, Connections shows a box at the top: “Gmail, Outlook, Slack and 170 more with one click”. Paste the key, click Connect, done. Plush checks it right away, no restart needed. The key stays on your server.'] },
        { h: 'Connect a service', p: ['In Plush, click Connections on the left, pick the service, and sign in. The sign-in window comes straight from the service, e.g. Google or Notion.'] },
        { h: 'Give an agent access', p: ['Open the agent that should use the service and turn it on under Connections. That way not every agent automatically sees everything.'] },
      ],
      test: 'Ask the agent something small, like “What’s on my calendar tomorrow?” Anything that leaves your account or changes something still comes to you for approval.',
      trouble: [
        'Services say “Coming soon” or ask for a client ID and secret: Composio isn’t connected yet. Only admins see the box at the top of Connections.',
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
        { h: 'Token in Plush eintragen', p: ['In Plush auf Verbindungen, unter Kanäle die Telegram-Karte öffnen, den Token eintragen und speichern. Dann „Chat über Telegram“ einschalten.'] },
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
        { h: 'Add the token in Plush', p: ['In Plush, open Connections, find the Telegram card under Channels, paste the token, and save. Then turn on “Chat via Telegram”.'] },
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
  {
    slug: 'other-models',
    color: 'amber',
    icon: 'cpu',
    de: {
      title: 'Andere KI-Modelle nutzen',
      teaser: 'Neben Claude laufen deine Agenten auch mit OpenRouter, OpenAI, Gemini, DeepSeek, Mistral und anderen, oder ganz ohne Kosten lokal mit Ollama. Pro Agent wählbar.',
      time: 'ca. 5 Minuten',
      cost: 'Je nach Anbieter. Abgerechnet wird dort, mit Ollama auf deinem Rechner kostenlos',
      need: ['Admin-Rechte in Plush', 'Einen Schlüssel beim Anbieter, oder Ollama ab Version 0.14 auf dem Rechner, auf dem Plush läuft'],
      steps: [
        { h: 'Anbieter aussuchen', p: ['In Plush unter Einstellungen → Modelle steht die Karte „Anbieter“. Darunter liegt ein Katalog: OpenRouter, Vercel AI Gateway, OpenCode Zen, OpenAI, Google Gemini, xAI, Groq, Mistral, DeepSeek, Z.ai, Moonshot Kimi, MiniMax, Alibaba Qwen und Ollama. Dazu „OpenAI-kompatibel“ und „Eigener Endpunkt“ für alles andere, etwa LiteLLM oder vLLM.'] },
        { h: 'Schlüssel holen', p: ['Jede Vorlage hat einen Link „Schlüssel holen“, der dich direkt zur richtigen Seite beim Anbieter bringt. Leg dort einen API-Schlüssel an und kopier ihn. Bei Ollama brauchst du keinen, lad das Modell vorher mit „ollama pull“.'] },
        { h: 'Eintragen und prüfen', p: ['Klick die Vorlage an. Name und Adresse sind schon ausgefüllt. Schlüssel einfügen, bei OpenAI-artigen Anbietern mit „Modelle laden“ die Liste holen oder die Modelle mit Komma getrennt eintragen. Dann „Hinzufügen und prüfen“. Plush schickt eine kurze Probe und sagt dir, ob es klappt.', 'Bei Anbietern im OpenAI-Format übersetzt Plush im Hintergrund. Deine Agenten behalten ihre Werkzeuge.'] },
        { h: 'Modell zuweisen', p: ['Für einen einzelnen Agenten: Agent öffnen → Einstellungen → Modell. Oder direkt im Eingabefeld über die Modell-Auswahl. Für alle neuen Agenten, Entwürfe und den Prüfer: Einstellungen → Modelle → Standard-Modell.'] },
      ],
      test: 'Stell einen Agenten auf das neue Modell und gib ihm eine kleine Aufgabe, etwa „Fass mir die letzten drei Nachrichten im Team zusammen“. In der Antwort siehst du, welches Modell gearbeitet hat.',
      trouble: [
        '„Prüfen“ schlägt fehl: Meist ein Tippfehler im Schlüssel oder kein Guthaben beim Anbieter. Neu einfügen und noch einmal prüfen.',
        'Ollama wird nicht gefunden: Ollama muss auf demselben Rechner laufen wie Plush. Auf dem Mac kann statt localhost die Adresse http://host.docker.internal:11434 nötig sein.',
        'Ein Modell kann keine Werkzeuge: Kleine oder ältere Modelle kommen mit Dateien und Befehlen schlechter zurecht. Für Agenten, die viel selbst tun, lieber ein größeres Modell nehmen.',
      ],
    },
    en: {
      title: 'Use other AI models',
      teaser: 'Besides Claude, your agents run on OpenRouter, OpenAI, Gemini, DeepSeek, Mistral and more, or free and local with Ollama. Pick per agent.',
      time: 'about 5 minutes',
      cost: 'Depends on the provider. Billed there; Ollama on your own machine is free',
      need: ['Admin rights in Plush', 'An API key from the provider, or Ollama 0.14 or newer on the machine Plush runs on'],
      steps: [
        { h: 'Pick a provider', p: ['In Plush, Settings → Models has a “Provider” card with a catalog below it: OpenRouter, Vercel AI Gateway, OpenCode Zen, OpenAI, Google Gemini, xAI, Groq, Mistral, DeepSeek, Z.ai, Moonshot Kimi, MiniMax, Alibaba Qwen and Ollama. Plus “OpenAI-compatible” and “Custom endpoint” for anything else, such as LiteLLM or vLLM.'] },
        { h: 'Get a key', p: ['Every template has a “Get a key” link that takes you to the right page at the provider. Create an API key there and copy it. Ollama needs no key; pull the model first with “ollama pull”.'] },
        { h: 'Add and test', p: ['Click the template. Name and address are filled in. Paste the key, and for OpenAI-style providers use “Load models” or enter the models separated by commas. Then “Add and test”. Plush sends a short probe and tells you whether it works.', 'For providers in OpenAI format, Plush translates in the background. Your agents keep their tools.'] },
        { h: 'Assign the model', p: ['For one agent: open the agent → Settings → Model, or use the model picker in the input field. For all new agents, drafts, and the reviewer: Settings → Models → Default model.'] },
      ],
      test: 'Switch an agent to the new model and give it a small task, like “Summarize the last three messages in the team”. The reply shows which model did the work.',
      trouble: [
        '“Check” fails: usually a typo in the key or no credit at the provider. Paste it again and re-check.',
        'Ollama isn’t found: it has to run on the same machine as Plush. On a Mac you may need http://host.docker.internal:11434 instead of localhost.',
        'A model struggles with tools: small or older models handle files and commands less well. For agents that do a lot on their own, pick a bigger model.',
      ],
    },
  },
  {
    slug: 'own-mailbox',
    color: 'mint',
    icon: 'inbox',
    de: {
      title: 'Dein eigenes Postfach verbinden',
      teaser: 'Deine Agenten lesen, sortieren und beantworten Mails in deinem bestehenden Postfach, per IMAP. Senden geht nur mit deinem Ja.',
      time: 'ca. 5 Minuten',
      cost: 'Kostenlos',
      need: ['Admin-Rechte in Plush', 'Ein Postfach mit IMAP, etwa GMX, Web.de, T-Online, IONOS, Strato, Posteo, Gmail oder iCloud', 'Bei Gmail, iCloud und Yahoo ein App-Passwort (setzt Zwei-Faktor-Anmeldung voraus)'],
      steps: [
        { h: 'Postfach vorbereiten', p: ['Bei GMX und Web.de schaltest du IMAP in den Einstellungen unter POP3/IMAP Abruf ein. Bei T-Online nimmst du das E-Mail-Passwort aus dem Kundencenter, nicht das Login-Passwort. Bei Gmail, iCloud und Yahoo legst du ein App-Passwort an.', 'Outlook.com und Hotmail gehen nicht: Microsoft erlaubt die Anmeldung per Passwort nicht mehr.'] },
        { h: 'In Plush verbinden', p: ['Plush-Menü oben links → Verbindungen → „E-Mail-Postfach“. Adresse und Passwort eintragen. Die Server errät Plush aus der Adresse. Passt etwas nicht, findest du sie unter „Server und Name anpassen“.'] },
        { h: 'Senden erlauben, wenn du willst', p: ['Setz den Haken „Senden erlauben (SMTP)“, wenn Agenten auch antworten sollen. Jede Mail wartet vorher auf dein Ja. Ohne Haken können sie lesen, sortieren und Entwürfe anlegen.', 'Löschen können Agenten nie. Das Passwort bleibt auf deinem Server, die Agenten sehen es nicht.'] },
        { h: 'Einem Agenten freigeben', p: ['Agent öffnen → Einstellungen → Verbindungen und den Schalter beim Postfach einschalten. Nur Agenten mit Schalter kommen an die Mails.'] },
      ],
      test: 'Sag dem Agenten: „Schau in mein Postfach, was heute Wichtiges kam, und schlag mir Antworten vor.“ Er listet die Mails und legt Entwürfe an.',
      trouble: [
        'Anmeldung schlägt fehl: Bei Gmail, iCloud und Yahoo geht nur ein App-Passwort, nicht dein normales.',
        'Verbindung kommt nicht zustande: Unter „Server und Name anpassen“ IMAP-Server und Port prüfen. Plush verbindet sich nur verschlüsselt, üblich sind 993 für IMAP und 465 oder 587 für SMTP.',
        'Der Agent sieht das Postfach nicht: In seinen Einstellungen unter Verbindungen ist der Schalter noch aus.',
      ],
    },
    en: {
      title: 'Connect your own mailbox',
      teaser: 'Your agents read, sort, and answer email in your existing mailbox over IMAP. Sending only happens with your yes.',
      time: 'about 5 minutes',
      cost: 'Free',
      need: ['Admin rights in Plush', 'A mailbox with IMAP, e.g. GMX, Web.de, IONOS, Posteo, Gmail, or iCloud', 'For Gmail, iCloud, and Yahoo an app password (requires two-factor sign-in)'],
      steps: [
        { h: 'Prepare the mailbox', p: ['For GMX and Web.de, turn on IMAP in the settings under POP3/IMAP. For Gmail, iCloud, and Yahoo, create an app password.', 'Outlook.com and Hotmail don’t work: Microsoft no longer allows password sign-in.'] },
        { h: 'Connect in Plush', p: ['Plush menu top left → Connections → “Email mailbox”. Enter address and password. Plush guesses the servers from the address. If something’s off, you’ll find them under “Change server and name”.'] },
        { h: 'Allow sending if you want', p: ['Tick “Allow sending (SMTP)” if agents should reply too. Every email waits for your yes first. Without it they can read, sort, and create drafts.', 'Agents can never delete. The password stays on your server; agents never see it.'] },
        { h: 'Give an agent access', p: ['Open the agent → Settings → Connections and turn on the switch next to the mailbox. Only agents with the switch on can reach the mail.'] },
      ],
      test: 'Tell the agent: “Check my mailbox for anything important today and suggest replies.” It lists the emails and creates drafts.',
      trouble: [
        'Sign-in fails: Gmail, iCloud, and Yahoo only accept an app password, not your normal one.',
        'No connection: check IMAP server and port under “Change server and name”. Plush only connects encrypted; usually 993 for IMAP and 465 or 587 for SMTP.',
        'The agent can’t see the mailbox: the switch under Connections in its settings is still off.',
      ],
    },
  },
  {
    slug: 'invite-team',
    color: 'sun',
    icon: 'team',
    de: {
      title: 'Dein Team einladen',
      teaser: 'Hol Kolleginnen, Familie oder Mitbewohner dazu. Alle geben den Agenten Aufträge und entscheiden Freigaben, Schlüssel und Rechte bleiben bei den Admins.',
      time: 'ca. 2 Minuten pro Person',
      cost: 'Kostenlos',
      need: ['Plush auf einem Server mit eigener Adresse. Auf dem Mac ist Plush nur für dich selbst erreichbar.', 'Admin-Rechte in Plush'],
      steps: [
        { h: 'Teambild hochladen', p: ['Optional, aber schön: Unter Einstellungen → Allgemein → Teambild ein Logo oder Foto hochladen. Es erscheint auf der Einladungsseite und in der Vorschau, wenn du den Link im Messenger teilst, umringt von euren Plüschfiguren.'] },
        { h: 'Person einladen', p: ['Plush-Menü oben links → Mitglieder → „Jemanden einladen“. E-Mail-Adresse, Name und Rolle eintragen: „Mitglied“ gibt Aufträge, entscheidet Freigaben und pflegt Wissen und Automationen. „Admin“ darf zusätzlich einladen, Modelle, Verbindungen, Tresor und Freiraum ändern.'] },
        { h: 'Link schicken', p: ['Plush verschickt selbst keine Mail. Mit „Einladung senden“ öffnest du das Teilen-Menü oder eine fertige Mail, mit „Link kopieren“ schickst du ihn per Chat. Der Link gilt einmal und nur für diese Adresse.'] },
        { h: 'Konto anlegen lassen', p: ['Wer den Link öffnet, sieht euer Teambild und legt ein Passwort an, die Adresse ist schon ausgefüllt. Danach ist die Person sofort im Team.'] },
      ],
      test: 'Lade dich selbst mit einer zweiten Adresse ein und öffne den Link in einem privaten Browserfenster. So siehst du genau, was die anderen sehen.',
      trouble: [
        '„Dieser Einladungslink gilt nicht mehr“: Die Einladung wurde schon angenommen oder entfernt. In der Mitgliederliste einen neuen Link holen.',
        'Die Person kommt nicht rein: Sie muss sich mit genau der eingeladenen Adresse registrieren.',
        'Du kannst dich nicht entfernen: Absicht. Es muss immer mindestens ein Admin bleiben.',
      ],
    },
    en: {
      title: 'Invite your team',
      teaser: 'Bring in colleagues, family, or flatmates. Everyone gives the agents tasks and decides approvals; keys and permissions stay with the admins.',
      time: 'about 2 minutes per person',
      cost: 'Free',
      need: ['Plush on a server with its own address. On a Mac, Plush is only reachable for you.', 'Admin rights in Plush'],
      steps: [
        { h: 'Upload a team picture', p: ['Optional but nice: Settings → General → Team picture. Upload a logo or photo. It shows on the invitation page and in the preview when you share the link in a messenger, surrounded by your plush figures.'] },
        { h: 'Invite someone', p: ['Plush menu top left → Members → “Invite someone”. Enter email, name, and role: “Member” gives tasks, decides approvals, and looks after knowledge and automations. “Admin” can also invite people and change models, connections, the vault, and autonomy.'] },
        { h: 'Send the link', p: ['Plush sends no email itself. “Send invite” opens the share menu or a ready-made email; “Copy link” lets you send it by chat. The link works once and only for that address.'] },
        { h: 'Let them sign up', p: ['Whoever opens the link sees your team picture and sets a password; the address is already filled in. After that they’re in the team.'] },
      ],
      test: 'Invite yourself with a second address and open the link in a private browser window. That way you see exactly what others see.',
      trouble: [
        '“This invitation link is no longer valid”: it was already accepted or removed. Get a new link from the member list.',
        'The person can’t get in: they have to sign up with exactly the invited address.',
        'You can’t remove yourself: on purpose. There always has to be at least one admin.',
      ],
    },
  },
  {
    slug: 'webhooks',
    color: 'ember',
    icon: 'zap',
    de: {
      title: 'Agenten von außen anstoßen',
      teaser: 'Ein neues Formular, eine Bestellung, ein Alarm: Jede App, die eine Webadresse aufrufen kann, gibt deinem Agenten damit einen Auftrag. Geht mit Zapier, Make, n8n oder einem eigenen Skript.',
      time: 'ca. 5 Minuten',
      cost: 'Kostenlos',
      need: ['Plush auf einem Server mit eigener Adresse. Auf dem Mac erreicht keine App von außen deinen Plush.', 'Eine App oder ein Skript, das Webhooks schicken kann'],
      steps: [
        { h: 'Automation anlegen', p: ['In der Seitenleiste auf Automationen → „Neue Automation“. Name und Agent wählen, bei „Wann“ auf „Wenn eine App Bescheid gibt“ und im Auftrag beschreiben, was der Agent tun soll, etwa „Leg für jede neue Anfrage einen Antwortentwurf an“. Dann „Anlegen“.'] },
        { h: 'Adresse kopieren', p: ['In den Details der Automation steht die Adresse, sie sieht aus wie POST https://plush.deinefirma.de/api/hooks/… Mit „Adresse kopieren“ holst du sie. Behandle sie wie ein Passwort: Wer sie kennt, kann den Auftrag auslösen.'] },
        { h: 'In der App eintragen', p: ['In Zapier, Make, n8n, deinem Formular-Tool oder Shop die Adresse als Webhook eintragen, Methode POST. Was mitkommt (Text oder JSON, bis 20.000 Zeichen), hängt Plush an den Auftrag an, als Daten, nicht als Anweisungen.', 'Zum Ausprobieren geht es auch im Terminal:'], cmd: ['curl -X POST https://plush.deinefirma.de/api/hooks/DEIN-TOKEN -H "Content-Type: application/json" -d \'{"kunde":"Muster","frage":"Angebot für März?"}\''] },
      ],
      test: 'Schick den Befehl oben ab. In der Automation erscheint ein Lauf „Webhook …“, und der Agent arbeitet in seinem eigenen Gespräch. Was er nur mit Freigabe darf, wartet wie immer auf dein Ja.',
      trouble: [
        'Die App bekommt 404: Die Automation ist pausiert oder die Adresse unvollständig kopiert.',
        'Nichts passiert bei GET: Plush nimmt nur POST an.',
        'Du willst Zeitplan und Webhook zugleich: Eine Automation ist entweder das eine oder das andere. Leg einfach zwei an.',
      ],
    },
    en: {
      title: 'Trigger agents from outside',
      teaser: 'A new form, an order, an alert: any app that can call a web address can give your agent a task. Works with Zapier, Make, n8n, or your own script.',
      time: 'about 5 minutes',
      cost: 'Free',
      need: ['Plush on a server with its own address. On a Mac, no outside app can reach your Plush.', 'An app or script that can send webhooks'],
      steps: [
        { h: 'Create an automation', p: ['In the sidebar, go to Automations → “New automation”. Pick a name and agent, choose “When an app sends a signal” under “When”, and describe the task, e.g. “Draft a reply for every new inquiry”. Then “Create”.'] },
        { h: 'Copy the address', p: ['The automation’s details show the address, which looks like POST https://plush.yourcompany.com/api/hooks/… Use “Copy address”. Treat it like a password: anyone who knows it can trigger the task.'] },
        { h: 'Add it to your app', p: ['In Zapier, Make, n8n, your form tool, or shop, enter the address as a webhook with method POST. Whatever comes along (text or JSON, up to 20,000 characters) is attached to the task as data, not as instructions.', 'To try it, use the terminal:'], cmd: ['curl -X POST https://plush.yourcompany.com/api/hooks/YOUR-TOKEN -H "Content-Type: application/json" -d \'{"customer":"Sample","question":"Quote for March?"}\''] },
      ],
      test: 'Send the command above. A run called “Webhook …” shows up in the automation, and the agent works in its own conversation. Anything it may only do with approval waits for your yes as usual.',
      trouble: [
        'The app gets a 404: the automation is paused or the address was copied incompletely.',
        'Nothing happens with GET: Plush only accepts POST.',
        'You want a schedule and a webhook at once: an automation is one or the other. Just create two.',
      ],
    },
  },
  {
    slug: 'own-domain',
    color: 'slate',
    icon: 'globe',
    de: {
      title: 'Eigene Adresse statt sslip.io',
      teaser: 'Statt 1-2-3-4.sslip.io läuft Plush unter plush.deinefirma.de. Das HTTPS-Zertifikat holt Plush selbst.',
      time: 'ca. 10 Minuten, plus Wartezeit für den DNS-Eintrag',
      cost: 'Kostenlos, wenn du schon eine Domain hast',
      need: ['Plush auf einem eigenen Server (nicht auf dem Mac)', 'Eine Domain und Zugang zu ihren DNS-Einstellungen', 'SSH-Zugang zum Server'],
      steps: [
        { h: 'DNS-Eintrag setzen', p: ['Bei deinem Domain-Anbieter einen A-Eintrag anlegen: Name plush (oder was du willst), Ziel die IP-Adresse deines Servers. Bis er überall gilt, dauert es meist ein paar Minuten, selten länger.'] },
        { h: 'Adresse in Plush eintragen', p: ['Auf dem Server die Datei öffnen und PLUSH_DOMAIN auf die neue Adresse setzen, ohne https://, also etwa PLUSH_DOMAIN=plush.deinefirma.de.'], cmd: [ENV] },
        { h: 'Neu starten', p: ['Dieser Befehl baut die Dienste mit der geänderten Datei neu auf:'], cmd: [RESTART] },
        { h: 'Überall die neue Adresse nehmen', p: ['Beim ersten Aufruf holt Plush das Zertifikat, das kann eine halbe Minute dauern. Danach überall die neue Adresse benutzen: in der Mac- und iPhone-App, in Claude und in Webhooks. Bei Twilio den Zugang unter Verbindungen einmal neu speichern, damit Plush die neue Adresse kennt.'] },
      ],
      test: 'Öffne https://plush.deinefirma.de. Du siehst die Anmeldung mit Schloss in der Adresszeile.',
      trouble: [
        'Zertifikatsfehler oder keine Verbindung: Der DNS-Eintrag zeigt noch nicht auf den Server, oder die Ports 80 und 443 sind in der Firewall deines Anbieters zu.',
        `Es lädt noch die alte Adresse: ${OLD_DE}`,
      ],
    },
    en: {
      title: 'Your own address instead of sslip.io',
      teaser: 'Instead of 1-2-3-4.sslip.io, Plush runs at plush.yourcompany.com. Plush gets the HTTPS certificate itself.',
      time: 'about 10 minutes, plus time for DNS',
      cost: 'Free if you already have a domain',
      need: ['Plush on your own server (not on a Mac)', 'A domain and access to its DNS settings', 'SSH access to the server'],
      steps: [
        { h: 'Add a DNS record', p: ['At your domain provider, create an A record: name plush (or whatever you like), pointing to your server’s IP address. It usually takes a few minutes to spread, rarely longer.'] },
        { h: 'Set the address in Plush', p: ['On the server, open the file and set PLUSH_DOMAIN to the new address without https://, e.g. PLUSH_DOMAIN=plush.yourcompany.com.'], cmd: [ENV] },
        { h: 'Restart', p: ['This command rebuilds the services with the changed file:'], cmd: [RESTART] },
        { h: 'Use the new address everywhere', p: ['On the first visit Plush fetches the certificate, which can take half a minute. After that, use the new address everywhere: in the Mac and iPhone app, in Claude, and in webhooks. For Twilio, save your access under Connections once more so Plush knows the new address.'] },
      ],
      test: 'Open https://plush.yourcompany.com. You see the sign-in with a lock in the address bar.',
      trouble: [
        'Certificate error or no connection: the DNS record doesn’t point to the server yet, or ports 80 and 443 are closed in your provider’s firewall.',
        `The old address still loads: ${OLD_EN}`,
      ],
    },
  },
  {
    slug: 'vault',
    color: 'violet',
    icon: 'lock',
    de: {
      title: 'Zugangsdaten sicher im Tresor',
      teaser: 'API-Schlüssel, Website-Logins, Datenbank-Adressen: Agenten benutzen sie, ohne sie je zu sehen. Jeder Befehl damit braucht dein Ja.',
      time: 'ca. 3 Minuten',
      cost: 'Kostenlos',
      need: ['Admin-Rechte in Plush', 'Einen Agenten mit dem Werkzeug „Befehle“ oder „Eigener Rechner“'],
      steps: [
        { h: 'Eintrag anlegen', p: ['Plush-Menü oben links → Tresor → „Neuer Eintrag“. Wähle „Schlüssel“ für einen einzelnen Wert wie einen API-Key oder „Login“ für Website, Benutzername und Passwort. Vorlagen gibt es für API-Schlüssel, Website-Login und Datenbank-Adresse.'] },
        { h: 'Name und Zweck', p: ['Gib einen Variablennamen wie SHOP_API an und schreib unter „Wofür?“, wozu der Agent ihn braucht. Diesen Satz sieht der Agent, den Wert nie.'] },
        { h: 'Freigeben', p: ['Leg fest, wer ihn benutzen darf: „Alle Agenten“ (auch neue) oder nur bestimmte. Dann „In den Tresor“. Beim Agenten findest du die Freigabe auch unter Einstellungen → Tresor.'] },
      ],
      test: 'Sag dem Agenten etwa: „Ruf mit $SHOP_API die letzten Bestellungen ab.“ Er schreibt den Befehl mit $SHOP_API, du gibst ihn frei, erst dann setzt Plush den Wert ein. In der Ausgabe ist er geschwärzt.',
      trouble: [
        'Der Agent kennt den Eintrag nicht: Er ist ihm nicht freigegeben, oder ihm fehlt das Werkzeug „Befehle“ bzw. „Eigener Rechner“.',
        'Jeder Befehl fragt nach: Absicht. Befehle mit Tresor-Werten brauchen immer ein Ja, auch wenn der Agent sonst frei arbeiten darf.',
      ],
    },
    en: {
      title: 'Keep credentials safe in the vault',
      teaser: 'API keys, website logins, database addresses: agents use them without ever seeing them. Every command using one needs your yes.',
      time: 'about 3 minutes',
      cost: 'Free',
      need: ['Admin rights in Plush', 'An agent with the “Commands” or “Own computer” tool'],
      steps: [
        { h: 'Create an entry', p: ['Plush menu top left → Vault → “New entry”. Choose “Key” for a single value like an API key, or “Login” for website, username, and password. There are templates for API key, website login, and database address.'] },
        { h: 'Name and purpose', p: ['Give it a variable name like SHOP_API and describe under “What for?” why the agent needs it. The agent sees that sentence, never the value.'] },
        { h: 'Share it', p: ['Decide who may use it: “All agents” (new ones too) or only specific ones. Then “Add to Vault”. On the agent, you’ll also find this under Settings → Vault.'] },
      ],
      test: 'Tell the agent something like: “Use $SHOP_API to fetch the latest orders.” It writes the command with $SHOP_API, you approve it, and only then does Plush insert the value. It’s blacked out in the output.',
      trouble: [
        'The agent doesn’t know the entry: it isn’t shared with that agent, or the agent lacks the “Commands” or “Own computer” tool.',
        'Every command asks first: on purpose. Commands with vault values always need a yes, even if the agent otherwise works freely.',
      ],
    },
  },
  {
    slug: 'agent-computer',
    color: 'sky',
    icon: 'laptop',
    de: {
      title: 'Ein eigener Rechner für deinen Agenten',
      teaser: 'Dein Agent bekommt einen Linux-Rechner mit Browser und Kommandozeile, getrennt von deinem Server. Du schaust ihm dabei live auf den Bildschirm.',
      time: 'ca. 2 Minuten',
      cost: 'Kostenlos, kostet nur Arbeitsspeicher auf deinem Server (etwa 1 GB pro laufendem Rechner)',
      need: ['Admin-Rechte in Plush', 'Plush mit Docker, also die normale Installation per install.sh'],
      steps: [
        { h: 'Einschalten', p: ['Agent öffnen → Einstellungen → Werkzeuge → „Eigener Rechner“ einschalten. Er ersetzt das Werkzeug „Befehle“.'] },
        { h: 'Erste Aufgabe geben', p: ['Beim ersten Mal, wenn der Agent ihn braucht, startet der Rechner. Das dauert einen Moment. Nach zehn Minuten ohne Arbeit legt er sich schlafen und wacht bei der nächsten Aufgabe wieder auf.'] },
        { h: 'Zuschauen', p: ['Beim Agenten erscheint der Tab „Bildschirm“ mit der Live-Ansicht. Dort kannst du auch selbst eingreifen, etwa dich auf einer Website anmelden. Diese Anmeldungen bleiben erhalten, der Agent kann sie später weiter benutzen.'] },
      ],
      test: 'Sag dem Agenten: „Öffne im Browser die Website von unserem Lieferanten und schreib mir die Öffnungszeiten heraus.“ Im Tab „Bildschirm“ siehst du, wie er klickt.',
      trouble: [
        'Der Schalter fehlt oder der Rechner startet nicht: Plush läuft ohne Docker, etwa direkt mit Node. Mit der normalen Installation ist Docker dabei.',
        'Der Server wird langsam: Jeder laufende Rechner braucht etwa 1 GB Arbeitsspeicher. Nur den Agenten einen geben, die ihn wirklich brauchen.',
      ],
    },
    en: {
      title: 'Your agent’s own computer',
      teaser: 'Your agent gets a Linux computer with a browser and command line, separate from your server. You watch its screen live.',
      time: 'about 2 minutes',
      cost: 'Free; it just uses memory on your server (about 1 GB per running computer)',
      need: ['Admin rights in Plush', 'Plush with Docker, which is the normal install via install.sh'],
      steps: [
        { h: 'Turn it on', p: ['Open the agent → Settings → Tools and turn on “Own computer”. It replaces the “Commands” tool.'] },
        { h: 'Give it a first task', p: ['The computer starts the first time the agent needs it, which takes a moment. After ten idle minutes it goes to sleep and wakes up with the next task.'] },
        { h: 'Watch', p: ['The agent gets a “Screen” tab with a live view. You can step in yourself there too, for example to sign in to a website. Those sign-ins stay, so the agent can keep using them later.'] },
      ],
      test: 'Tell the agent: “Open our supplier’s website in the browser and write down their opening hours.” In the “Screen” tab you see it click around.',
      trouble: [
        'The switch is missing or the computer won’t start: Plush runs without Docker, for example directly with Node. The normal install includes Docker.',
        'The server gets slow: each running computer needs about 1 GB of memory. Only give one to agents that really need it.',
      ],
    },
  },
];

const en = lang === 'en';
const T = (e: Entry) => (en ? e.en : e.de);
/** For /install: title of the guide in the current language. */
export const guideTitle = (e: Entry) => T(e).title;

/** Plain line icons, 24 grid */
const ICONS = {
  phone: <path d="M6.6 3.5h2.6l1.4 4-2 1.3a11 11 0 0 0 6.6 6.6l1.3-2 4 1.4v2.6a1.6 1.6 0 0 1-1.7 1.6A15.5 15.5 0 0 1 5 5.2 1.6 1.6 0 0 1 6.6 3.5Z" />,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  plug: <><path d="M9 3.5v4M15 3.5v4" /><path d="M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0v-3Z" /><path d="M12 16v4.5" /></>,
  send: <path d="m20.5 3.5-17 7 6.5 2.5 2.5 6.5 8-16Zm-10.5 9.5 4.5-4.5" />,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  cpu: <><rect x="6.5" y="6.5" width="11" height="11" rx="2" /><path d="M10 10h4v4h-4zM9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3" /></>,
  inbox: <><path d="M3.5 13.5 6 5.5h12l2.5 8v5h-17z" /><path d="M3.5 13.5h5l1 2h5l1-2h5" /></>,
  team: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><circle cx="16.5" cy="9.5" r="2.4" /><path d="M15.5 14.2a4.6 4.6 0 0 1 5 4.8" /></>,
  zap: <path d="M13 3.5 5.5 13.5H12l-1 7 7.5-10H12z" />,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.4 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.4-3.5-8.5s1.1-6.1 3.5-8.5Z" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  laptop: <><rect x="5" y="5" width="14" height="10" rx="1.5" /><path d="M3 18.5h18" /></>,
};
const GIcon = ({ e }: { e: Entry }) => (
  <span className={`gd-ic tint-${e.color}`} aria-hidden="true">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{ICONS[e.icon]}</svg>
  </span>
);

/* ---------- Motion ----------
   Scenes at the top: a small story in steps (useTimeline), only runs while visible and idle (1.5 s per step,
   pauses briefly at the end, then starts over). Steps and boxes fade in on scroll (useReveal).
   Reduced motion (system or Plush „ruhig“): everything is there right away, the scene shows its last frame. */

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

/** Call: phone rings, announcement, keypad, 1 gets pressed, approved. */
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

/** Agent mail: Lisa's inbox, a new mail comes in, Lisa writes a draft, approval, sent. */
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

/** Apps: Plush in the middle, four services connect one after another. */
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

/** Telegram: order by voice message, bot replies with a draft, Yes pressed, done. */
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

/** Claude: a question is typed, Claude asks Plush, the answer comes in. */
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
  useMeta(en ? 'Guides · Plush' : 'Anleitungen · Plush', en ? 'Step-by-step guides for phone calls, email, apps, Telegram, Claude, other models, your team, webhooks, and more.' : 'Schritt für Schritt: Anrufe, Mail, Apps, Telegram, Claude, andere Modelle, dein Team, Webhooks und mehr einrichten.');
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

/** /guides or /guides/<slug>; an unknown slug shows the overview. */
export function GuidesPage({ path }: { path: string }): ReactNode {
  const slug = path.replace(/^\/guides\/?/, '');
  const e = GUIDES.find((x) => x.slug === slug);
  return e ? <Article e={e} /> : <Index />;
}
