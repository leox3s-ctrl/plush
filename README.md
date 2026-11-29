# Plush

Ein Team aus KI-Agenten, das auf deinem Claude-Abo oder einem API-Key läuft.

## Starten

```bash
npm install
npm run dev
```

Danach im Browser: http://localhost:4321 (Startseite) bzw. http://localhost:4321/app (App)

`npm run dev` baut die Oberfläche und startet den Server. `npm start` startet nur den Server.

## Womit die Agenten laufen

Unter „KI-Anbieter“ wählst du eine von drei Möglichkeiten:

- **Claude-Abo auf diesem Rechner**: nutzt die Anmeldung von Claude Code. Nichts einzutragen.
- **Abo-Token für einen Server**: Token aus `claude setup-token`, gedacht für einen VPS.
- **Anthropic API-Key**: Abrechnung pro Token.

Schlüssel und Token liegen in `data/secrets.json` auf dem Rechner, auf dem der Server läuft.

## Aufbau

- `server/index.ts`: Schnittstellen, Live-Ereignisse, Zeitplaner für Daueraufträge, Webhooks
- `server/runtime.ts`: Agentenläufe über das Claude Agent SDK, Freigaben, Übergaben, Autopilot
- `server/store.ts`: Daten in `data/db.json`
- `server/groups.ts`: Gruppenchats: mehrere Agenten reden reihum in ihrer Rolle miteinander (Moderation, Kritik, Ideen …), @Name holt jemanden direkt dran
- `server/notify.ts`, `server/telegram.ts`: Telegram-Bot für Freigaben und für den Chat mit den Agenten (Long Polling, kein offener Port)
- `web/src`: Oberfläche (React). `web/index.html` ist die öffentliche Startseite unter `/` (`landing.tsx`), `web/app.html` die App unter `/app`

Jeder Agent hat einen eigenen Arbeitsordner unter `data/workspaces/`.

## Anmeldung

Login, Registrierung, Bestätigungsmail, erneut senden und Passwort zurücksetzen laufen über
Supabase Auth (`web/src/auth.ts`, `web/src/login.tsx`). Der Server prüft das Access-Token
(`server/auth.ts`) und lässt nur Adressen aus `TEAMWERK_ALLOWED_EMAILS` herein. Registrieren
kann sich jeder, Zugriff hat nur, wer auf der Liste steht.

Einrichten: `.env.example` nach `.env` kopieren und ausfüllen. In Supabase unter
Authentication → URL Configuration die Site URL setzen und `<deine-domain>/**` als Redirect URL
erlauben (lokal zusätzlich `http://localhost:4321/**`). Für echten Mailversand eigenes SMTP
hinterlegen, der eingebaute Versand von Supabase schafft nur wenige Mails pro Stunde.

Ohne die Variablen läuft Plush wie bisher ohne Anmeldung, dann aber nur auf `127.0.0.1`.

## Mitglieder

Auf der Seite „Mitglieder“ (Seitenleiste oben) lädt ein Admin weitere Menschen per E-Mail ein (`web/src/members.tsx`,
Endpunkte `/api/members` in `server/index.ts`). Plush verschickt keine Mail: der Einladungslink
(`/app?einladung=1`) landet in der Zwischenablage. Wer sich mit der eingeladenen Adresse registriert und sie
bestätigt, ist drin. Die Liste liegt in `data/db.json`.

- **Admin**: alles, dazu Mitglieder, Modelle, Verbindungen, Tresor, Freiraum und Einstellungen.
- **Mitglied**: Aufträge geben, Freigaben entscheiden, Wissen und Automationen pflegen.

Wer in `TEAMWERK_ALLOWED_EMAILS` steht, ist immer Admin und lässt sich nur dort entfernen. Die Rechte prüft
der Server; Log, Chat und Freigaben zeigen mit Anmeldung den Namen statt „Du“.

## Mehrere Teams (eigene Konten)

Auf dem Server läuft vorn das Gateway (`server/gateway.ts`, `npm run gateway`). Wer sich neu registriert und
noch in keinem Team ist, bekommt ein eigenes, leeres Team: einen eigenen Plush-Prozess mit eigenem
Datenordner (`/var/lib/teamwerk-teams/<kennung>`), eigenem Claude-Code-Ordner und eigenen Agenten-Rechnern.
Das Gateway prüft das Supabase-Token, sucht das Team (eigenes zuerst, dann Einladungen) und reicht die Anfrage
durch, auch Live-Updates und die Live-Ansicht. Webhooks und OAuth-Rückwege tragen die Team-Kennung vorn
(`server/tenant.ts`).

- Das **Haupt-Team** ist die bisherige Installation (`TEAMWERK_DATA`, Admins aus `TEAMWERK_ALLOWED_EMAILS`).
- **Weitere Teams** laufen nur mit eigenem API-Key oder eigenem Endpunkt, nie mit dem Claude-Abo oder der
  Anmeldung des Servers. Composio (`COMPOSIO_API_KEY`) teilen sie sich, mit getrennten Konten.
- `TEAMWERK_MAX_TEAMS` begrenzt die Zahl weiterer Teams (Dienst: 5), `TEAMWERK_OPEN_SIGNUP=0` schaltet die
  offene Registrierung ab (dann wie früher nur mit Einladung).
- **Lizenz** (`server/license.ts`): Mit `POLAR_ACCESS_TOKEN` und `POLAR_PRODUCT_ID` braucht jedes weitere Team nach der Testzeit
  (`TEAMWERK_LICENSE_TRIAL_DAYS`, Standard 0 Tage) eine einmalig gekaufte Lizenz (`TEAMWERK_LICENSE_PRICE_CENTS`,
  Anzeige, Standard 1000 = 10 €; der Betrag kommt vom Polar-Produkt). Gekauft wird in der App über Polar, der Stand steht in `teams.json`. Ohne Lizenz
  beantwortet das Gateway alles für das Team mit 402 und hält dessen Prozess an. Ohne Schlüssel ist das Lizenzsystem
  aus, das Haupt-Team braucht nie eine Lizenz. Ein Webhook ist nicht nötig.

## Google-Dienste per Google-Login

Gmail, Google Kalender, Google Drive und Gmail (Google-MCP) verbinden sich mit einem Klick: Google-Konto
wählen, Zugriff erlauben, fertig. Dafür hat Plush einen eigenen OAuth-Client bei Google. Ohne ihn
fällt Plush auf „eigene App eintragen“ zurück und der Gmail-Eintrag meldet, dass er fehlt.

- **Gmail** (`server/google.ts`) läuft über IMAP/SMTP mit XOAUTH2, also mit denselben Werkzeugen wie jedes
  andere Postfach (`server/mail.ts`): lesen, verschieben, Entwürfe, senden nach Freigabe.
- **Kalender, Drive, Gmail-MCP** laufen über Googles MCP-Server (`server/oauth.ts`) mit demselben Client.
- Refresh-Tokens liegen in `data/secrets.json` (`googleTokens` bzw. `connectorOAuth`), nie im Browser.
  Access-Tokens werden kurz vor Ablauf erneuert. „Entfernen“ widerruft den Zugriff bei Google.

### Einrichten in der Google Cloud Console (einmal pro Plush-Installation)

1. Auf [console.cloud.google.com](https://console.cloud.google.com) ein Projekt anlegen, z. B. „Plush“.
2. Unter „APIs & Dienste › Bibliothek“ aktivieren: Gmail API, Google Calendar API, Google Drive API.
   Meldet ein Dienst später „API not enabled“, steht in der Meldung, was noch fehlt.
3. „Google Auth Platform › Branding“: App-Name, Support-Adresse. „Zielgruppe“: Extern, Status „Testen“,
   eigene Google-Adressen als Testnutzer eintragen.
4. „Datenzugriff“: Bereiche hinzufügen: `https://mail.google.com/`, `openid`, `email`,
   `calendar.readonly`, `calendar.events`, `drive.readonly`, `drive.file`
   und für Gmail-MCP `gmail.readonly`, `gmail.compose`, `gmail.labels`.
5. „Clients › Client erstellen“, Typ **Webanwendung**. Autorisierte Weiterleitungs-URIs:
   - lokal: `http://localhost:4321/api/oauth/callback` (genau so, `127.0.0.1` ist für Google eine andere Adresse)
   - Server: `https://<deine-server-domain>/api/oauth/callback`
   - `https://teamwerk.vercel.app/api/oauth/callback` nur, falls `/api` dort einmal zum Server weitergeleitet
     wird. Heute hostet Vercel nur die Oberfläche, die Anmeldung muss auf der Adresse des Servers landen.
6. Client-ID und Secret auf dem Server als Umgebungsvariablen setzen und neu starten:
   `GOOGLE_CLIENT_ID=…` und `GOOGLE_CLIENT_SECRET=…` (lokal in `.env` oder beim Start, auf dem VPS in
   `/etc/teamwerk.env`). Das Secret gehört nie in die Oberfläche oder ins Repo.

Solange die beiden Werte fehlen, zeigt die App die Google-Kacheln als „Bald verfügbar“ und lässt sie im
Onboarding weg. Niemand im Team muss einen eigenen OAuth-Client anlegen. Der Hinweis auf die fehlenden
Variablen steht nur im Server-Log.

### Haken vor dem Livegang

- **Testmodus**: höchstens 100 eingetragene Testnutzer, alle sehen den Warnbildschirm „Google hat diese App
  nicht überprüft“. Refresh-Tokens laufen im Testmodus nach **7 Tagen** ab: Die Verbindung steht dann auf
  „Anmeldung“ und braucht einen Klick auf „Anmelden“.
- **Verifizierung**: `https://mail.google.com/`, `drive.readonly` und `gmail.readonly` sind bei Google
  *eingeschränkte* Bereiche. Für echte Kunden braucht die App die Verifizierung (Datenschutzerklärung,
  verifizierte Domain, Demo-Video) und zusätzlich ein jährliches Sicherheitsaudit (CASA) bei einem
  zugelassenen Prüfer. Das kostet Geld und dauert Wochen. Kalender ist nur *sensibel* (Verifizierung ohne Audit),
  `drive.file` ist unkritisch.
- **Breiter Gmail-Bereich**: IMAP/SMTP geht nur mit `https://mail.google.com/` (voller Zugriff, auch
  endgültiges Löschen; Plush-Agenten löschen trotzdem nichts). Google fragt bei der Prüfung nach dem
  engsten Bereich. Verlangen sie `gmail.modify` + `gmail.send`, muss `server/mail.ts` für Gmail auf die
  Gmail-API umgebaut werden. Am Audit ändert das nichts, auch diese Bereiche sind eingeschränkt.
- **Google Workspace**: Der Admin kann Drittanbieter-Apps oder IMAP sperren, dann scheitert die Anmeldung
  mit einer Meldung in Plush.

### Ohne eigenen Google-Client: Composio

Statt eines eigenen OAuth-Clients kann Plush Composio (composio.dev) nutzen. Composio hat eigene, geprüfte
Apps; Gmail, Google Kalender und Google Drive sind dann für alle im Team ein Klick: „Verbinden“,
Google-Konto wählen, fertig. Von Composio sehen die Nutzer nichts (`server/composio.ts`).

Mit dem Schlüssel erscheinen außerdem rund 50 weitere Dienste mit Ein-Klick-Anmeldung, etwa Outlook, Teams,
OneDrive, HubSpot, Salesforce, Instagram oder Google Tabellen (Einträge mit `auth: 'composio'` in
`server/catalog.ts`). Slack, Asana, Zoom und LinkedIn brauchen dann keine eigene App mehr. Ohne Schlüssel sind
diese Einträge ausgeblendet.

1. Auf [composio.dev](https://composio.dev) ein Konto anlegen und im Projekt einen API-Key erzeugen.
2. In `/etc/teamwerk.env` eintragen: `COMPOSIO_API_KEY=…`, dann `sudo systemctl restart teamwerk`.

- Ist `GOOGLE_CLIENT_ID` gesetzt, gewinnt der eigene Client. Composio greift nur ohne ihn.
- Der Key bleibt auf dem Server. Er geht nur als Header an Composio, nie in den Browser oder zu den Agenten.
- Composio erfährt keine Namen, nur eine zufällige Kennung dieser Installation. „Entfernen“ löscht das Konto
  bei Composio und widerruft den Zugriff beim Dienst.
- Werkzeugaufrufe laufen über die Freigaben von Plush wie bei jeder anderen Verbindung.
- **Datenschutz:** Mails, Termine, Dateien und alle anderen Zugriffe über Composio laufen in den USA. Für Kunden braucht es einen
  AVV mit Composio und eine abgesicherte Übermittlung in die USA.

Eigene MCP-Server, die den Token in einem anderen Header als `Authorization: Bearer` erwarten, trägst du
unter „Verbindungen › Eigene“ mit „Header für den Token“ ein (z. B. `x-api-key`).

## Befehle und eigener Rechner

**Befehle** (Werkzeug `shell`): Bash läuft in der Sandbox von Claude Code (macOS: Seatbelt, Linux: bubblewrap).
Ein Befehl liest und schreibt nur im eigenen Arbeitsordner, sieht weder `data/`, `auth.env` noch `~/.ssh` oder
`~/.claude` und bekommt keine Schlüssel aus der Umgebung. Fehlt die Sandbox, läuft kein Befehl, statt ungeschützt
zu laufen. Unter Linux deshalb vorher: `sudo apt install bubblewrap socat`.

**Eigener Rechner** (Werkzeug `computer`, ersetzt „Befehle“): Jeder Agent bekommt einen Docker-Container mit
Linux-Desktop, Chromium, Python und Node (`server/computer.ts`, Image aus `computer/`). Plush, die Schlüssel und
der Freiraum bleiben auf dem Host, im Container laufen nur die Werkzeuge (`shell`, `screenshot`, `click`, `type`,
`key`, `scroll`, `open_url`). Eingehängt ist nur der eigene Arbeitsordner. Der Container startet beim ersten Aufruf
und hält nach 10 Minuten ohne Aufruf an; das Löschen des Agenten entfernt ihn.

```bash
docker build -t teamwerk-computer computer/
```

**Live-Ansicht:** Der Tab „Bildschirm“ am Agenten zeigt seinen Rechner live (noVNC, `web/src/screen.tsx`). Standard
ist Zuschauen; mit „Eingreifen“ gehen Maus und Tastatur an den Rechner, etwa um dich selbst irgendwo anzumelden,
ohne dem Agenten ein Passwort zu geben. noVNC ist nur an 127.0.0.1 gebunden; die Oberfläche erreicht es über einen
WebSocket-Proxy hinter der Anmeldung (`server/vnc.ts`), der auch den Origin prüft. Ein Reverse Proxy davor muss
WebSockets durchreichen (`Upgrade`/`Connection`-Header). Solange jemand zuschaut, hält der Rechner nicht an.

Einstellbar per Umgebung: `TEAMWERK_COMPUTER_IDLE_MIN` (10), `TEAMWERK_COMPUTER_MEMORY` (1g),
`TEAMWERK_COMPUTER_CPUS` (1), `TEAMWERK_COMPUTER_IMAGE` (teamwerk-computer).

## Auf einem VPS betreiben

Mit Anmeldung (siehe oben) kann der Server mit `HOST=0.0.0.0` laufen, gehört aber trotzdem hinter
HTTPS (Reverse Proxy). Ohne Anmeldung verweigert er den Start auf einer anderen Adresse als localhost.

Vercel hostet nur die Oberfläche (`vercel.json`). Der Server braucht einen dauerhaft laufenden
Prozess mit Dateisystem und läuft deshalb nicht auf Vercel.

## Desktop-App (Mac)

Im Ordner `desktop/` liegt ein dünner Client (Tauri): Hauptfenster mit der App vom Server, Menüleiste mit offenen
Freigaben und schnellem Auftrag (`/app/tray`, `web/src/tray.tsx`), Mitteilungen bei neuen Anfragen. Details und Bauen:
`desktop/README.md`.
