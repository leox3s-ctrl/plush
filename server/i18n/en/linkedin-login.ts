import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/linkedin-login.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'LinkedIn ist gerade nicht erreichbar. Versuch es gleich noch einmal.': "Can't reach LinkedIn right now. Try again in a moment.",
  'E-Mail oder Passwort stimmt nicht.': 'Email or password is wrong.',
  'Der Code stimmt nicht oder ist abgelaufen. Prüf die E-Mail von LinkedIn und gib den neuesten Code ein.': 'The code is wrong or has expired. Check the email from LinkedIn and enter the newest code.',
  'LinkedIn meldet zu viele Anmeldeversuche. Warte eine Weile, bevor du es noch einmal versuchst.': 'LinkedIn reports too many sign-in attempts. Wait a while before you try again.',
  'LinkedIn lässt die Anmeldung von diesem Server aus nicht zu. Melde dich im Browser an und füg stattdessen das Cookie ein.': "LinkedIn doesn't allow signing in from this server. Sign in in your browser and paste the cookie instead.",
  'LinkedIn verlangt eine Sicherheitsprüfung (z. B. ein Captcha), die Teamwerk nicht selbst löst. Melde dich im Browser bei LinkedIn an und füg stattdessen das li_at-Cookie ein.': "LinkedIn wants a security check (like a captcha) that Plush can't solve by itself. Sign in to LinkedIn in your browser and paste the li_at cookie instead.",
  'Die Anmeldeseite von LinkedIn sieht anders aus als erwartet. Nimm vorerst den Weg über das Cookie.': "LinkedIn's sign-in page looks different than expected. Use the cookie for now.",
  'Die Anmeldung hat zu lange gedauert. Fang noch einmal mit E-Mail und Passwort an.': 'Signing in took too long. Start again with email and password.',
  'Die Bestätigung in der LinkedIn-App ist noch nicht angekommen. Tipp in der App auf „Ja, ich bin es“ und versuch es dann noch einmal.': 'The confirmation in the LinkedIn app hasn\'t arrived yet. Tap "Yes, it\'s me" in the app, then try again.',
  'E-Mail und Passwort fehlen.': 'Email and password are missing.',
  'Der Code hat sechs Ziffern.': 'The code has six digits.',
  'Hier wartet LinkedIn auf die Bestätigung in der App, nicht auf einen Code.': 'LinkedIn is waiting for the confirmation in the app here, not for a code.',
  'Hier wartet LinkedIn auf einen Code.': 'LinkedIn is waiting for a code here.',
};
export default en;
