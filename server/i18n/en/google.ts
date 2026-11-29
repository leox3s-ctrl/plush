import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/google.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'Anmeldung über Google, kein Passwort. Die Zugriffe laufen über den Dienst Composio (USA); Teamwerk speichert keine Google-Zugangsdaten.': 'Sign in with Google, no password. Access runs through Composio (USA); Plush doesn\'t store any Google credentials.',
  'Die Anmeldung mit Google ist hier noch nicht freigeschaltet. Bis dahin klappt Gmail über „E-Mail-Postfach“ mit einem App-Passwort.': 'Sign-in with Google isn\'t enabled here yet. Until then, Gmail works through "Email mailbox" with an app password.',
  'Google lehnt ab ({status}).': 'Google refused ({status}).',
  'Diese Verbindung meldet sich nicht über Google an.': 'This connection doesn\'t sign in through Google.',
  'Diese Anmeldung ist abgelaufen oder unbekannt. Starte sie neu.': 'This sign-in has expired or is unknown. Start it again.',
  'Du hast den Zugriff auf Gmail nicht erlaubt. Starte die Anmeldung neu und setz bei Gmail das Häkchen.': 'You didn\'t allow access to Gmail. Start the sign-in again and check the Gmail box.',
  'Google hat keinen Refresh-Token geschickt. Starte die Anmeldung neu.': 'Google didn\'t send a refresh token. Start the sign-in again.',
  'Google hat keine E-Mail-Adresse geliefert.': 'Google didn\'t provide an email address.',
  'Die Verbindung gibt es nicht mehr.': 'This connection no longer exists.',
  'Du hast dich mit {email} angemeldet, diese Verbindung gehört aber zu {account}. Melde dich mit dem richtigen Konto an.': 'You signed in as {email}, but this connection belongs to {account}. Sign in with the right account.',
  '{err} Bei Google-Workspace-Konten muss der Admin IMAP erlauben.': '{err} For Google Workspace accounts, the admin has to allow IMAP.',
  'verbindet Gmail {email}': 'connects Gmail {email}',
  'Gmail ist nicht mehr angemeldet. Der Mensch muss sich unter „Verbindungen“ neu bei Google anmelden.': 'Gmail is no longer signed in. The human needs to sign in to Google again under "Connections".',
  'Gmail wurde inzwischen getrennt.': 'Gmail has been disconnected in the meantime.',
  'Der Google-Zugriff ist abgelaufen oder wurde widerrufen. Bitte neu anmelden.': 'Google access has expired or was revoked. Please sign in again.',
  'Google lehnt die Erneuerung des Zugriffs ab: {msg}': 'Google refuses to renew access: {msg}',
  'Google ist gerade nicht erreichbar. Versuch es gleich noch einmal.': 'Google can\'t be reached right now. Try again in a moment.',
  'Google war nicht erreichbar, der Zugriff ist dort noch nicht widerrufen. Entferne Teamwerk unter myaccount.google.com/permissions.': 'Google couldn\'t be reached, so access hasn\'t been revoked there yet. Remove the app\'s access at myaccount.google.com/permissions.',
};
export default en;
