import type { ReactNode } from 'react';
import { lang } from './i18n';

/* Rechtliche Seiten auf useplush.com: /impressum, /datenschutz, /lizenzbedingungen.
   Verkauft wird über Polar als Händler (Merchant of Record, api/license.ts): Polar ist Vertragspartner beim Kauf,
   stellt die Rechnung und führt die Umsatzsteuer ab. Wir regeln hier nur die Nutzung der Software.
   ENTWURF (29.11.): von Claude geschrieben, vor dem Livegang rechtlich prüfen lassen.
   Deutsch und Englisch; bei Abweichungen gilt die deutsche Fassung. Beide Fassungen bei Änderungen gemeinsam pflegen. */

/** Angaben zum Betreiber. Leere Felder werden einfach weggelassen. Anschrift trägt Cornelia später selbst ein (Pflicht fürs Impressum). */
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
/** Seiten verlinken, sobald Name und E-Mail stehen. */
export const legalReady = !!(OPERATOR.name && OPERATOR.email);
export const LEGAL_PAGES = ['/impressum', '/datenschutz', '/lizenzbedingungen'] as const;

const en = lang === 'en';
const STAND = en ? '29 November 2026' : '29. November 2026';
const Missing = ({ what }: { what: string }) => <mark className="legal-todo">[{what} {en ? 'missing' : 'fehlt'}]</mark>;
const op = (k: keyof typeof OPERATOR, label: string) => (OPERATOR[k] ? String(OPERATOR[k]) : <Missing what={label} />);

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="band doc"><div className="frame doc-in legal">
      <p className="kicker">{en ? 'Legal' : 'Rechtliches'}</p>
      <h1>{title}</h1>
      {en && <p className="note">This English version is provided for convenience. If it differs from the German version, the German version applies.</p>}
      {children}
      <p className="note legal-stand">{en ? 'Last updated' : 'Stand'}: {STAND}</p>
    </div></section>
  );
}

const Address = () => (
  <p>{[OPERATOR.name, OPERATOR.street, OPERATOR.city, en ? 'Germany' : OPERATOR.country].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && <br />}{x}</span>)}</p>
);

function ImpressumDe() {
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

function DatenschutzDe() {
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

function LizenzbedingungenDe() {
  return (
    <Shell title="Lizenzbedingungen">
      <p className="lede">Für die Nutzung der Software Plush. Den Kauf selbst wickelt Polar als Händler ab; dafür gelten zusätzlich die Bedingungen von Polar.</p>

      <h2>1. Geltung und Vertragspartner</h2>
      <p>Diese Bedingungen gelten für die Nutzung der Software Plush, die von {op('name', 'Name')} (nachfolgend „wir“) entwickelt wird. Die Lizenz kaufst du über Polar (polar.sh). Polar ist dabei Händler (Merchant of Record) und dein Vertragspartner für Kauf, Zahlung und Rechnung. Wir räumen dir die Nutzungsrechte an der Software ein, die in diesen Bedingungen beschrieben sind.</p>

      <h2>2. Was du bekommst</h2>
      <p>Mit dem Kauf erhältst du einen Lizenzschlüssel und das zeitlich unbefristete, nicht ausschließliche Recht, Plush auf <b>einer</b> Installation zu betreiben, also auf einem Server oder einem Mac. In dieser Installation darfst du beliebig viele Personen als Mitglieder einladen. Für jede weitere Installation brauchst du eine weitere Lizenz.</p>
      <p>Plush betreibst du selbst. Wir stellen keine Server bereit und hosten Plush nicht für dich. Für den Betrieb brauchst du einen eigenen Server oder Mac mit Docker sowie einen eigenen Zugang zu einem KI-Anbieter (zum Beispiel ein Claude-Abo oder einen API-Key von Anthropic). Die Kosten dafür und die Bedingungen dieser Anbieter liegen bei dir.</p>

      <h2>3. Updates</h2>
      <p>Im Kauf sind Updates für <b>ein Jahr ab dem Kaufdatum</b> enthalten: Du darfst alle Versionen nutzen, die wir in diesem Zeitraum veröffentlichen. Versionen, die du in dieser Zeit erhalten hast, darfst du danach unbefristet weiter nutzen. Für Versionen, die nach Ablauf des Jahres erscheinen, brauchst du einen neuen Lizenzschlüssel; Plush prüft das anhand des Kaufdatums im Schlüssel. Einen Anspruch auf neue Funktionen gibt es nicht. Gesetzliche Pflichten zur Bereitstellung von Aktualisierungen für Verbraucher (§ 327f BGB) bleiben unberührt. Updates spielst du selbst ein (Befehl <code>plush update</code> oder per Klick in Plush).</p>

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

// ---------- English ----------

const Mail = () => (OPERATOR.email ? <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a> : <Missing what="Email" />);

function ImpressumEn() {
  return (
    <Shell title="Legal notice">
      <h2>Information pursuant to § 5 DDG (German Digital Services Act)</h2>
      <Address />
      <h2>Contact</h2>
      <p>Email: <Mail />{OPERATOR.phone && <><br />Phone: {OPERATOR.phone}</>}</p>
      {(OPERATOR.vatId || OPERATOR.smallBusiness) && <>
        <h2>VAT</h2>
        <p>{OPERATOR.vatId ? <>VAT ID pursuant to § 27a UStG: {OPERATOR.vatId}</> : 'Small business under § 19 UStG; no VAT is charged.'}</p>
      </>}
      <h2>Responsible for content pursuant to § 18 (2) MStV</h2>
      <Address />
      <h2>Sales</h2>
      <p>Plush licenses are sold through Polar (polar.sh). Polar acts as the merchant of record: Polar is your contractual partner for the purchase, processes the payment, issues the invoice and pays the VAT. Use of the software is governed by our <a href="/lizenzbedingungen">license terms</a>.</p>
      <h2>Consumer dispute resolution</h2>
      <p>We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.</p>
    </Shell>
  );
}

function DatenschutzEn() {
  return (
    <Shell title="Privacy policy">
      <p className="lede">In short: this website sets no cookies and does no cross-site tracking. Plush itself runs on your own server or Mac. We have no access to the data in it.</p>

      <h2>1. Controller</h2>
      <Address />
      <p>Email: <Mail /></p>

      <h2>2. Hosting of this website</h2>
      <p>useplush.com is hosted by Vercel Inc. (USA). When you visit, Vercel processes technically necessary data such as IP address, time, page requested and browser identifier to deliver the site and protect it from abuse. The legal basis is our legitimate interest in a secure, working service (Art. 6(1)(f) GDPR). Vercel is certified under the EU-US Data Privacy Framework; the EU Commission's standard contractual clauses also apply.</p>

      <h2>3. Analytics</h2>
      <p>We use Vercel Web Analytics. It works without cookies and without profiles across websites. It counts page views with page, referrer, country and device type. We cannot link this to individual people. The legal basis is our legitimate interest in improving the website (Art. 6(1)(f) GDPR).</p>

      <h2>4. Fonts and browser settings</h2>
      <p>All fonts are served from our own server; no Google Fonts are loaded. Your language choice and the addresses of your Plush servers (“Connect”) are stored only in your browser (localStorage). They are not sent to us.</p>

      <h2>5. Buying a license through Polar</h2>
      <p>When you buy a license, you are taken to Polar (polar.sh). Polar is the merchant and processes your payment and billing data as an independent controller; Polar's privacy policy applies. After payment, Polar gives us the purchase ID and your email address. We use them to create your license key and show it to you. The email address is contained in the key itself; we do not keep a separate customer database. The legal basis is performance of a contract (Art. 6(1)(b) GDPR).</p>

      <h2>6. “Need help?” contact form</h2>
      <p>If you send us a request through the form, we store your name (optional), email address, topic, message and the page you were on. The data is stored with Supabase in a data center in Frankfurt am Main, Germany. We receive an email notification via Resend (Resend, Inc., USA). We use the data only to answer your request and delete it once it is resolved and no retention obligation applies. The legal basis is Art. 6(1)(b) GDPR (requests about a contract) or Art. 6(1)(f) GDPR (general requests).</p>

      <h2>7. Installation and updates</h2>
      <p>You download the install script from useplush.com and the program files (Docker images) from GitHub (ghcr.io, GitHub Inc., USA). Vercel and GitHub see your server's IP address in the process. Plush sends no further data to us: the license key is checked on your server, without contacting us.</p>

      <h2>8. Plush on your server</h2>
      <p>Plush runs entirely with you. You are responsible for all data you process in it. Plush sends requests to the AI providers and services you connect yourself (for example Anthropic, Composio, Resend, Twilio); their terms apply.</p>

      <h2>9. Your rights</h2>
      <p>You have the right to access, rectification, erasure, restriction of processing, data portability and to object to processing based on legitimate interests (Art. 15 to 21 GDPR). Write to us at the email address above. You can also lodge a complaint with a data protection supervisory authority.</p>
    </Shell>
  );
}

function LizenzbedingungenEn() {
  return (
    <Shell title="License terms">
      <p className="lede">For using the Plush software. Polar handles the purchase itself as the merchant; Polar's terms also apply to it.</p>

      <h2>1. Scope and contractual partner</h2>
      <p>These terms govern the use of the Plush software developed by {op('name', 'Name')} (“we”). You buy the license through Polar (polar.sh). Polar acts as the merchant of record and is your contractual partner for purchase, payment and invoice. We grant you the rights of use described in these terms.</p>

      <h2>2. What you get</h2>
      <p>With your purchase you receive a license key and the perpetual, non-exclusive right to run Plush on <b>one</b> installation, i.e. on one server or one Mac. You may invite any number of people as members of that installation. Each additional installation needs its own license.</p>
      <p>You run Plush yourself. We do not provide servers or host Plush for you. To run it you need your own server or Mac with Docker and your own access to an AI provider (for example a Claude plan or an Anthropic API key). Their costs and terms are your responsibility.</p>

      <h2>3. Updates</h2>
      <p>Your purchase includes updates for <b>one year from the date of purchase</b>: you may use every version we release during that period. Versions you received during that time you may keep using indefinitely. Versions released after the year ends require a new license key; Plush checks this against the purchase date in the key. There is no entitlement to new features. Statutory obligations to provide updates to consumers (§ 327f BGB) remain unaffected. You install updates yourself (command <code>plush update</code> or with one click in Plush).</p>

      <h2>4. What is not allowed</h2>
      <ul className="doc-list">
        <li>passing on the license key or using it for more than one installation,</li>
        <li>circumventing, removing or modifying the license check,</li>
        <li>selling, renting or offering Plush or parts of it as a service to third parties,</li>
        <li>using Plush for unlawful purposes.</li>
      </ul>

      <h2>5. Your responsibility</h2>
      <p>You are responsible for your installation: its security, backups and who you invite. Agents only carry out outward actions (for example sending emails) after your approval; you are responsible for what you approve. If you process personal data with Plush, you are the controller under the GDPR.</p>

      <h2>6. Warranty</h2>
      <p>Statutory rules apply. Plush is a tool that works with AI. Output from AI models can be wrong; check it before you rely on it.</p>

      <h2>7. Liability</h2>
      <p>We are liable without limitation for intent and gross negligence, for injury to life, body or health and under the German Product Liability Act. For slight negligence we are only liable if we breach an essential contractual obligation whose fulfilment makes the contract possible in the first place and on which you may rely; liability is then limited to the foreseeable, typical damage. For data loss we are only liable for the effort that would have been needed with regular backups.</p>

      <h2>8. Right of withdrawal</h2>
      <p>If you are a consumer, you have a statutory right of withdrawal for the purchase. Because Polar is your contractual partner for the purchase, you direct any withdrawal to Polar; details are in Polar's terms. For digital content the right of withdrawal can expire early if you expressly agreed that delivery begins immediately and confirmed that you thereby lose your right of withdrawal. Withdrawal ends the license.</p>

      <h2>9. Final provisions</h2>
      <p>German law applies, excluding the UN Convention on Contracts for the International Sale of Goods. If you are a consumer, the mandatory consumer protection rules of your country of residence remain unaffected. If any provision is invalid, the rest remains valid.</p>
    </Shell>
  );
}

export const Impressum = () => (en ? <ImpressumEn /> : <ImpressumDe />);
export const Datenschutz = () => (en ? <DatenschutzEn /> : <DatenschutzDe />);
export const Lizenzbedingungen = () => (en ? <LizenzbedingungenEn /> : <LizenzbedingungenDe />);
