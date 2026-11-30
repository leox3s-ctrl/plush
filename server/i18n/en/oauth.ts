import type { Dict } from "../../../web/src/i18n/core.ts";

/** English for server/oauth.ts. Keys = German text exactly as in the code. */
const en: Dict = {
  'Der Dienst antwortet nicht. Stimmt die Adresse?': "The service isn't responding. Is the address correct?",
  'Dieser Dienst bietet keine Anmeldung per OAuth an. Trag stattdessen einen Token ein.': "This service doesn't offer OAuth sign-in. Enter a token instead.",
  'Plush konnte sich bei diesem Dienst nicht als App registrieren.': "Plush couldn't register as an app with this service.",
  'Anmeldung abgelehnt ({status}).': 'Sign-in rejected ({status}).',
  'Dieser Dienst erlaubt keine Selbstregistrierung. Leg dort eine App an und trag Client-ID und Secret ein.': "This service doesn't allow self-registration. Create an app there and enter the client ID and secret.",
  'Die Verbindung gibt es nicht mehr.': 'This connection no longer exists.',
  'Diese Anmeldung ist abgelaufen oder unbekannt. Starte sie neu.': 'This sign-in has expired or is unknown. Start it again.',
  'verbindet {name}': 'connects {name}',
  'Anmeldung abgelaufen. Bitte neu anmelden.': 'Sign-in expired. Please sign in again.',
  'Der Header-Name darf nur Buchstaben, Ziffern und Bindestriche enthalten, z. B. x-api-key.': 'The header name may only contain letters, digits, and hyphens, e.g. x-api-key.',
  'Den Header „{name}“ setzt Plush selbst. Nimm einen anderen.': 'Plush sets the header “{name}” itself. Use a different one.',
  'Der Dienst nennt eine unsichere Anmeldeadresse (nur https ist erlaubt).': 'The service names an unsafe sign-in address (only https is allowed).',
};
export default en;
