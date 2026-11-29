/**
 * Selbst gehostet: Gibt es auf ghcr.io ein neueres Image? (Hinweis „Neue Version verfügbar“ für Admins.)
 *
 * Das Image trägt seine Version als PLUSH_VERSION (Commit, gesetzt von .github/workflows/images.yml) und als
 * Label org.opencontainers.image.revision. Hier wird alle 6 Stunden das Label von :latest gelesen (ohne Anmeldung,
 * die Pakete sind öffentlich). Unterscheidet es sich, gibt es ein Update. Es geht nichts über den Kunden nach außen
 * außer dieser Abfrage bei ghcr.io. Ohne Image-Version (lokal, gemeinsamer Server) ist alles aus.
 */
import { spawn } from 'node:child_process';
import { SELFHOST } from './selfhost.ts';

const REPO = process.env.PLUSH_UPDATE_REPO || 'leox3s-ctrl/plush';
export const VERSION = (process.env.PLUSH_VERSION ?? '').trim();
const ON = SELFHOST && !!VERSION && VERSION !== 'dev' && process.env.PLUSH_UPDATE_CHECK !== '0';
const ARCH = process.arch === 'arm64' ? 'arm64' : 'amd64';
const ACCEPT = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', ');

/** run: Update per Klick läuft (Schritt) oder ist gescheitert (error). canRun: über install.sh installiert, Klick möglich. */
export type UpdateRun = { step: 'pull' | 'restart' | 'error'; failed?: 'pull' | 'restart'; error?: string; startedAt: number };
export type UpdateInfo = { on: boolean; current: string; latest?: string; latestAt?: string; available: boolean; checkedAt?: number; canRun?: boolean; run?: UpdateRun };
let info: UpdateInfo = { on: ON, current: VERSION, available: false };
export const updateInfo = (): UpdateInfo => ({ ...info, ...(run ? { run } : {}) });

async function latestRevision(): Promise<{ revision?: string; created?: string }> {
  const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const tok = ((await (await get(`https://ghcr.io/token?scope=repository:${REPO}:pull`)).json()) as { token?: string }).token;
  if (!tok) throw new Error('kein Token');
  const auth = { authorization: `Bearer ${tok}`, accept: ACCEPT };
  let m = (await (await get(`https://ghcr.io/v2/${REPO}/manifests/latest`, auth)).json()) as { manifests?: { digest: string; platform?: { os?: string; architecture?: string } }[]; config?: { digest: string } };
  if (m.manifests) {
    const pick = m.manifests.find((x) => x.platform?.os === 'linux' && x.platform?.architecture === ARCH);
    if (!pick) throw new Error(`kein Image für ${ARCH}`);
    m = (await (await get(`https://ghcr.io/v2/${REPO}/manifests/${pick.digest}`, auth)).json()) as typeof m;
  }
  if (!m.config?.digest) throw new Error('kein Config-Blob');
  const cfg = (await (await get(`https://ghcr.io/v2/${REPO}/blobs/${m.config.digest}`, { authorization: `Bearer ${tok}` })).json()) as { created?: string; config?: { Labels?: Record<string, string>; Env?: string[] } };
  const revision = cfg.config?.Labels?.['org.opencontainers.image.revision'] ?? cfg.config?.Env?.find((e) => e.startsWith('PLUSH_VERSION='))?.slice(14);
  return { revision, created: cfg.created };
}

export async function checkUpdate() {
  if (!ON) return info;
  try {
    const { revision, created } = await latestRevision();
    info = { on: true, current: VERSION, latest: revision, latestAt: created, available: !!revision && revision !== 'dev' && revision !== VERSION, checkedAt: Date.now() };
    if (info.available) console.log(`Neue Plush-Version verfügbar (${revision?.slice(0, 7)}). Aktualisieren: plush update`);
  } catch (e) {
    console.warn('Update-Prüfung:', (e as Error).message);
  }
  return info;
}

export function startUpdateCheck() {
  if (!ON) return;
  setTimeout(() => void checkUpdate(), 30_000);
  setInterval(() => void checkUpdate(), 6 * 3600_000).unref();
}

// ---------- Update per Klick ----------
/*
 * Plush läuft als Container der Compose-Anlage aus install.sh (Projekt „plush“, Dienst „plush“) und hat den Docker-Socket.
 * 1. Den eigenen Container über die Compose-Labels finden: Image-Name und Ordner der Anlage (/opt/plush bzw. ~/plush).
 * 2. Neues Image laden, solange Plush noch läuft: Fehler landen so in der Oberfläche.
 * 3. Aus dem NEUEN Image einen Hilfs-Container starten, der `docker compose up -d plush` im Ordner der Anlage ausführt.
 *    Der ersetzt diesen Container, lädt danach das Image der Agenten-Rechner und räumt sich selbst weg (--rm).
 */
let run: UpdateRun | undefined;

function sh(cmd: string, args: string[], timeoutMs = 60_000): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    const tm = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => { clearTimeout(tm); resolve({ code: -1, out, err: e.message }); });
    p.on('close', (code) => { clearTimeout(tm); resolve({ code: code ?? -1, out: out.trim(), err: err.trim() }); });
  });
}

/** Eigener Container laut Compose-Labels: Image und Ordner der Anlage. */
async function ownContainer(): Promise<{ image: string; dir: string } | undefined> {
  const ps = await sh('docker', ['ps', '-q', '--filter', 'label=com.docker.compose.project=plush', '--filter', 'label=com.docker.compose.service=plush'], 15_000);
  const id = ps.code === 0 ? ps.out.split('\n')[0]?.trim() : '';
  if (!id) return undefined;
  // Config.Image ist der Name aus der Compose-Datei (z. B. ghcr.io/…/plush:latest), auch wenn das Tag schon weitergewandert ist.
  const r = await sh('docker', ['inspect', '-f', '{{.Config.Image}}\t{{index .Config.Labels "com.docker.compose.project.working_dir"}}', id], 15_000);
  const [image, dir] = r.code === 0 ? r.out.split('\t') : [];
  return image && dir ? { image, dir } : undefined;
}

let can: boolean | undefined;
async function canRun() {
  if (!ON) return false;
  if (can === undefined) can = !!(await ownContainer());
  return can;
}

export async function startUpdate(): Promise<{ ok: true } | { error: string }> {
  if (!ON) return { error: 'Update per Klick gibt es nur im Docker-Image.' };
  if (run && run.step !== 'error') return { ok: true };
  const me = await ownContainer();
  if (!me) return { error: 'Plush wurde nicht mit install.sh installiert. Bitte auf dem Server aktualisieren: plush update' };
  run = { step: 'pull', startedAt: Date.now() };
  void (async () => {
    const fail = (failed: 'pull' | 'restart', error: string) => { run = { step: 'error', failed, error, startedAt: run?.startedAt ?? Date.now() }; console.warn(`Update (${failed}):`, error); };
    console.log(`Update: lade ${me.image} …`);
    const pull = await sh('docker', ['pull', '-q', me.image], 15 * 60_000);
    if (pull.code !== 0) return fail('pull', pull.err || pull.out || '?');
    run = { step: 'restart', startedAt: run!.startedAt };
    await sh('docker', ['rm', '-f', 'plush-updater'], 15_000);
    const computer = process.env.TEAMWERK_COMPUTER_IMAGE;
    // Kurz warten, damit die Oberfläche „startet neu“ noch abholt, dann ersetzt compose diesen Container.
    const helper = await sh('docker', ['run', '-d', '--rm', '--name', 'plush-updater', '--label', 'plush.updater=1',
      '-v', '/var/run/docker.sock:/var/run/docker.sock', '-v', `${me.dir}:${me.dir}`, '-w', me.dir,
      ...(computer ? ['-e', `COMPUTER_IMAGE=${computer}`] : []),
      // Das Image der Agenten-Rechner ist groß: erst nach dem Neustart laden, Plush ist dann schon wieder da.
      '--entrypoint', 'sh', me.image, '-c', 'sleep 3 && docker compose up -d plush && { [ -z "$COMPUTER_IMAGE" ] || docker pull -q "$COMPUTER_IMAGE"; } ; docker image prune -f >/dev/null'], 60_000);
    if (helper.code !== 0) return fail('restart', helper.err || helper.out || '?');
    console.log('Update: neue Version geladen, Plush startet neu.');
  })();
  return { ok: true };
}

/** Stand für die Oberfläche, inklusive ob der Klick hier geht. */
export async function updateState(): Promise<UpdateInfo> {
  return { ...updateInfo(), canRun: await canRun() };
}
