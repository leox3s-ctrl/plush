# Teamwerk für den Mac

Dünner Client (Tauri 2) für einen laufenden Teamwerk-Server. Die Agenten bleiben auf dem Server, die App ist nur das Fenster dorthin.

- **Hauptfenster:** lädt `<server>/app`, also die normale Web-App mit ihrer Anmeldung.
- **Menüleiste:** Klick aufs Symbol (oder ⌥⌘T) öffnet `<server>/app/tray` (`web/src/tray.tsx`): wer gerade arbeitet, die neueste offene Freigabe als echte Karte, schneller Auftrag an die Teamleitung. Das Fenster bleibt versteckt offen, hält die Live-Verbindung, setzt die Zahl offener Freigaben neben das Symbol und aufs Dock-Symbol und schickt bei neuen Anfragen eine Mitteilung.
- **Eigene Seiten** (`ui/`): Einrichtung, Einstellungen (Rechtsklick aufs Symbol), „Server nicht erreichbar“ mit automatischem neuen Versuch.
- **Mitteilungen mit Knöpfen:** Freigaben haben direkt in der Mitteilung ihr Verb (etwa „Senden“) und „Ablehnen“, Fragen ihre Antwortvorschläge und ein Antwortfeld. Die Antwort schickt das Menüleisten-Fenster mit seiner Anmeldung an den Server, die App kennt keine Zugangsdaten. Löscht oder überschreibt eine Freigabe etwas, gibt es dort nur „Ablehnen“: Freigeben erst nach dem Ansehen. Wird eine Freigabe anderswo erledigt, verschwindet ihre Mitteilung. Die Knöpfe gibt es nur in der gebauten App (`src-tauri/src/mac_notify.rs`), im Entwicklungsmodus kommen Mitteilungen ohne Knöpfe. Bei Bannern erscheinen sie beim Darüberfahren. Sollen sie stehen bleiben: Systemeinstellungen → Mitteilungen → Teamwerk → Stil „Hinweise“.
- **Verbindungen** (in Teamwerk unter Einstellungen → Desktop-App, ohne Server über Menü Teamwerk → Einstellungen ⌘,): Status (verbunden, verbindet, nicht erreichbar), Trennen, gespeicherte Server zum Wechseln oder Entfernen, neuen Server hinzufügen. Der verbundene Server steht außerdem im Fenstertitel, im Tooltip und im Menüleisten-Fenster unter dem Workspace-Namen.
- Schließen versteckt das Fenster (abschaltbar). Autostart beim Anmelden am Mac (abschaltbar, nur in der gebauten App).
- Links nach außen und die Google-Anmeldung gehen im Standardbrowser auf. Das klappt, weil der Server die Tokens selbst speichert.

Gespeichert wird nur `~/Library/Application Support/app.teamwerk.desktop/config.json` (aktiver Server, Liste gespeicherter Server, zwei Schalter).

## Sicherheit

Die Server-Seite darf nur im Menüleisten-Fenster und nur für die eingetragene Adresse Befehle der App aufrufen (Zahl setzen, Mitteilung, Fenster öffnen/schließen). Das Hauptfenster darf nur, was der Bereich „Desktop-App“ in den Einstellungen braucht: Status und Serverliste lesen, Server wechseln oder entfernen, trennen, die zwei Schalter (`MAIN_PERMISSIONS`). Eine Server-Seite kann die App damit nur zu einem anderen Teamwerk-Server schicken, nicht zu beliebigen Seiten. Siehe `TRAY_PERMISSIONS` in `src-tauri/src/lib.rs` und `src-tauri/build.rs`. Andere Adressen öffnet die App nicht in ihren Fenstern.

## Bauen

Voraussetzungen: Rust (rustup), Xcode Command Line Tools, `npm install` im Ordner darüber (Teamwerk) und hier.

```bash
npm install
npm run dev      # Entwicklung, eigene Seiten mit Hot Reload
npm run build    # Teamwerk.app und .dmg unter src-tauri/target/release/bundle/
npm run icons    # Icons neu zeichnen (scripts/make-icons.py)
```

Der Server muss den Stand mit `web/src/tray.tsx` haben (`/app/tray`). Sonst zeigt das Menüleisten-Fenster die ganze App.

Läuft Teamwerk schon, öffnet ein zweiter Start mit `--tray` das Menüleisten-Fenster und mit `--settings` die Einstellungen (etwa aus Kurzbefehlen oder Raycast: `/Applications/Teamwerk.app/Contents/MacOS/teamwerk-desktop --settings`).

## Weitergeben

Ohne Apple-Developer-Konto ist die App nur ad hoc signiert (`signingIdentity: "-"`, nötig für Mitteilungen): Auf einem anderen Mac beim ersten Start Rechtsklick → Öffnen. Für die Weitergabe an Kunden: Developer ID signieren und notarisieren (`APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` beim Build setzen). Mitteilungen brauchen beim ersten Mal die Erlaubnis in den Systemeinstellungen.
