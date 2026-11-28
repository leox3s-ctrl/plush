# Teamwerk fürs iPhone

Dünner Client (SwiftUI) für einen laufenden Teamwerk-Server, wie die Mac-App in `desktop/`. Die Agenten bleiben auf dem Server, die App ist nur das Fenster dorthin.

- **Oberfläche:** WKWebView mit `<server>/app`, also der normalen Web-App mit ihrer Anmeldung. Hinter Statusleiste und Home-Leiste setzt die App die Farben der Seite (oben und unten abgetastet), deshalb braucht die Web-App keine Safe-Area-Anpassung.
- **Einrichtung** (`SetupView.swift`): Server-Adresse eingeben, gespeicherte Server antippen. Server wechseln, trennen und entfernen geht auch in der Web-App unter Einstellungen → iPhone-App (derselbe Bereich wie „Desktop-App“ auf dem Mac).
- **Mitteilungen mit Knöpfen** (`Notifier.swift`): Freigaben mit ihrem Verb und „Ablehnen“, Fragen mit Antwortvorschlägen und Antwortfeld. Löscht oder überschreibt eine Freigabe etwas, gibt es nur „Ablehnen“. Ja und Antworten verlangen ein entsperrtes iPhone. Die Zahl offener Freigaben steht am App-Symbol.
- **Dynamic Island und Sperrbildschirm** (`Widget/`, `LiveActivities.swift`): Live-Aktivität mit der ältesten offenen Freigabe (Freigeben/Ablehnen direkt in der Insel), sonst wer gerade woran arbeitet. Endet, wenn nichts mehr offen ist und niemand arbeitet.
- **Antworten:** Die App kennt keine Zugangsdaten. Knöpfe aus Mitteilung und Insel landen in einer Warteschlange (`Actions.swift`), die Seite holt sie mit `take_actions` ab und schickt sie mit ihrer Anmeldung (`web/src/native-sync.ts`, derselbe Weg wie auf dem Mac).
- Links nach außen öffnen sich in Safari.
- **App-Gefühl:** Die WebView zoomt nicht, federt als Ganzes nicht nach, zeigt über der Tastatur keine Browser-Leiste und öffnet beim Wischen vom linken Rand die Seitenleiste statt „Zurück“ (`WebController.swift`). Das Handy-Layout der Web-App steht gesammelt in `web/src/mobile.css`, das als letztes Stylesheet geladen wird.

## Grenze ohne Push

Ohne Push vom Server weiß die App nur etwas, solange sie läuft. iOS friert sie kurz nach dem Wechsel in den Hintergrund ein. Dann kommen keine neuen Mitteilungen, und die Live-Aktivität zeigt den letzten Stand mit Uhrzeit. Beim nächsten Öffnen holt die App Verpasstes sofort nach. Für echte Hintergrund-Mitteilungen und eine Insel, die sich selbst aktualisiert, braucht es APNs: einen bezahlten Apple-Developer-Account und einen Push-Versand im Server (noch nicht gebaut).

## Sicherheit

Befehle der Brücke (`window.webkit.messageHandlers.teamwerk`, Liste in `Bridge.swift`) nimmt die App nur vom Hauptframe der eingetragenen Server-Adresse an. Andere Adressen öffnet sie nie in der App. Server-Adressen nur mit https, ohne Verschlüsselung nur localhost.

## Bauen

Voraussetzungen: Xcode 26 oder neuer, [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`). Das Xcode-Projekt wird aus `project.yml` erzeugt und liegt nicht im Repo.

```bash
cd ios
xcodegen generate
open Teamwerk.xcodeproj
```

In Xcode bei beiden Targets (Teamwerk, TeamwerkActivity) unter *Signing & Capabilities* dein Team wählen und auf dem iPhone starten. Mit kostenlosem Apple-Account läuft die App 7 Tage, danach neu installieren.

Nur Simulator, ohne Signatur:

```bash
xcodebuild -project Teamwerk.xcodeproj -scheme Teamwerk -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
```

Der Server muss den Stand mit `web/src/native-sync.ts` haben. Sonst läuft die Web-App in der App zwar, aber ohne Mitteilungen, Zahl am Symbol und Dynamic Island.

Lokal testen: Im Simulator ist der Mac unter `127.0.0.1` erreichbar, etwa `127.0.0.1:5173` für einen Vite-Server. Ohne Schema nimmt die App für localhost/127.0.0.1 http, sonst https.

## App-Symbol

Haupt-Icon ist „Plüsch“ (Koordination, Support und Lead-Recherche als Plüsch-Figuren, gerendert von `python3 desktop/scripts/render-app-icon.py`). Zur Auswahl stehen außerdem „Hell“, „Glut“ und „Team“, umschaltbar in der Web-App unter Einstellungen → iPhone-App (`set_icon` in `Bridge.swift`, Liste in `AppIcons.swift`, Namen auch in `project.yml`). Die anderen Icons zeichnet `swift scripts/make-icon.swift` neu ins Asset-Katalog, eine einzelne Variante `swift scripts/make-icon.swift glut x.png`.
