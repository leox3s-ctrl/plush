import type { Dict } from '../../../web/src/i18n/core.ts';

/** Englisch für Selbst-Hosten (server/selfhost.ts, Wege in server/index.ts, Sperrtext im Gateway). */
const en: Dict = {
  'Auf diesem Server ist noch kein Lizenzschlüssel hinterlegt. Setz das Passwort im Terminal zurück.': 'No license key is stored on this server yet. Reset the password in the terminal.',
  'Der Lizenzschlüssel passt nicht zu diesem Server.': 'This license key does not match this server.',
  'Für {who} gibt es auf diesem Server kein Konto.': 'There is no account for {who} on this server.',
  'Diese E-Mail-Adresse wird nicht akzeptiert.': 'This email address isn’t accepted.',
  'Das Passwort braucht mindestens {n} Zeichen.': 'The password needs at least {n} characters.',
  'Für diese E-Mail gibt es schon ein Konto. Melde dich an.': 'There’s already an account for this email. Please sign in.',
  'Für {who} gibt es keine Einladung. Bitte jemanden mit Admin-Rechten, dich unter „Mitglieder“ einzuladen.': 'There’s no invitation for {who}. Ask someone with admin rights to invite you under “Members”.',
  'Zu viele Versuche. Warte kurz und versuch es dann noch einmal.': 'Too many attempts. Wait a moment and try again.',
  'Zu diesem Mitglied gibt es kein Konto.': 'There’s no account for this member.',
  'Den Lizenzschlüssel tragen nur Admins ein.': 'Only admins can enter the license key.',
  'Dieser Lizenzschlüssel ist ungültig. Kopier ihn bitte vollständig von der Seite nach dem Kauf (er beginnt mit PLUSH1.).': 'This license key is invalid. Please copy it in full from the page after purchase (it starts with PLUSH1.).',
  'Für dieses Plush fehlt noch der Lizenzschlüssel.': 'This Plush still needs a license key.',
  'Plush ist noch nicht freigeschaltet. Mit der Lizenz geht es sofort los.': 'Plush isn’t unlocked yet. With the license you can start right away.',
  'Aktualisieren dürfen nur Admins.': 'Only admins can update.',
  'Update per Klick gibt es nur im Docker-Image.': 'One-click updates only work in the Docker image.',
  'Plush wurde nicht mit install.sh installiert. Bitte auf dem Server aktualisieren: plush update': 'Plush wasn’t installed with install.sh. Please update on the server: plush update',
  'Diese Plush-Version ist nach deinem Update-Jahr erschienen.': 'This Plush version was released after your update year.',
  'Diese Version ist nach deinem Update-Jahr erschienen. Mit einem neuen Lizenzschlüssel geht es weiter.': 'This version was released after your update year. A new license key lets you continue.',
};

export default en;
