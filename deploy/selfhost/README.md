# Plush selbst hosten

Plush ist Open Source (AGPL-3.0). Wer es nutzt, betreibt es selbst: auf einem eigenen Server (Ubuntu/Debian) oder auf dem Mac
mit Docker Desktop. Es gibt nichts zu kaufen und keinen Schlüssel, jede Installation bekommt alle Updates.
Die Anleitung steht auf https://useplush.com/install (`web/src/site.tsx`).

## Bausteine

| Teil | Wo |
|---|---|
| Install-Skript (`curl -fsSL https://useplush.com/install.sh \| sudo bash`) | `web/public/install.sh`, liegt nach dem Vercel-Build unter useplush.com |
| App-Image `ghcr.io/useplush/plush` | `Dockerfile`, gebaut von `.github/workflows/images.yml` |
| Rechner-Image `ghcr.io/useplush/plush-computer` | `computer/Dockerfile`, derselbe Workflow |
| Start im Container | `deploy/selfhost/entrypoint.sh` (startet `dist/index.js`) |
| Gebündelter Server | esbuild im `Dockerfile`: `server/` + `scripts/passwort.ts` → `dist/*.js`, minifiziert, ohne Kommentare und Tests |
| Eigene Konten | `server/selfhost.ts` (an mit `TEAMWERK_SELFHOST=1`, im Image voreingestellt) |
| Hinweis „Neue Version verfügbar“ | `server/update.ts` liest jede Stunde das Label `org.opencontainers.image.revision` von `:latest` auf ghcr.io und vergleicht es mit `PLUSH_VERSION`; Leiste für Admins in `web/src/update.tsx`. Abschalten: `PLUSH_UPDATE_CHECK=0` |
| Update per Klick | `startUpdate()` in `server/update.ts`: findet den eigenen Container über die Compose-Labels (Projekt/Dienst `plush`, Ordner der Anlage), lädt das neue Image, startet daraus den Hilfs-Container `plush-updater` mit `docker compose up -d plush`. Geht nur bei Installation per install.sh |
| Passwort zurücksetzen | `scripts/passwort.ts`: `plush passwort name@firma.de` bzw. `docker compose exec plush npm run passwort -- name@firma.de` |

## Wie es läuft

- **Anmeldung:** Konten in `<Daten>/accounts.json` (scrypt), Sitzung als eigenes JWT (30 Tage). Das erste Konto wird Admin,
  danach kommt nur rein, wer unter „Mitglieder“ eingeladen ist. Kein Mailversand.
- **Passwort vergessen:** Ohne Mailversand setzt der Betreiber auf dem Server ein neues Passwort:
  `docker compose exec plush npm run passwort -- name@firma.de` (oder kurz `plush passwort name@firma.de`).
  Das Skript gibt ein Zufallspasswort aus und meldet alle Geräte dieses Kontos ab.
- **Claude:** Auf eigenen Servern ist das Claude-Abo erlaubt (`claude setup-token`), weil jeder sein eigenes nutzt.
  Auf dem gemeinsamen Server (Gateway, weitere Teams) bleibt es beim API-Key (`server/tenant.ts`).
- **Agenten-Rechner:** Plush startet sie über den Docker-Socket als Geschwister-Container. Deshalb liegt der Datenordner
  im Container unter demselben Pfad wie auf dem Host, und Plush läuft auf Linux im Host-Netz (die Live-Ansicht verbindet sich
  auf 127.0.0.1). Auf dem Mac: `TEAMWERK_VNC_HOST=host.docker.internal`.
- **Sandbox:** Der Container läuft `privileged`, damit bubblewrap die Befehle der Agenten einsperren kann.

## Optional

- **Agenten-Mail:** eigenes Resend-Konto, Werte `RESEND_API_KEY`, `AGENT_MAIL_DOMAIN`, `RESEND_WEBHOOK_SECRET` in `/opt/plush/.env`
  (install.sh legt sie leer an und reicht sie an Plush durch). Ohne alle drei bleibt sie aus. Nichts läuft über unser Resend.
- **Anrufe:** eigenes Twilio-Konto, eingetragen in Plush selbst (Einstellungen, „Bei Freigaben anrufen“). Nur auf einem Server, nicht auf localhost.
- **Apps:** eigener `COMPOSIO_API_KEY`.

## Einmalig einzurichten

1. Nach dem ersten Lauf von `images.yml`: beide Pakete auf GitHub unter Packages → Package settings → „Public“.

## Lokal testen

```bash
docker build -t plush:test .
PLUSH_IMAGE=plush:test bash web/public/install.sh   # Mac: legt ~/plush an, läuft unter http://localhost:4321
```
