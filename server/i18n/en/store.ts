import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/store.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'Hauptgespräch': 'Main chat',
  'Wenn eine App den Webhook aufruft': 'When an app calls the webhook',
  'Alle {n} Stunden von {time} bis {until}': 'Every {n} hours from {time} to {until}',
  'Alle {n} Stunden ab {time}': 'Every {n} hours from {time}',
  'Jede volle Stunde von {time} bis {until}': 'Every hour on the hour from {time} to {until}',
  'Jede volle Stunde': "Every hour on the hour",
  'Täglich um {time}': 'Daily at {time}',
  'Werktags um {time}': 'Weekdays at {time}',
  'Jeden {day} um {time}': 'Every {day} at {time}',
  'Am letzten Tag des Monats um {time}': 'On the last day of the month at {time}',
  'Sonntag': 'Sunday',
  'Montag': 'Monday',
  'Dienstag': 'Tuesday',
  'Mittwoch': 'Wednesday',
  'Donnerstag': 'Thursday',
  'Freitag': 'Friday',
  'Samstag': 'Saturday',
  'legt Automation an: {name}': 'creates automation: {name}',
};
export default en;
