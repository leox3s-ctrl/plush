import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/composio.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'Anmeldung direkt beim Dienst, ohne Passwort oder Schlüssel in Teamwerk. Die Zugriffe laufen über den Dienst Composio (USA); Teamwerk speichert keine Zugangsdaten.': 'Sign in directly with the service, no password or key in Plush. Access runs through Composio (USA); Plush doesn\'t store any credentials.',
  'Composio ist gerade nicht erreichbar. Versuch es gleich noch einmal.': 'Composio can\'t be reached right now. Try again in a moment.',
  'Composio lehnt den Schlüssel dieses Servers ab (COMPOSIO_API_KEY).': 'Composio rejects this server\'s key (COMPOSIO_API_KEY).',
  'Composio hat die Anfrage abgelehnt. Die Details stehen im Server-Log.': 'Composio rejected the request. The details are in the server log.',
  'Composio hat keine Anmeldung für diesen Dienst angelegt.': 'Composio didn\'t set up a sign-in for this service.',
  'Die Anmeldung über Composio ist auf diesem Server nicht eingerichtet.': 'Sign-in through Composio isn\'t set up on this server.',
  'Composio hat keinen Anmeldelink geliefert.': 'Composio didn\'t return a sign-in link.',
  'Diese Anmeldung ist abgelaufen oder unbekannt. Starte sie neu.': 'This sign-in has expired or is unknown. Start it again.',
  'Die Rückmeldung passt nicht zu dieser Anmeldung. Starte sie neu.': 'The response doesn\'t match this sign-in. Start it again.',
  'Die Anmeldung bei {name} wurde abgebrochen.': 'Sign-in to {name} was canceled.',
  'Die Anmeldung bei {name} ist nicht fertig geworden. Starte sie neu.': 'Sign-in to {name} didn\'t finish. Start it again.',
  'Die Verbindung gibt es nicht mehr.': 'This connection no longer exists.',
  'Du hast dich mit {email} angemeldet, diese Verbindung gehört aber zu {account}. Melde dich mit dem richtigen Konto an.': 'You signed in as {email}, but this connection belongs to {account}. Sign in with the right account.',
  'verbindet {name}': 'connects {name}',
  'Der Zugriff auf {name} ist abgelaufen oder wurde widerrufen. Bitte neu anmelden.': 'Access to {name} has expired or was revoked. Please sign in again.',
  'Composio war nicht erreichbar, der Zugriff ist dort noch nicht entfernt. Du kannst ihn unter myaccount.google.com/permissions selbst entziehen.': 'Composio couldn\'t be reached, so access hasn\'t been removed there yet. You can revoke it yourself at myaccount.google.com/permissions.',
  'Composio war nicht erreichbar, der Zugriff ist dort noch nicht entfernt. Du kannst ihn in den Kontoeinstellungen von {name} selbst entziehen.': 'Composio couldn\'t be reached, so access hasn\'t been removed there yet. You can revoke it yourself in your {name} account settings.',
  'Composio war nicht erreichbar, der Zugriff ist dort noch nicht entfernt. Du kannst ihn in den Kontoeinstellungen des Dienstes selbst entziehen.': 'Composio couldn\'t be reached, so access hasn\'t been removed there yet. You can revoke it yourself in the service\'s account settings.',
};
export default en;
