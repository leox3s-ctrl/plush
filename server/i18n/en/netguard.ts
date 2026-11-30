import type { Dict } from "../../../web/src/i18n/core.ts";

/** English for server/netguard.ts. Keys = German text exactly as in the code. */
const en: Dict = {
  'Adressen im eigenen Netz (localhost, 192.168 …) gehen auf diesem Server nicht.': "Addresses in the local network (localhost, 192.168 …) don't work on this server.",
  'Der Server „{host}“ wurde nicht gefunden.': 'The server “{host}” was not found.',
  'Bitte gib die Adresse vollständig an, mit https:// am Anfang.': 'Please enter the full address, starting with https://.',
  'Benutzername und Passwort gehören nicht in die Adresse.': "Username and password don't belong in the address.",
  'Zu viele Weiterleitungen.': 'Too many redirects.',
};
export default en;
