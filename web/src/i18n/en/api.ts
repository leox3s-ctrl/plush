import type { Dict } from "../core";

/** Englisch für web/src/api.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'Kein Zugang.': 'No access.',
  'Der Server ist gerade nicht erreichbar. Prüf deine Verbindung.': "Can't reach the server right now. Check your connection.",
  'Das hat nicht geklappt.': "That didn't work.",
  'gerade eben': 'just now',
  '{n} Min.': '{n} min',
  'vor {n} Min.': '{n} min ago',
  '{n} Std.': '{n} hr',
  'vor {n} Std.': '{n} hr ago',
  'heute {time}': 'today {time}',
  'morgen {time}': 'tomorrow {time}',
  'gestern {time}': 'yesterday {time}',
  'Sonntag': 'Sunday',
  'Montag': 'Monday',
  'Dienstag': 'Tuesday',
  'Mittwoch': 'Wednesday',
  'Donnerstag': 'Thursday',
  'Freitag': 'Friday',
  'Samstag': 'Saturday',
  'Wenn eine App den Webhook aufruft': 'When an app calls the webhook',
  'Alle {n} Stunden von {time} bis {until}': 'Every {n} hours from {time} to {until}',
  'Alle {n} Stunden ab {time}': 'Every {n} hours from {time}',
  'Jede volle Stunde von {time} bis {until}': 'Every hour on the hour from {time} to {until}',
  'Jede volle Stunde': "Every hour on the hour",
  'Täglich um {time}': 'Daily at {time}',
  'Werktags um {time}': 'Weekdays at {time}',
  'Jeden {day} um {time}': 'Every {day} at {time}',
  'Am letzten Tag des Monats um {time}': 'On the last day of the month at {time}',
  'Hauptgespräch': 'Main conversation',
};
export default en;
