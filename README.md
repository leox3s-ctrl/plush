# Teamwerk

Ein Team aus KI-Agenten, das auf deinem Claude-Abo oder einem API-Key läuft.

## Starten

```bash
npm install
npm run dev
```

Danach im Browser: http://localhost:4321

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
- `web/src`: Oberfläche (React)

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

Ohne die Variablen läuft Teamwerk wie bisher ohne Anmeldung, dann aber nur auf `127.0.0.1`.

## Mitglieder

Auf der Seite „Mitglieder“ (Seitenleiste oben) lädt ein Admin weitere Menschen per E-Mail ein (`web/src/members.tsx`,
Endpunkte `/api/members` in `server/index.ts`). Teamwerk verschickt keine Mail: der Einladungslink
(`/?einladung=1`) landet in der Zwischenablage. Wer sich mit der eingeladenen Adresse registriert und sie
bestätigt, ist drin. Die Liste liegt in `data/db.json`.

- **Admin**: alles, dazu Mitglieder, Modelle, Verbindungen, Tresor, Freiraum und Einstellungen.
- **Mitglied**: Aufträge geben, Freigaben entscheiden, Wissen und Automationen pflegen.

Wer in `TEAMWERK_ALLOWED_EMAILS` steht, ist immer Admin und lässt sich nur dort entfernen. Die Rechte prüft
der Server; Log, Chat und Freigaben zeigen mit Anmeldung den Namen statt „Du“.

## Auf einem VPS betreiben

Mit Anmeldung (siehe oben) kann der Server mit `HOST=0.0.0.0` laufen, gehört aber trotzdem hinter
HTTPS (Reverse Proxy). Ohne Anmeldung verweigert er den Start auf einer anderen Adresse als localhost.

Vercel hostet nur die Oberfläche (`vercel.json`). Der Server braucht einen dauerhaft laufenden
Prozess mit Dateisystem und läuft deshalb nicht auf Vercel.
