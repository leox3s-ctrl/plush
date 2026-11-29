import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/vault.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'nutzt aus dem Tresor: {names}': 'uses from the Vault: {names}',
  'Die Variable {hit} gibt es schon im Eintrag „{name}“.': 'The variable {hit} already exists in the entry “{name}”.',
  'Der Name fehlt.': 'The name is missing.',
  'Der Variablenname darf nur Großbuchstaben, Ziffern und _ enthalten und muss mit einem Buchstaben beginnen.': 'The variable name may only contain capital letters, digits, and _ and must start with a letter.',
  'Das Passwort braucht mindestens 4 Zeichen.': 'The password needs at least 4 characters.',
  'Der Wert braucht mindestens 4 Zeichen.': 'The value needs at least 4 characters.',
  'Der Wert ist zu lang.': 'The value is too long.',
  'legt im Tresor an: {name}': 'adds to the Vault: {name}',
  'Nicht gefunden.': 'Not found.',
  'Der neue Wert braucht mindestens 4 Zeichen.': 'The new value needs at least 4 characters.',
  'ersetzt im Tresor den Wert von: {name}': 'replaces the value in the Vault for: {name}',
  'löscht aus dem Tresor: {name}': 'deletes from the Vault: {name}',
};
export default en;
