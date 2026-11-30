import type { Dict } from '../../../web/src/i18n/core.ts';

/** English for self-hosting (server/selfhost.ts, routes in server/index.ts, update). */
const en: Dict = {
  'Der Einrichtungs-Code stimmt nicht.': 'The setup code is wrong.',
  'Für das erste Konto brauchst du den Einrichtungs-Code. Er steht am Ende der Installation und im Log: plush logs': 'The first account needs the setup code. It’s shown at the end of the installation and in the log: plush logs',
  '{who} ist schon im Team, hat hier aber kein Konto. Bitte jemanden mit Admin-Rechten, dich unter „Mitglieder“ zu entfernen und neu einzuladen.': '{who} is already on the team but has no account here. Ask someone with admin rights to remove you under “Members” and invite you again.',
  'Diese E-Mail-Adresse wird nicht akzeptiert.': 'This email address isn’t accepted.',
  'Das Passwort braucht mindestens {n} Zeichen.': 'The password needs at least {n} characters.',
  'Für diese E-Mail gibt es schon ein Konto. Melde dich an.': 'There’s already an account for this email. Please sign in.',
  'Für {who} gibt es keine Einladung. Bitte jemanden mit Admin-Rechten, dich unter „Mitglieder“ einzuladen.': 'There’s no invitation for {who}. Ask someone with admin rights to invite you under “Members”.',
  'Ein neues Passwort setzt der Betreiber im Terminal: docker compose exec plush npm run passwort -- <email>': 'The operator sets a new password in the terminal: docker compose exec plush npm run passwort -- <email>',
  'Zu viele Versuche. Warte kurz und versuch es dann noch einmal.': 'Too many attempts. Wait a moment and try again.',
  'Zu diesem Mitglied gibt es kein Konto.': 'There’s no account for this member.',
  'Aktualisieren dürfen nur Admins.': 'Only admins can update.',
  'Update per Klick gibt es nur im Docker-Image.': 'One-click updates only work in the Docker image.',
  'Plush wurde nicht mit install.sh installiert. Bitte auf dem Server aktualisieren: plush update': 'Plush wasn’t installed with install.sh. Please update on the server: plush update',
};

export default en;
