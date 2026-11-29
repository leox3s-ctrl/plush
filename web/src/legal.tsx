import type { ReactNode } from 'react';
import { lang } from './i18n';

/* Rechtliche Seiten auf useplush.com: /impressum, /datenschutz, /lizenzbedingungen.
   Verkauft wird über Polar als Händler (Merchant of Record, api/license.ts): Polar ist Vertragspartner beim Kauf,
   stellt die Rechnung und führt die Umsatzsteuer ab. Wir regeln hier nur die Nutzung der Software.
   ENTWURF (29.11.): von Claude geschrieben, vor dem Livegang rechtlich prüfen lassen. Nur auf Deutsch. */

/** Angaben zum Betreiber. Erst wenn alle Pflichtfelder gefüllt sind, verlinkt die Fußzeile die Seiten (legalReady). */
export const OPERATOR = {
  name: 'Leo Friederichsen', // Vor- und Nachname bzw. Firma, z. B. „Max Muster“ oder „Mandatswerk, Inh. …“
  street: '',        // Straße und Hausnummer (ladungsfähige Anschrift, kein Postfach)
  city: '',          // PLZ und Ort
  country: 'Deutschland',
  email: 'friederichsenleo@gmail.com', // Kontakt-E-Mail
  phone: '',         // optional
  smallBusiness: false, // Kleinunternehmer nach § 19 UStG (für Leo noch offen; Polar führt die USt beim Verkauf ohnehin ab)
  vatId: '',         // optional, USt-IdNr.
};
export const legalReady = !!(OPERATOR.name && OPERATOR.street && OPERATOR.city && OPERATOR.email);
export const LEGAL_PAGES = ['/impressum', '/datenschutz', '/lizenzbedingungen'] as const;

const STAND = '29. November 2026';
const Missing = ({ what }: { what: string }) => <mark className="legal-todo">[{what} fehlt]</mark>;
const op = (k: keyof typeof OPERATOR, label: string) => (OPERATOR[k] ? String(OPERATOR[k]) : <Missing what={label} />);

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="band doc"><div className="frame doc-in legal">
      <p className="kicker">{lang === 'en' ? 'Legal' : 'Rechtliches'}</p>
      <h1>{title}</h1>
      {lang === 'en' && <p className="note">This page is available in German only.</p>}
      {!legalReady && <p className="legal-draft">Entwurf: Angaben zum Betreiber fehlen noch. Diese Seite ist noch nicht verlinkt.</p>}
      {children}
      <p className="note legal-stand">Stand: {STAND}</p>
    </div></section>
  );
}

const Address = () => (
  <p>{op('name', 'Name')}<br />{op('street', 'Straße')}<br />{op('city', 'PLZ und Ort')}<br />{OPERATOR.country}</p>
);

export function Impressum() {
  return (
    <Shell title="Impressum">
      <h2>Angaben gemäß § 5 DDG</h2>
      <Address />
      <h2>Kontakt</h2>
      <p>E-Mail: {OPERATOR.email ? <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a> : <Missing what="E-Mail" />}{OPERATOR.phone && <><br />Telefon: {OPERATOR.phone}</>}</p>
      {(OPERATOR.vatId || OPERATOR.smallBusiness) && <>
        <h2>Umsatzsteuer</h2>
        <p>{OPERATOR.vatId ? <>Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: {OPERATOR.vatId}</> : 'Kleinunternehmer gemäß § 19 UStG, daher wird keine Umsatzsteuer ausgewiesen.'}</p>
      </>}
      <h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
      <Address />
      <h2>Verkauf</h2>
      <p>Die Plush-Lizenz wird über Polar (polar.sh) verkauft. Polar ist dabei Händler (Merchant of Record): Polar ist dein Vertragspartner für den Kauf, wickelt die Zahlung ab, stellt die Rechnung aus und führt die Umsatzsteuer ab. Für die Nutzung der Software gelten unsere <a href="/lizenzbedingungen">Lizenzbedingungen</a>.</p>
      <h2>Verbraucherstreitbeilegung</h2>
      <p>Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>
    </Shell>
  );
}

export function Datenschutz() {
  return (
    <Shell title="Datenschutzerklärung">
      <p className="lede">Kurz gesagt: Diese Website setzt keine Cookies und kein Tracking über Websites hinweg. Plush selbst läuft auf deinem eigenen Server oder Mac. Auf die Daten darin haben wir keinen Zugriff.</p>

      <h2>1. Verantwortlich</h2>
      <Address />
      <p>E-Mail: {OPERATOR.email || <Missing what="E-Mail" />}</p>

      <h2>2. Hosting dieser Website</h2>
      <p>useplush.com wird bei Vercel Inc. (USA) gehostet. Beim Aufruf verarbeitet Vercel technisch notwendige Daten wie IP-Adresse, Zeitpunkt, aufgerufene Seite und Browser-Kennung, um die Seite auszuliefern und vor Missbrauch zu schützen. Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren, funktionierenden Angebot (Art. 6 Abs. 1 lit. f DSGVO). Vercel ist unter dem EU-US Data Privacy Framework zertifiziert; zusätzlich gelten die Standardvertragsklauseln der EU-Kommission.</p>

      <h2>3. Reichweitenmessung</h2>
      <p>Wir nutzen Vercel Web Analytics. Es arbeitet ohne Cookies und ohne Profile über mehrere Websites. Gezählt werden Seitenaufrufe mit Seite, Herkunftsseite, Land und Gerätetyp. Eine Zuordnung zu einzelnen Personen ist uns nicht möglich. Rechtsgrundlage ist unser berechtigtes Interesse, die Website zu verbessern (Art. 6 Abs. 1 lit. f DSGVO).</p>

      <h2>4. Schriften und Einstellungen im Browser</h2>
      <p>Alle Schriften liegen auf unserem Server, es werden keine Google Fonts geladen. Deine Sprachwahl und die Adressen deiner Plush-Server („Verbinden“) speichern wir nur im Speicher deines Browsers (localStorage). Sie werden nicht an uns übertragen.</p>

      <h2>5. Kauf der Lizenz über Polar</h2>
      <p>Wenn du eine Lizenz kaufst, wirst du zu Polar (polar.sh) weitergeleitet. Polar ist Händler und verarbeitet als eigener Verantwortlicher deine Zahlungs- und Rechnungsdaten; es gilt die Datenschutzerklärung von Polar. Nach der Zahlung erhalten wir von Polar die Kauf-Kennung und deine E-Mail-Adresse. Daraus erstellen wir deinen Lizenzschlüssel und zeigen ihn dir an. Die E-Mail-Adresse steht im Schlüssel selbst; eine eigene Kundendatenbank führen wir nicht. Rechtsgrundlage ist die Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO).</p>

      <h2>6. Kontaktformular „Hilfe nötig?“</h2>
      <p>Schickst du uns über das Formular eine Anfrage, speichern wir Name (freiwillig), E-Mail-Adresse, Thema, Nachricht und die Seite, auf der du warst. Die Daten liegen bei Supabase in einem Rechenzentrum in Frankfurt am Main. Wir erhalten eine Benachrichtigung per E-Mail über Resend (Resend, Inc., USA). Wir nutzen die Daten nur, um deine Anfrage zu beantworten, und löschen sie, wenn sie erledigt ist und keine Aufbewahrungspflicht besteht. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Anfrage zu einem Vertrag) bzw. lit. f (allgemeine Anfragen).</p>

      <h2>7. Installation und Updates</h2>
      <p>Das Installationsskript lädst du von useplush.com, die Programmdateien (Docker-Images) von GitHub (ghcr.io, GitHub Inc., USA). Dabei sehen Vercel bzw. GitHub die IP-Adresse deines Servers. Weitere Daten sendet Plush nicht an uns: Der Lizenzschlüssel wird auf deinem Server geprüft, ohne Verbindung zu uns.</p>

      <h2>8. Plush auf deinem Server</h2>
      <p>Plush läuft vollständig bei dir. Für alle Daten, die du darin verarbeitest, bist du selbst verantwortlich. Plush schickt Anfragen an die KI-Anbieter und Dienste, die du selbst verbindest (zum Beispiel Anthropic, Composio, Resend, Twilio); dafür gelten deren Bedingungen.</p>

      <h2>9. Deine Rechte</h2>
      <p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 15 bis 21 DSGVO). Schreib uns dazu an die oben genannte E-Mail-Adresse. Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren.</p>
    </Shell>
  );
}

export function Lizenzbedingungen() {
  return (
    <Shell title="Lizenzbedingungen">
      <p className="lede">Für die Nutzung der Software Plush. Den Kauf selbst wickelt Polar als Händler ab; dafür gelten zusätzlich die Bedingungen von Polar.</p>

      <h2>1. Geltung und Vertragspartner</h2>
      <p>Diese Bedingungen gelten für die Nutzung der Software Plush, die von {op('name', 'Name')} (nachfolgend „wir“) entwickelt wird. Die Lizenz kaufst du über Polar (polar.sh). Polar ist dabei Händler (Merchant of Record) und dein Vertragspartner für Kauf, Zahlung und Rechnung. Wir räumen dir die Nutzungsrechte an der Software ein, die in diesen Bedingungen beschrieben sind.</p>

      <h2>2. Was du bekommst</h2>
      <p>Mit dem Kauf erhältst du einen Lizenzschlüssel und das zeitlich unbefristete, nicht ausschließliche Recht, Plush auf <b>einer</b> Installation zu betreiben, also auf einem Server oder einem Mac. In dieser Installation darfst du beliebig viele Personen als Mitglieder einladen. Für jede weitere Installation brauchst du eine weitere Lizenz.</p>
      <p>Plush betreibst du selbst. Wir stellen keine Server bereit und hosten Plush nicht für dich. Für den Betrieb brauchst du einen eigenen Server oder Mac mit Docker sowie einen eigenen Zugang zu einem KI-Anbieter (zum Beispiel ein Claude-Abo oder einen API-Key von Anthropic). Die Kosten dafür und die Bedingungen dieser Anbieter liegen bei dir.</p>

      <h2>3. Updates</h2>
      <p>Wir stellen Updates bereit, solange wir Plush weiterentwickeln. Einen Anspruch auf neue Funktionen gibt es nicht. Gesetzliche Pflichten zur Bereitstellung von Aktualisierungen für Verbraucher (§ 327f BGB) bleiben unberührt. Updates spielst du selbst ein (Befehl <code>plush update</code>).</p>

      <h2>4. Was nicht erlaubt ist</h2>
      <ul className="doc-list">
        <li>den Lizenzschlüssel weiterzugeben oder für mehr als eine Installation zu nutzen,</li>
        <li>die Lizenzprüfung zu umgehen, zu entfernen oder zu verändern,</li>
        <li>Plush oder Teile davon zu verkaufen, zu vermieten oder als Dienst für Dritte anzubieten,</li>
        <li>Plush für rechtswidrige Zwecke zu nutzen.</li>
      </ul>

      <h2>5. Deine Verantwortung</h2>
      <p>Du bist für deine Installation verantwortlich: für ihre Sicherheit, für Backups und dafür, wen du einlädst. Agenten führen Aktionen nach außen (zum Beispiel E-Mails senden) erst nach deiner Freigabe aus; was du freigibst, verantwortest du. Verarbeitest du mit Plush personenbezogene Daten, bist du dafür im Sinne der DSGVO verantwortlich.</p>

      <h2>6. Gewährleistung</h2>
      <p>Es gelten die gesetzlichen Regeln. Plush ist ein Werkzeug, das mit KI arbeitet. Ergebnisse von KI-Modellen können falsch sein; prüfe sie, bevor du dich auf sie verlässt.</p>

      <h2>7. Haftung</h2>
      <p>Wir haften unbeschränkt bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit sowie nach dem Produkthaftungsgesetz. Bei leichter Fahrlässigkeit haften wir nur, wenn wir eine wesentliche Vertragspflicht verletzen, deren Erfüllung den Vertrag überhaupt erst möglich macht und auf die du vertrauen darfst; dann ist die Haftung auf den vorhersehbaren, typischen Schaden begrenzt. Für Datenverlust haften wir nur in Höhe des Aufwands, der bei regelmäßigen Backups entstanden wäre.</p>

      <h2>8. Widerrufsrecht</h2>
      <p>Bist du Verbraucher, hast du beim Kauf ein gesetzliches Widerrufsrecht. Weil Polar dein Vertragspartner beim Kauf ist, richtest du einen Widerruf an Polar; die Einzelheiten stehen in den Bedingungen von Polar. Bei digitalen Inhalten kann das Widerrufsrecht vorzeitig erlöschen, wenn du ausdrücklich zugestimmt hast, dass die Bereitstellung sofort beginnt, und bestätigt hast, dass du dadurch dein Widerrufsrecht verlierst. Mit dem Widerruf erlischt die Lizenz.</p>

      <h2>9. Schluss</h2>
      <p>Es gilt deutsches Recht unter Ausschluss des UN-Kaufrechts. Bist du Verbraucher, bleiben die zwingenden Verbraucherschutzvorschriften deines Wohnsitzlandes unberührt. Sollte eine Bestimmung unwirksam sein, bleibt der Rest wirksam.</p>
    </Shell>
  );
}
