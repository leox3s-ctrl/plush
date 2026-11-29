import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/groups.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'Gruppe: {title}': 'Group chat: {title}',
  'Die Runde ist an ihrer Länge angekommen. Du bist dran.': 'The round has reached its length limit. Your turn.',
  'Runde angehalten.': 'Round stopped.',
  '{name} ist ausgefallen, die Runde ist beendet.': '{name} dropped out, the round has ended.',
  'schreibt in der Gruppe „{title}“: {text}': 'writes in the group chat “{title}”: {text}',
  'Wähle mindestens zwei Agenten.': 'Pick at least two agents.',
  'Höchstens {n} Agenten pro Gruppe.': 'At most {n} agents per group chat.',
  'Nur ein Mitglied kann die Moderation haben.': 'Only one member can be the moderator.',
  'startet die Gruppe „{title}“ mit {names}': 'starts the group chat “{title}” with {names}',
  'In dieser Gruppe läuft gerade eine Runde. Halte sie zuerst an.': 'A round is running in this group chat. Stop it first.',
  'Ein Mitglied schreibt gerade noch. Halte die Runde zuerst an.': 'A member is still writing. Stop the round first.',
  'löscht die Gruppe „{title}“': 'deletes the group chat “{title}”',
};
export default en;
