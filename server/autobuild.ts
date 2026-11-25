/* Baut die Oberfläche bei jeder Änderung unter web/ neu, solange der Server läuft.
   Aus mit TEAMWERK_AUTOBUILD=0 oder NODE_ENV=production.
   Es läuft höchstens ein Watcher pro Projektordner (Lock mit PID), damit sich
   mehrere Server-Instanzen nicht gegenseitig den dist-Ordner überschreiben. */
import fs from 'node:fs';
import path from 'node:path';

const LOCK = path.resolve('node_modules/.cache/teamwerk-autobuild.pid');

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function takeLock(): boolean {
  try {
    const other = Number(fs.readFileSync(LOCK, 'utf8'));
    if (other && other !== process.pid && alive(other)) return false;
  } catch { /* kein Lock vorhanden */ }
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  fs.writeFileSync(LOCK, String(process.pid));
  const release = () => { try { if (Number(fs.readFileSync(LOCK, 'utf8')) === process.pid) fs.unlinkSync(LOCK); } catch { /* egal */ } };
  process.on('exit', release); // bei kill bleibt die Datei liegen; die PID-Prüfung oben erkennt das
  return true;
}

export async function startAutobuild() {
  if (process.env.TEAMWERK_AUTOBUILD === '0' || process.env.NODE_ENV === 'production') return;
  if (!takeLock()) { console.log('Auto-Build: läuft schon in einem anderen Prozess.'); return; }
  try {
    const { build } = await import('vite');
    const watcher = await build({ configFile: path.resolve('vite.config.ts'), logLevel: 'warn', build: { watch: {} } });
    if (!watcher || !('on' in watcher)) return;
    let t0 = 0;
    watcher.on('event', (e: { code: string; error?: Error }) => {
      if (e.code === 'START') t0 = Date.now();
      if (e.code === 'END') console.log(`Auto-Build: Oberfläche neu gebaut (${Date.now() - t0} ms)`);
      if (e.code === 'ERROR') console.error('Auto-Build fehlgeschlagen:', e.error?.message ?? e.error);
    });
    console.log('Auto-Build: beobachtet web/ und baut bei Änderungen neu.');
  } catch (err) {
    console.error('Auto-Build konnte nicht starten:', (err as Error).message);
  }
}
