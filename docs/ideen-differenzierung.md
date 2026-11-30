# Teamwerk: Was uns wirklich abhebt (Brainstorm, Runde 1, 26.11.2026)

> **Seit 30.11.2026: Open Source (AGPL-3.0), kein Verkauf, kein Hosting-Angebot.** Wer Plush nutzen will, hostet es selbst, ohne Schlüssel und mit allen Updates. Preis- und Lizenzideen weiter unten sind damit überholt.

## Ausgangslage, ehrlich

- **Rerun:** Cloud, 29 $/Monat für 5 Coworker, eigenes Abo nutzbar, Freigaben, Routinen, eigener Rechner, Vorlagen, Telegram/WhatsApp. AGPL, Self-Hosting mit Einschränkungen. Hat Geld und Tempo.
- **OpenBot:** lokale Desktop-App, kostenlos, mehrere Agenten mit Übergaben und Browser. **Keine Freigabe pro Aktion**: Nach einer Zustimmung am Anfang dürfen die Agenten alles. Lizenz nicht kommerziell.
- **Teamwerk heute:** läuft auf dem eigenen Abo und dem eigenen Server, deutsch, mit Freiraum-Stufen, Freigaben (Telegram, Mac-Tray, Dynamic Island), eigenem Rechner mit Live-Ansicht und „Eingreifen“, Whisper lokal, Gruppenchats, LinkedIn, Composio.

Mehr Features allein holen Rerun nicht ein. Alles, was nur ein Feature ist, kopieren sie in zwei Wochen. Was bleibt, ist eine **Geschichte, die die anderen nicht erzählen können**. Mein Vorschlag:

> **Teamwerk ist das KI-Team, dem du Schritt für Schritt mehr zutraust, und deine Daten bleiben bei dir.**

OpenBot kann das nicht erzählen, weil die Agenten von Anfang an alles dürfen. Rerun kann es nicht, weil es Cloud zuerst ist und die Freigaben dort fest eingestellt sind. Die Ideen unten zahlen fast alle auf diese Geschichte ein.

---

## A. Vertrauen, das wächst (Kern, hier ist der Abstand am größten)

### 1. Probezeit: Freiraum, den sich der Agent verdient ★★★
Heute stellst du Freiraum von Hand ein. Stattdessen führt Teamwerk pro Aktionsart ein Zeugnis: „Antwort auf Terminanfrage: 38× freigegeben, 2× geändert, 0× abgelehnt.“ Ab einer Schwelle schlägt der Chief vor: *„Lisa hat 30 solche Mails ohne Korrektur geschickt. Darf sie das künftig selbst?“* Ein Klick, und das lässt sich jederzeit zurücknehmen. Ein Fehler setzt die Stufe zurück.
- **Warum es überzeugt:** Du musst niemandem blind vertrauen, und Teamwerk erklärt bei jedem Schritt, warum es mehr Freiraum vorschlägt.
- **Aufbau:** Freigaben sind schon in runtime.ts. Dazu kommen eine Klassifizierung (Werkzeug + Empfängertyp + Inhaltsart), Zähler im Store und die Vorschlagskarte im Chat bzw. Tray.
- **Aufwand:** mittel.

### 2. Korrekturen werden zu Regeln ★★★
Wenn du einen Entwurf vor der Freigabe änderst, sieht Teamwerk den Unterschied und fragt: *„Du hast ‚Sehr geehrte Frau‘ in ‚Hallo Anna‘ geändert. Bei Bestandskunden immer so?“* Ein Ja schreibt eine Regel ins Brain des Agenten, die du sehen und bearbeiten kannst.
- Zusammen mit Nr. 1 entsteht eine Lernkurve, die man sieht. Der Agent wird nachweislich besser, und genau das ist der Grund zu bleiben.
- **Aufwand:** klein bis mittel (Diff zwischen Entwurf und freigegebener Version, ein LLM-Aufruf, eine Brain-Seite).

### 3. Trockenlauf vor dem Scharfschalten ★★★
Bevor eine neue Routine läuft, spielt Teamwerk sie mit den echten Daten der letzten Woche durch, ohne etwas zu senden: *„Hätte letzte Woche 14 Mails beantwortet, 3 Termine eingetragen und 1 Rechnung angemahnt. Hier ist jede einzelne.“* Du gehst sie durch wie Freigaben, und deine Korrekturen fließen über Nr. 2 direkt ein.
- **Warum es überzeugt:** Die größte Angst bei Agenten („was macht der, wenn ich nicht hinschaue?“) beantwortest du, bevor sie entsteht. Das bietet niemand an.
- **Aufbau:** Die schreibenden Werkzeuge bekommen einen Modus „nur aufzeichnen“, die lesenden laufen normal.
- **Aufwand:** mittel.

### 4. Jede Aktion hat einen Rückweg ★★
Ausgehende Mails bleiben 2 Minuten im Ausgang („Senden rückgängig“ im Tray und auf der Insel). Dateien bekommen Schnappschüsse, Schreibzugriffe aufs CRM landen mit Gegenoperation im Protokoll. Die Botschaft auf der Startseite lautet: „Nichts, was dein Team tut, ist endgültig, bevor du es willst.“
- **Aufwand:** Der Mail-Ausgang ist klein, der Rest mittel.

---

## B. Daten bleiben bei dir (der Keil gegen Rerun)

### 5. Datenkarte ★★
Pro Agent ein Bild davon, wohin seine Daten fließen: Anthropic (USA oder EU über Bedrock/Vertex), Composio (USA), Whisper (lokal, verlässt den Server nicht), dein Server. Dazu ein Klick auf „AVV-Paket erzeugen“ (Auftragsverarbeitungsvertrag, Liste der Unterauftragnehmer, TOMs) und ein exportierbares Audit-Log.
- **Warum es überzeugt:** Für Kanzleien, Personalberatungen und den Mittelstand entscheidet sich der Kauf daran. Bei Rerun und OpenBot musst du dir das selbst zusammensuchen.
- **Ehrlich:** Solange Composio in den USA sitzt, sieht die Karte nicht nur grün aus. Das ist okay, denn sie zeigt die Lage ehrlich. Aber ein schaltbarer Modus „nur EU“ wäre dann Pflicht.

### 6. Ein Befehl, eigener Server, fertig ★★
`curl … | bash` auf einem frischen VPS (setup.sh gibt es schon) oder „Teamwerk bei Hetzner/OVH mieten“ mit einem Klick und vorkonfiguriertem Server. Rerun bietet Self-Hosting nur eingeschränkt an, OpenBot läuft nur, solange dein Rechner an ist.
- Das ist kein Wow-Feature, aber es senkt die Einstiegshürde für die Zielgruppe, die genau das will.

---

## C. Wow-Momente in der Demo

### 7. Vormachen statt beschreiben ★★★
Du erledigst eine Aufgabe einmal selbst auf dem Rechner des Agenten („Eingreifen“ gibt es schon) und erzählst dabei per Sprachnachricht, was du tust (Whisper gibt es schon). Teamwerk macht daraus einen Skill oder eine Routine und schaltet sie sofort in den Trockenlauf (Nr. 3).
- **Warum es überzeugt:** Viele Abläufe im Mittelstand laufen in alten Web-Portalen ohne Schnittstelle. „Zeig es einmal, dann macht er es“ verkauft sich dort von selbst.
- **Aufbau:** VNC-Ereignisse und Screenshots plus Transkript, daraus erzeugt das Modell eine Schrittfolge für Computer Use.
- **Aufwand:** groß, aber fast alle Bausteine liegen schon da.

### 8. Jeder Agent hat eine eigene Mailadresse ★★
`lisa@deinefirma.teamwerk.app` oder eine Weiterleitung von der eigenen Domain. Kollegen, die Teamwerk nie öffnen, geben Aufträge per Mail oder setzen Lisa in CC. Die Antwort kommt per Mail, und nach außen geht nichts ohne Freigabe.
- **Warum es überzeugt:** Im Mittelstand führt niemand gern ein neues Tool ein. Eine Mailadresse kann jeder benutzen. Bei Rerun und OpenBot muss jeder in deren Oberfläche.
- **Aufwand:** klein bis mittel (Mail-Infrastruktur gibt es in mail.ts).

### 9. Morgens 60 Sekunden vom Chief ★
Eine kurze Sprachnachricht (lokales TTS, z. B. Piper, also ohne laufende Kosten): Was über Nacht passiert ist, was auf dich wartet und was heute ansteht. Sie kommt per Telegram, aufs iPhone oder in die Menüleiste.
- **Aufwand:** klein. Das Feature fällt in einer Demo sofort auf, ist aber leicht zu kopieren.

### 10. Wochenzeugnis mit Euro-Betrag ★★
„Diese Woche: 17 Std Arbeit erledigt, entspricht etwa 640 € Sachbearbeitung. Zusätzliche Kosten: 0 €, läuft auf deinem Abo.“ Mit Lernkurve aus Nr. 1/2 („Korrekturquote von 22 % auf 6 % gesunken“).
- **Warum es überzeugt:** Damit verkauft der Nutzer Teamwerk an seine Chefin. stats.tsx liefert schon die Stunden.

---

## D. Strategisch: Zielgruppe Mittelstand allgemein (entschieden am 26.11.2026)

### 11. Drei fertige Abläufe statt „KI-Team für alles“ ★★★ (wichtigster Punkt, kein Feature)
„Mittelstand allgemein“ ist als Zielgruppe sehr breit. Ein Geschäftsführer kauft keine Agenten-Plattform, sondern einen erledigten Ablauf. Genau da ist Rerun schwach, denn dort baut man sich alles selbst aus Vorlagen. Mein Vorschlag: drei Abläufe, die es in fast jedem Betrieb mit 10 bis 250 Leuten gibt, fertig eingerichtet und deutsch:
- **Posteingang Vertrieb:** Anfrage kommt rein, der Agent legt einen Angebotsentwurf aus Preisliste und alten Angeboten an, Freigabe, Versand, Nachfassen nach 7 Tagen.
- **Offene Posten:** Zahlungseingänge abgleichen, Erinnerung und Mahnung nach Stufen, jede Mail mit Freigabe, Wochenliste für die Buchhaltung.
- **Bewerbereingang:** Bewerbungen sichten, Eingangsbestätigung schicken, Kurzprofil anlegen, Terminvorschläge machen. Hier steckt dein HR-Wissen drin.

Jeder Ablauf startet im Trockenlauf (Nr. 3) und verdient sich Freiraum über die Probezeit (Nr. 1). So zeigt jede Demo die Kernbotschaft.
- **Ehrlich:** Ohne diesen Schritt bleibt Teamwerk für den Mittelstand eine leere Werkbank. Die Leute dort haben keine Zeit, sich Agenten selbst zu bauen. Die Startseite hat schon „Einsatzbereiche je Abteilung“. Das ist der richtige Ansatz, nur müssen daraus lauffähige Abläufe werden, nicht nur Texte.
- **Was das für die anderen Ideen heißt:** Wichtiger werden **Nr. 8 Mailadresse pro Agent** (Kollegen ohne Login), **Nr. 5 Datenkarte und AVV-Paket** (ohne AVV kauft kein Mittelständler), **Nr. 7 Vormachen** (alte Portale ohne Schnittstelle, etwa DATEV-Online, Lieferantenportale) und **Nr. 10 Wochenzeugnis in Euro** (damit argumentiert der Nutzer gegenüber der Geschäftsführung). Unwichtiger wird Nr. 9.
- **Hosting (entschieden 26.11.2026): Kunden betreiben Teamwerk selbst.** Das stärkt die Datenhoheit-Geschichte, ist aber die größte Hürde im Mittelstand. Siehe Abschnitt E.

---

## E. Folgen aus „Kunden hosten selbst“

### 12. Installation und Betrieb werden zum Produkt ★★★
Wenn der Kunde selbst hostet, entscheidet die erste halbe Stunde über alles. Nr. 6 rückt deshalb nach oben:
- **Fertige Images bei EU-Hostern:** Hetzner-App, OVH, IONOS, Docker Compose für den eigenen Server im Keller. Ziel: vom Server-Kauf bis zum ersten Agenten in 10 Minuten.
- **Updates mit einem Klick in der App** statt `setup.sh` per SSH, mit automatischem Zurückrollen, wenn der Neustart fehlschlägt.
- **Backups eingebaut** (verschlüsselt, Ziel wählbar: S3 in der EU, Nextcloud, Hetzner Storage Box) und Wiederherstellen mit einem Klick.
- **Gesundheitsseite:** Abo-Token gültig? Speicher? Letztes Backup? Laufen die Verbindungen? Eine Ampel statt Server-Logs.

### 13. Vertrieb über IT-Dienstleister ★★★
Der Mittelstand hat fast immer ein Systemhaus, das seine IT betreut. Das ist der natürliche Kanal: Das Systemhaus installiert Teamwerk beim Kunden und verdient am Betrieb mit. Teamwerk liefert dafür eine **Partner-Konsole**, die mehrere Kundeninstallationen zeigt (Version, Ampel, Updates), ohne Kundendaten zu sehen.
- **Warum das stark ist:** Ein Systemhaus erreicht Dutzende Kunden auf einmal. Rerun als US-Cloud können die nicht guten Gewissens verkaufen, und OpenBot ist nicht kommerziell lizenziert.

### Zwei Konflikte, die du vorher klären musst
1. **Composio:** Laut deiner Regel sollen Endnutzer nie eigene Schlüssel bei Drittanbietern anlegen. Bei Self-Hosting hat aber jede Installation ihren eigenen Server. Entweder laufen die Composio-Aufrufe über einen zentralen Teamwerk-Dienst (dann fließen Kundendaten über dich, und die Datenhoheit-Geschichte bekommt einen Riss), oder jeder Kunde braucht einen eigenen Composio-Zugang (Hürde, Bruch deiner Regel). Ein Mittelweg: Mail per IMAP/SMTP, Kalender per CalDAV und M365 über eine eigene App laufen direkt, Composio bleibt optional.
2. **Claude-Abo im Unternehmen:** Ob ein privates Pro/Max-Abo dafür reicht, dass ein Firmenserver rund um die Uhr Agenten für mehrere Mitarbeitende laufen lässt, solltest du in Anthropics Nutzungsbedingungen prüfen, bevor du es verkaufst. Für Firmen ist ein API-Key oder ein Team-/Enterprise-Tarif wahrscheinlich der saubere Weg. Dann gehört „läuft auf deinem Abo, 0 € extra“ nicht mehr ins Werbeversprechen.

---

## Weniger stark, der Vollständigkeit halber
- **Vier-Augen-Agent** (ein Kritiker prüft riskante Ausgaben vor der Freigabe): sinnvoll, aber eher eine Komfortfunktion. Die Gruppenchat-Rolle „Kritik“ gibt es schon.
- **Abo-Planer** (Routinen rücken in Zeiten mit freier Abo-Auslastung, damit tagsüber nie das Limit erreicht wird): nützlich, aber Rerun kann das genauso.
- **Telefon-Agent:** großer Wow-Effekt, aber teuer, rechtlich heikel (Aufzeichnung, KI-Kennzeichnung) und weit weg vom Kern. Später.
- **Vorlagen-Marktplatz:** hat Rerun schon, kein Unterschied.

## Empfehlung für die Reihenfolge
1. **Nr. 2 Korrekturen werden zu Regeln:** klein, sofort spürbar, Grundlage für Nr. 1.
2. **Nr. 1 Probezeit:** daraus wird die Kernbotschaft auf der Startseite.
3. **Nr. 3 Trockenlauf:** macht die Demo überzeugend.
4. **Nr. 11:** zuerst einen der drei Abläufe (Vorschlag: Offene Posten, weil der Nutzen dort sofort in Euro messbar ist) komplett durchbauen, mit Trockenlauf und Probezeit.
5. **Nr. 12** (Installation, Updates, Backups) vor dem ersten Kunden, **Nr. 8 und Nr. 5** vor dem ersten Kundengespräch.
6. Die zwei Konflikte aus Abschnitt E klären, bevor Preise und Werbeversprechen festgelegt werden.

## Offene Fragen an dich
- ~~Zielgruppe~~ → Mittelstand allgemein (26.11.2026).
- ~~Hosting~~ → Kunden hosten selbst (26.11.2026).
- Composio bei Self-Hosting: über einen zentralen Dienst, pro Kunde oder nur optional?

---
*Quellen der Wettbewerbsangaben: Produktlisten zu Rerun (Product Hunt, SourceForge, EveryDev) und OpenBot (MindStudio, Toolradar) vom 26.11.2026 sowie das Audit vom 25.11.2026. Noch nicht in der Rerun-App selbst gegengeprüft.*
