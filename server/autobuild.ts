/* Rebuilds the UI on every change under web/ while the server is running.
   Off with TEAMWERK_AUTOBUILD=0 or NODE_ENV=production.
   At most one watcher runs per project folder (lock with PID), so that
   several server instances don't overwrite each other's dist folder. */
import fs from 'node:fs';
import path from 'node:path';

const LOCK = path.resolve('node_modules/.cache/teamwerk-autobuild.pid');

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function takeLock(): boolean {
  try {
    const other = Number(fs.readFileSync(LOCK, 'utf8'));
    if (other && other !== process.pid && alive(other)) return false;
  } catch { /* no lock present */ }
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  fs.writeFileSync(LOCK, String(process.pid));
  const release = () => { try { if (Number(fs.readFileSync(LOCK, 'utf8')) === process.pid) fs.unlinkSync(LOCK); } catch { /* doesn't matter */ } };
  process.on('exit', release); // on kill the file stays behind; the PID check above detects that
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
