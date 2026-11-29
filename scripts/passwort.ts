/**
 * Passwort zurücksetzen (selbst gehostet, eigene Konten aus server/selfhost.ts):
 *   docker compose exec plush npm run passwort -- name@firma.de
 * Setzt ein neues Zufallspasswort, meldet alle Geräte dieses Kontos ab und gibt das Passwort aus.
 * Neue Konten legt es nicht an: Das erste Konto entsteht in Plush selbst (wird Admin), weitere per Einladung.
 */
import { randomBytes } from 'node:crypto';
import { accountExists, setPassword } from '../server/selfhost.ts';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Aufruf: npm run passwort -- name@firma.de');
  process.exit(1);
}
const pw = randomBytes(12).toString('base64url');
if (!accountExists(email)) {
  console.error(`Für ${email} gibt es kein Konto. Neue Konten legst du in Plush an: das erste beim ersten Öffnen, weitere über eine Einladung unter „Mitglieder“.`);
  process.exit(1);
}
setPassword(email, pw);
console.log(`Neues Passwort für ${email}: ${pw}`);
console.log('Gleich anmelden und unter „Passwort ändern“ ein eigenes setzen.');
