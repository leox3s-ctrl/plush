import type { ReactNode } from 'react';
import { lang } from './i18n';

/* Rechtliche Seiten auf useplush.com: /imprint, /privacy, /terms.
   Seit 30.11. ist Plush Open Source (AGPL-3.0) und kostenlos: kein Verkauf, keine Lizenzschlüssel, kein Polar mehr.
   /terms fasst die Nutzung unter der AGPL zusammen; maßgeblich ist der Lizenztext im Repo.
   ENTWURF (29.11., angepasst 30.11.): von Claude geschrieben, vor dem Livegang rechtlich prüfen lassen.
   Deutsch und Englisch; bei Abweichungen gilt die deutsche Fassung. Beide Fassungen bei Änderungen gemeinsam pflegen. */

/** Angaben zum Betreiber. Leere Felder werden einfach weggelassen. Anschrift trägt Cornelia später selbst ein (Pflicht fürs Impressum). */
export const OPERATOR = {
  name: 'Leo Friederichsen', // Vor- und Nachname bzw. Firma, z. B. „Max Muster“ oder „Mandatswerk, Inh. …“
  street: '',        // Straße und Hausnummer (ladungsfähige Anschrift, kein Postfach)
  city: '',          // PLZ und Ort
  country: 'Deutschland',
  email: 'friederichsenleo@gmail.com', // Kontakt-E-Mail
  phone: '',         // optional
  smallBusiness: false, // Kleinunternehmer nach § 19 UStG (für Leo noch offen)
  vatId: '',         // optional, USt-IdNr.
};
/** Seiten verlinken, sobald Name und E-Mail stehen. */
export const legalReady = !!(OPERATOR.name && OPERATOR.email);
export const LEGAL_PAGES = ['/imprint', '/privacy', '/terms'] as const;

const en = lang === 'en';
const STAND = en ? '30 November 2026' : '30. November 2026';
const REPO = 'https://github.com/leox3s-ctrl/teamwerk';
const AGPL = 'https://www.gnu.org/licenses/agpl-3.0.html';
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

      <h2>5. Kontaktformular „Hilfe nötig?“</h2>
      <p>Schickst du uns über das Formular eine Anfrage, speichern wir Name (freiwillig), E-Mail-Adresse, Thema, Nachricht und die Seite, auf der du warst. Die Daten liegen bei Supabase in einem Rechenzentrum in Frankfurt am Main. Wir erhalten eine Benachrichtigung per E-Mail über Resend (Resend, Inc., USA). Wir nutzen die Daten nur, um deine Anfrage zu beantworten, und löschen sie, wenn sie erledigt ist und keine Aufbewahrungspflicht besteht. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Anfrage zu einem Vertrag) bzw. lit. f (allgemeine Anfragen).</p>

      <h2>6. Installation und Updates</h2>
      <p>Das Installationsskript lädst du von useplush.com, die Programmdateien (Docker-Images) von GitHub (ghcr.io, GitHub Inc., USA). Dabei sehen Vercel bzw. GitHub die IP-Adresse deines Servers. Weitere Daten sendet Plush nicht an uns. Den Quellcode findest du öffentlich auf GitHub.</p>

      <h2>7. Plush auf deinem Server</h2>
      <p>Plush läuft vollständig bei dir. Für alle Daten, die du darin verarbeitest, bist du selbst verantwortlich. Plush schickt Anfragen an die KI-Anbieter und Dienste, die du selbst verbindest (zum Beispiel Anthropic, Composio, Resend, Twilio); dafür gelten deren Bedingungen.</p>

      <h2>8. Deine Rechte</h2>
      <p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 15 bis 21 DSGVO). Schreib uns dazu an die oben genannte E-Mail-Adresse. Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren.</p>
    </Shell>
  );
}

function LizenzbedingungenDe() {
  return (
    <Shell title="Nutzungsbedingungen">
      <p className="lede">Plush ist Open Source und kostenlos. Es gilt die <a href={AGPL} target="_blank" rel="noopener">GNU Affero General Public License 3.0</a> (AGPL-3.0). Diese Seite fasst zusammen, was das für dich heißt.</p>

      <h2>1. Lizenz</h2>
      <p>Plush wird von {op('name', 'Name')} (nachfolgend „wir“) entwickelt und unter der AGPL-3.0 veröffentlicht. Den Quellcode und den vollständigen Lizenztext findest du auf <a href={REPO} target="_blank" rel="noopener">GitHub</a>. Maßgeblich ist der Lizenztext; diese Seite ersetzt ihn nicht.</p>
      <p>Kurz gesagt: Du darfst Plush kostenlos nutzen, auch in deiner Firma, den Code lesen, anpassen und weitergeben. Gibst du Plush oder eine veränderte Fassung weiter oder bietest du eine veränderte Fassung anderen über ein Netzwerk an, musst du ihnen den Quellcode unter derselben Lizenz zugänglich machen.</p>

      <h2>2. Selbst betreiben</h2>
      <p>Plush betreibst du selbst. Wir stellen keine Server bereit und hosten Plush nicht für dich. Für den Betrieb brauchst du einen eigenen Server oder Mac mit Docker sowie einen eigenen Zugang zu einem KI-Anbieter (zum Beispiel ein Claude-Abo oder einen API-Key von Anthropic). Die Kosten dafür und die Bedingungen dieser Anbieter liegen bei dir.</p>

      <h2>3. Updates</h2>
      <p>Neue Versionen veröffentlichen wir kostenlos. Einen Anspruch auf Updates oder neue Funktionen gibt es nicht. Updates spielst du selbst ein (Befehl <code>plush update</code> oder per Klick in Plush).</p>

      <h2>4. Deine Verantwortung</h2>
      <p>Du bist für deine Installation verantwortlich: für ihre Sicherheit, für Backups und dafür, wen du einlädst. Agenten führen Aktionen nach außen (zum Beispiel E-Mails senden) erst nach deiner Freigabe aus; was du freigibst, verantwortest du. Verarbeitest du mit Plush personenbezogene Daten, bist du dafür im Sinne der DSGVO verantwortlich.</p>

      <h2>5. Gewährleistung und Haftung</h2>
      <p>Wir überlassen dir Plush unentgeltlich. Es gelten die Gewährleistungs- und Haftungsausschlüsse der AGPL-3.0 (Abschnitte 15 und 16), soweit das Gesetz sie zulässt. Unberührt bleibt unsere Haftung bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit sowie nach dem Produkthaftungsgesetz. Plush ist ein Werkzeug, das mit KI arbeitet. Ergebnisse von KI-Modellen können falsch sein; prüfe sie, bevor du dich auf sie verlässt.</p>

      <h2>6. Schluss</h2>
      <p>Es gilt deutsches Recht. Bist du Verbraucher, bleiben die zwingenden Verbraucherschutzvorschriften deines Wohnsitzlandes unberührt. Sollte eine Bestimmung unwirksam sein, bleibt der Rest wirksam.</p>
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

      <h2>5. “Need help?” contact form</h2>
      <p>If you send us a request through the form, we store your name (optional), email address, topic, message and the page you were on. The data is stored with Supabase in a data center in Frankfurt am Main, Germany. We receive an email notification via Resend (Resend, Inc., USA). We use the data only to answer your request and delete it once it is resolved and no retention obligation applies. The legal basis is Art. 6(1)(b) GDPR (requests about a contract) or Art. 6(1)(f) GDPR (general requests).</p>

      <h2>6. Installation and updates</h2>
      <p>You download the install script from useplush.com and the program files (Docker images) from GitHub (ghcr.io, GitHub Inc., USA). Vercel and GitHub see your server's IP address in the process. Plush sends no further data to us. The source code is public on GitHub.</p>

      <h2>7. Plush on your server</h2>
      <p>Plush runs entirely with you. You are responsible for all data you process in it. Plush sends requests to the AI providers and services you connect yourself (for example Anthropic, Composio, Resend, Twilio); their terms apply.</p>

      <h2>8. Your rights</h2>
      <p>You have the right to access, rectification, erasure, restriction of processing, data portability and to object to processing based on legitimate interests (Art. 15 to 21 GDPR). Write to us at the email address above. You can also lodge a complaint with a data protection supervisory authority.</p>
    </Shell>
  );
}

function LizenzbedingungenEn() {
  return (
    <Shell title="Terms of use">
      <p className="lede">Plush is open source and free. It is licensed under the <a href={AGPL} target="_blank" rel="noopener">GNU Affero General Public License 3.0</a> (AGPL-3.0). This page sums up what that means for you.</p>

      <h2>1. License</h2>
      <p>Plush is developed by {op('name', 'Name')} (“we”) and published under the AGPL-3.0. You’ll find the source code and the full license text on <a href={REPO} target="_blank" rel="noopener">GitHub</a>. The license text is what counts; this page does not replace it.</p>
      <p>In short: you may use Plush for free, including at your company, read the code, change it and share it. If you pass on Plush or a modified version, or offer a modified version to others over a network, you must make the source code available to them under the same license.</p>

      <h2>2. Running it yourself</h2>
      <p>You run Plush yourself. We do not provide servers or host Plush for you. To run it you need your own server or Mac with Docker and your own access to an AI provider (for example a Claude plan or an Anthropic API key). Their costs and terms are your responsibility.</p>

      <h2>3. Updates</h2>
      <p>We publish new versions for free. There is no entitlement to updates or new features. You install updates yourself (command <code>plush update</code> or with one click in Plush).</p>

      <h2>4. Your responsibility</h2>
      <p>You are responsible for your installation: its security, backups and who you invite. Agents only carry out outward actions (for example sending emails) after your approval; you are responsible for what you approve. If you process personal data with Plush, you are the controller under the GDPR.</p>

      <h2>5. Warranty and liability</h2>
      <p>We provide Plush free of charge. The disclaimer of warranty and limitation of liability in the AGPL-3.0 (sections 15 and 16) apply to the extent permitted by law. Our liability for intent and gross negligence, for injury to life, body or health and under the German Product Liability Act remains unaffected. Plush is a tool that works with AI. Output from AI models can be wrong; check it before you rely on it.</p>

      <h2>6. Final provisions</h2>
      <p>German law applies. If you are a consumer, the mandatory consumer protection rules of your country of residence remain unaffected. If any provision is invalid, the rest remains valid.</p>
    </Shell>
  );
}

export const Impressum = () => (en ? <ImpressumEn /> : <ImpressumDe />);
export const Datenschutz = () => (en ? <DatenschutzEn /> : <DatenschutzDe />);
export const Lizenzbedingungen = () => (en ? <LizenzbedingungenEn /> : <LizenzbedingungenDe />);
