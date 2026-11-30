import type { Dict } from "../../../web/src/i18n/core.ts";

/** English for server/agentmail.ts. Keys = German text exactly as in the code. */
const en: Dict = {
  'E-Mail': 'Email',
  'Die Agenten dieses Teams bekommen Adressen wie {address}': 'The agents on this team get addresses like {address}',
  'Die Adresse darf nur Kleinbuchstaben, Ziffern, Punkt, Minus und Unterstrich enthalten (2 bis 40 Zeichen).': 'The address can only contain lowercase letters, digits, periods, hyphens, and underscores (2 to 40 characters).',
  '„{name}“ ist für die Domain reserviert.': '"{name}" is reserved for the domain.',
  'Diese Adresse hat schon ein anderer Agent.': 'Another agent already has this address.',
  'Das Ende hinter dem letzten Punkt ist das Kürzel eines anderen Teams. Nimm einen anderen Namen.': 'The part after the last period is another team\'s short name. Pick a different name.',
  'Mail an {to}: dazu gibt es keinen Agenten': 'Email to {to}: there\'s no agent for it',
  'bekommt eine E-Mail von {from}, wacht aber nicht auf ({why})': 'gets an email from {from} but doesn\'t wake up ({why})',
  'von einer eigenen Adresse': 'from one of our own addresses',
  'automatische Mail oder Verteiler': 'automated email or mailing list',
  'mehr als {n} Mails in einer Stunde': 'more than {n} emails in one hour',
  'Von:': 'From:',
  'An:': 'To:',
  'Betreff:': 'Subject:',
  'Anhänge:': 'Attachments:',
  'Antwort auf:': 'Reply to:',
  'E-Mail an {to} senden?': 'Send email to {to}?',
  'E-Mail an {to}': 'Email to {to}',
  'Geht raus als {from}.': 'Sent as {from}.',
  'schickt eine E-Mail an {to}: {subject}': 'sends an email to {to}: {subject}',
  'Schaut in seinen Posteingang': 'Checks the inbox',
  'Liest eine E-Mail': 'Reads an email',
  'Schreibt eine E-Mail an {to}': 'Writes an email to {to}',
  'Schreibt eine E-Mail': 'Writes an email',
  "Absender nicht bestätigt": "sender not verified",
  "mehr als {n} Weckrufe heute": "more than {n} wake-ups today",
};
export default en;
