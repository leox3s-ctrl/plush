import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/mail.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'Für dieses Postfach ist kein Passwort hinterlegt. Der Mensch muss es unter „Verbindungen“ eintragen.': 'No password is saved for this mailbox. The human needs to enter it under "Connections".',
  'Der IMAP-Server fehlt oder ist ungültig, z. B. imap.gmx.net.': 'The IMAP server is missing or invalid, e.g. imap.gmail.com.',
  'Der IMAP-Port ist ungültig (meist 993).': 'The IMAP port is invalid (usually 993).',
  'Der Benutzername fehlt (meist deine E-Mail-Adresse).': 'The username is missing (usually your email address).',
  'Der SMTP-Server ist ungültig, z. B. mail.gmx.net.': 'The SMTP server is invalid, e.g. smtp.gmail.com.',
  'Der SMTP-Port ist ungültig (meist 465 oder 587).': 'The SMTP port is invalid (usually 465 or 587).',
  'Die Absenderadresse ist ungültig.': 'The sender address is invalid.',
  'Zum Senden brauche ich eine Absenderadresse, weil der Benutzername keine E-Mail-Adresse ist.': 'To send, I need a sender address because the username isn\'t an email address.',
  'Anmeldung abgelehnt: Benutzername oder Passwort stimmt nicht. Viele Anbieter (Gmail, iCloud, Yahoo, oft auch GMX und Web.de) verlangen ein App-Passwort oder dass IMAP in den Einstellungen eingeschaltet ist.': 'Sign-in refused: the username or password is wrong. Many providers (Gmail, iCloud, Yahoo, Outlook) require an app password or IMAP to be turned on in their settings.',
  'Server nicht gefunden. Prüf den Servernamen.': 'Server not found. Check the server name.',
  'Der Server lehnt die Verbindung ab. Prüf den Port (IMAP meist 993, SMTP 465 oder 587).': 'The server refuses the connection. Check the port (IMAP usually 993, SMTP 465 or 587).',
  'Das TLS-Zertifikat des Servers ist ungültig. Teamwerk verbindet sich nur verschlüsselt mit gültigem Zertifikat.': 'The server\'s TLS certificate is invalid. Plush only connects encrypted, with a valid certificate.',
  'Der Server bietet auf diesem Port keine Verschlüsselung an. Nimm Port 993 (IMAP) bzw. 465 (SMTP).': 'The server doesn\'t offer encryption on this port. Use port 993 (IMAP) or 465 (SMTP).',
  'Keine Antwort vom Server (Zeitüberschreitung). Prüf Servername und Port.': 'No response from the server (timeout). Check the server name and port.',
  'Unbekannter Fehler.': 'Unknown error.',
  'Der Server lehnt die Anmeldung mit dem Google-Zugriff ab.': 'The server refuses sign-in with the Google access.',
  'Gmail lehnt den Google-Zugriff ab. Der Mensch muss sich unter „Verbindungen“ neu bei Google anmelden.': 'Gmail refuses the Google access. The human needs to sign in to Google again under "Connections".',
  // Schritte und Freigabe-Karten (MAIL_TOOLS)
  'Ordner ansehen': 'View folders',
  'Postfach durchsuchen': 'Search mailbox',
  'E-Mail lesen': 'Read email',
  'Anhang speichern': 'Save attachment',
  'E-Mails markieren': 'Mark emails',
  'E-Mails verschieben': 'Move emails',
  'Entwurf anlegen': 'Create draft',
  'E-Mail senden': 'Send email',
  // Entwurf auf der Freigabe-Karte
  'Von:': 'From:',
  'An:': 'To:',
  'Betreff:': 'Subject:',
  '(ohne Betreff)': '(no subject)',
  'Anhänge:': 'Attachments:',
  'Antwort auf:': 'Reply to:',
  'E-Mail an {to} senden?': 'Send email to {to}?',
  'E-Mail an {to}': 'Email to {to}',
  'Geht raus über {host} als {from}.': 'Sent via {host} as {from}.',
};
export default en;
