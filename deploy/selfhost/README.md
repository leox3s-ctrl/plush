# Plush selbst hosten

Kunden betreiben Plush selbst: auf einem eigenen Server (Ubuntu/Debian) oder auf dem Mac mit Docker Desktop.
Die Anleitung für Kunden steht auf https://useplush.com/installieren (`web/src/site.tsx`).

## Bausteine

| Teil | Wo |
|---|---|
| Install-Skript (`curl -fsSL https://useplush.com/install.sh \| sudo bash`) | `web/public/install.sh`, liegt nach dem Vercel-Build unter useplush.com |
| App-Image `ghcr.io/leox3s-ctrl/plush` | `Dockerfile`, gebaut von `.github/workflows/images.yml` |
| Rechner-Image `ghcr.io/leox3s-ctrl/plush-computer` | `computer/Dockerfile`, derselbe Workflow |
| Start im Container | `deploy/selfhost/entrypoint.sh` (startet `dist/index.js`) |
| Gebündelter Server | esbuild im `Dockerfile`: `server/` + `scripts/passwort.ts` → `dist/*.js`, minifiziert, ohne Kommentare und Tests; das Repo bleibt privat |
| Eigene Konten, Lizenzprüfung | `server/selfhost.ts` (an mit `TEAMWERK_SELFHOST=1`, im Image voreingestellt) |
| Lizenzverkauf (Polar → Schlüssel) | `api/license.ts` (Vercel-Funktion), Seite `/lizenz` |
| Hinweis „Neue Version verfügbar“ | `server/update.ts` liest alle 6 h das Label `org.opencontainers.image.revision` von `:latest` auf ghcr.io und vergleicht es mit `PLUSH_VERSION`; Leiste für Admins in `web/src/update.tsx`. Abschalten: `PLUSH_UPDATE_CHECK=0` |
| Update per Klick | `startUpdate()` in `server/update.ts`: findet den eigenen Container über die Compose-Labels (Projekt/Dienst `plush`, Ordner der Anlage), lädt das neue Image, startet daraus den Hilfs-Container `plush-updater` mit `docker compose up -d plush`. Geht nur bei Installation per install.sh |
| Passwort zurücksetzen | `scripts/passwort.ts`, beim Kunden `plush passwort name@firma.de` |

## Wie es läuft

- **Anmeldung:** Konten in `<Daten>/accounts.json` (scrypt), Sitzung als eigenes JWT (30 Tage). Das erste Konto wird Admin,
  danach kommt nur rein, wer unter „Mitglieder“ eingeladen ist. Kein Mailversand.
- **Lizenz:** `PLUSH1.<daten>.<signatur>` (Ed25519). Geprüft wird offline mit dem öffentlichen Schlüssel in `server/selfhost.ts`.
  Ohne gültigen Schlüssel antwortet die API mit 402, die Oberfläche zeigt das Feld zum Eintragen.
  Der private Schlüssel liegt nur lokal in `license.env` (nicht im Repo) und bei Vercel als `PLUSH_LICENSE_PRIVATE_KEY`.
- **Claude:** Auf eigenen Servern ist das Claude-Abo erlaubt (`claude setup-token`), weil jeder Kunde sein eigenes nutzt.
  Auf dem gemeinsamen Server (Gateway, weitere Teams) bleibt es beim API-Key (`server/tenant.ts`).
- **Agenten-Rechner:** Plush startet sie über den Docker-Socket als Geschwister-Container. Deshalb liegt der Datenordner
  im Container unter demselben Pfad wie auf dem Host, und Plush läuft auf Linux im Host-Netz (die Live-Ansicht verbindet sich
  auf 127.0.0.1). Auf dem Mac: `TEAMWERK_VNC_HOST=host.docker.internal`.
- **Sandbox:** Der Container läuft `privileged`, damit bubblewrap die Befehle der Agenten einsperren kann.

## Optional beim Kunden

- **Agenten-Mail:** eigenes Resend-Konto, Werte `RESEND_API_KEY`, `AGENT_MAIL_DOMAIN`, `RESEND_WEBHOOK_SECRET` in `/opt/plush/.env`
  (install.sh legt sie leer an und reicht sie an Plush durch). Ohne alle drei bleibt sie aus. Nichts läuft über unser Resend.
- **Anrufe:** eigenes Twilio-Konto, eingetragen in Plush selbst (Einstellungen, „Bei Freigaben anrufen“). Nur auf einem Server, nicht auf localhost.
- **Apps:** eigener `COMPOSIO_API_KEY`.

## Einmalig einzurichten

1. Nach dem ersten Lauf von `images.yml`: beide Pakete auf GitHub unter Packages → Package settings → „Public“.
2. Bei Vercel (Projekt hinter useplush.com): `POLAR_ACCESS_TOKEN` (Organization Access Token mit `checkouts:write`), `POLAR_PRODUCT_ID` (Produkt „Plush Lizenz“, 10 € einmalig) und `PLUSH_LICENSE_PRIVATE_KEY` (aus `license.env`) setzen. Zum Testen mit Sandbox-Konto zusätzlich `POLAR_API_BASE=https://sandbox-api.polar.sh/v1`.

## Lokal testen

```bash
docker build -t plush:test .
PLUSH_IMAGE=plush:test bash web/public/install.sh   # Mac: legt ~/plush an, läuft unter http://localhost:4321
```
