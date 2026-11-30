/**
 * Self-hosted: is there a newer image on ghcr.io? (Notice "Neue Version verfügbar" for admins.)
 *
 * The image carries its version as PLUSH_VERSION (commit, set by .github/workflows/images.yml) and as the
 * label org.opencontainers.image.revision. Here the label of :latest is read every hour (without sign-in,
 * the packages are public). If it differs, there is an update. Nothing about the customer goes out
 * except this query to ghcr.io. Without an image version (local, shared server) all of this is off.
 *
 * Automatic (default, can be switched off under Einstellungen → Allgemein → Updates or with PLUSH_AUTO_UPDATE=0):
 * if a new version is there, Plush installs it itself as if by click. But only once it is at least
 * 30 minutes old (several releases shortly after each other only trigger one restart) and no
 * agent is working. If an attempt fails, that stays until the next restart or click.
 *
 * Signature: before installing, the new image is pinned by its digest and checked with cosign (keyless, Sigstore).
 * Only images signed by .github/workflows/images.yml on main are accepted; otherwise no update, log line and a
 * notice in the UI (run.failed = 'verify'). Images from before 30.11.2026 have no signature: older installations
 * (whose update.ts doesn't check yet) still take the first signed image, from then on only signed ones come.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SELFHOST } from './selfhost.ts';
import { db, save } from './store.ts';

const REPO = process.env.PLUSH_UPDATE_REPO || 'useplush/plush';
export const VERSION = (process.env.PLUSH_VERSION ?? '').trim();
const ON = SELFHOST && !!VERSION && VERSION !== 'dev' && process.env.PLUSH_UPDATE_CHECK !== '0';
const ARCH = process.arch === 'arm64' ? 'arm64' : 'amd64';
/** Auto-update: the team's setting, unless the operator switched it off via the environment. */
const AUTO_ENV = process.env.PLUSH_AUTO_UPDATE !== '0';
export const autoOn = () => AUTO_ENV && db.settings.autoUpdate !== false;
/** How old a version must be before it comes automatically (minutes, PLUSH_AUTO_UPDATE_MIN). */
const SETTLE_MS = (Number(process.env.PLUSH_AUTO_UPDATE_MIN) || 30) * 60_000;
/** Who may sign images (keyless cosign signature from GitHub Actions, see images.yml). */
const SIGNER = process.env.PLUSH_UPDATE_SIGNER || '^https://github\\.com/leox3s-ctrl/plush/\\.github/workflows/images\\.yml@refs/heads/main$';
const ISSUER = 'https://token.actions.githubusercontent.com';
/** Signature check switched off by the operator (own, unsigned image builds). Default: on. */
const VERIFY = process.env.PLUSH_UPDATE_VERIFY !== '0';
const ACCEPT = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', ');

/** run: update by click is running (step) or has failed (error). canRun: installed via install.sh, click possible. */
export type UpdateRun = { step: 'pull' | 'restart' | 'error'; failed?: 'pull' | 'verify' | 'restart'; error?: string; startedAt: number };
export type UpdateInfo = { on: boolean; current: string; latest?: string; latestAt?: string; available: boolean; checkedAt?: number; canRun?: boolean; run?: UpdateRun;
  /** auto: installs new versions itself; autoLocked: off via PLUSH_AUTO_UPDATE=0, can't be changed in the UI. */
  auto?: boolean; autoLocked?: boolean };
let info: UpdateInfo = { on: ON, current: VERSION, available: false };
/** Newer version found? Any version other than the running one counts as an update. */
const judged = (i: UpdateInfo): UpdateInfo => ({ ...i, available: !!i.latest && i.latest !== 'dev' && i.latest !== i.current });
export const updateInfo = (): UpdateInfo => ({ ...judged(info), auto: autoOn(), autoLocked: !AUTO_ENV || undefined, ...(run ? { run } : {}) });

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
  if (!ON) return updateInfo();
  try {
    const { revision, created } = await latestRevision();
    info = judged({ on: true, current: VERSION, latest: revision, latestAt: created, available: false, checkedAt: Date.now() });
    if (info.available) console.log(`Neue Plush-Version verfügbar (${revision?.slice(0, 7)}). Aktualisieren: plush update`);
  } catch (e) {
    console.warn('Update-Prüfung:', (e as Error).message);
  }
  return updateInfo();
}

export function startUpdateCheck() {
  if (!ON) return;
  setTimeout(() => void checkUpdate().then(autoUpdate), 30_000);
  setInterval(() => void checkUpdate().then(autoUpdate), 3600_000).unref();
  // If a version is only waiting for its minimum age or for idle agents, don't wait for the next hour.
  setInterval(() => void autoUpdate(), 10 * 60_000).unref();
}

/** Switch auto-update on or off (Einstellungen → Allgemein → Updates). */
export function setAutoUpdate(on: boolean) {
  db.settings.autoUpdate = on;
  save();
  if (on) void autoUpdate();
  return updateInfo();
}

/** New version there? Then install it ourselves as soon as it is old enough and no agent is working. */
async function autoUpdate() {
  const i = updateInfo();
  // run: an update is already running or has failed; then don't keep trying every hour.
  if (!ON || !autoOn() || !i.available || !i.latest || run) return;
  const born = Date.parse(i.latestAt ?? '') || 0;
  if (born && Date.now() - born < SETTLE_MS) return;
  if (!(await canRun())) return;
  // Don't cut off running agents in the middle of their work. Loaded dynamically: runtime.ts depends on the whole server.
  const { liveText } = await import('./runtime.ts');
  if (Object.keys(liveText()).length) return void console.log('Auto-Update wartet, bis kein Agent mehr arbeitet.');
  console.log(`Auto-Update auf ${i.latest.slice(0, 7)} …`);
  const r = await startUpdate();
  if ('error' in r) console.warn('Auto-Update:', r.error);
}

// ---------- Update by click ----------
/*
 * Plush runs as a container of the Compose setup from install.sh (project "plush", service "plush") and has the Docker socket.
 * 1. Find our own container via the Compose labels: image name and folder of the setup (/opt/plush or ~/plush).
 * 2. Resolve the tag to a digest (manifest from the registry), check the cosign signature of exactly this digest,
 *    then pull it by digest while Plush is still running: that way errors show up in the UI. The local tag only
 *    moves to the new image once the check has passed.
 * 3. Start a helper container from the NEW image (by digest) that runs `docker compose up -d plush` in the setup's
 *    folder with PLUSH_IMAGE=<image>@<digest>. It replaces this container, then pulls the image for the agent
 *    computers and removes itself (--rm).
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

/** Our own container according to the Compose labels: image and folder of the setup. */
async function ownContainer(): Promise<{ image: string; dir: string } | undefined> {
  const ps = await sh('docker', ['ps', '-q', '--filter', 'label=com.docker.compose.project=plush', '--filter', 'label=com.docker.compose.service=plush'], 15_000);
  const id = ps.code === 0 ? ps.out.split('\n')[0]?.trim() : '';
  if (!id) return undefined;
  // Config.Image is the name from the Compose file (e.g. ghcr.io/…/plush:latest), even if the tag has moved on already.
  const r = await sh('docker', ['inspect', '-f', '{{.Config.Image}}\t{{index .Config.Labels "com.docker.compose.project.working_dir"}}', id], 15_000);
  const [image, dir] = r.code === 0 ? r.out.split('\t') : [];
  // After an update the container runs as <name>@sha256:… (pinned); new versions come from the name's :latest.
  return image && dir ? { image: trackedTag(image), dir } : undefined;
}

/** Image reference without digest, with tag (default :latest). Tag = after the last ':' that comes after the last '/'. */
export function trackedTag(image: string): string {
  const name = image.split('@')[0];
  const slash = name.lastIndexOf('/');
  return name.lastIndexOf(':') > slash ? name : `${name}:latest`;
}

/** "ghcr.io/useplush/plush:latest" → registry, repository, tag. Only references with a registry host. */
export function parseRef(image: string): { registry: string; repo: string; tag: string } | undefined {
  const m = /^([a-z0-9.-]+(?::\d+)?)\/([a-z0-9._/-]+):([\w][\w.-]{0,127})$/.exec(trackedTag(image));
  return m && m[1].includes('.') ? { registry: m[1], repo: m[2], tag: m[3] } : undefined;
}

/** Digest of the tag on the registry (hash over the manifest bytes, i.e. exactly what `docker pull <name>@<digest>` gets). */
async function resolveDigest(image: string): Promise<string> {
  const ref = parseRef(image);
  if (!ref || ref.registry !== 'ghcr.io') throw new Error(`Digest für ${image} nicht ermittelbar (nur ghcr.io)`);
  const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const tok = ((await (await get(`https://ghcr.io/token?scope=repository:${ref.repo}:pull`)).json()) as { token?: string }).token;
  if (!tok) throw new Error('kein Token');
  const res = await get(`https://ghcr.io/v2/${ref.repo}/manifests/${ref.tag}`, { authorization: `Bearer ${tok}`, accept: ACCEPT });
  if (!res.ok) throw new Error(`Manifest: HTTP ${res.status}`);
  return 'sha256:' + createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex');
}

/** cosign verify: signed by images.yml on main (keyless). Error text if not. */
async function verifySignature(pinned: string): Promise<string | undefined> {
  const r = await sh('cosign', ['verify', '--certificate-identity-regexp', SIGNER, '--certificate-oidc-issuer', ISSUER, '--output', 'json', pinned], 3 * 60_000);
  if (r.code === 0) return undefined;
  if (r.code === -1 && /ENOENT/.test(r.err)) return 'cosign fehlt im Image';
  return (r.err || r.out || `cosign beendet mit ${r.code}`).split('\n').filter(Boolean).slice(-2).join(' ');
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
    const fail = (failed: 'pull' | 'verify' | 'restart', error: string) => { run = { step: 'error', failed, error, startedAt: run?.startedAt ?? Date.now() }; console.warn(`Update (${failed}):`, error); };
    let pinned = me.image;
    if (parseRef(me.image)?.registry === 'ghcr.io') {
      try { pinned = `${me.image.slice(0, me.image.lastIndexOf(':'))}@${await resolveDigest(me.image)}`; }
      catch (e) { return fail('pull', (e as Error).message); }
    } else if (VERIFY) return fail('verify', `Signaturprüfung geht nur für Images auf ghcr.io (${me.image}); eigene Images: PLUSH_UPDATE_VERIFY=0`);
    if (VERIFY) {
      console.log(`Update: prüfe Signatur von ${pinned} …`);
      const bad = await verifySignature(pinned);
      if (bad) return fail('verify', `Signatur ungültig, Update nicht installiert: ${bad}`);
    } else console.warn('Update: Signaturprüfung ist aus (PLUSH_UPDATE_VERIFY=0).');
    console.log(`Update: lade ${pinned} …`);
    const pull = await sh('docker', ['pull', '-q', pinned], 15 * 60_000);
    if (pull.code !== 0) return fail('pull', pull.err || pull.out || '?');
    // Local tag = checked version, so `plush restart` / compose without PLUSH_IMAGE also starts it.
    await sh('docker', ['tag', pinned, me.image], 15_000);
    // Image for the agent computers: same check, pulled by digest after the restart (helper below).
    const computer = process.env.TEAMWERK_COMPUTER_IMAGE ? trackedTag(process.env.TEAMWERK_COMPUTER_IMAGE) : undefined;
    let computerPinned: string | undefined;
    if (computer && parseRef(computer)?.registry === 'ghcr.io') {
      try { computerPinned = `${computer.slice(0, computer.lastIndexOf(':'))}@${await resolveDigest(computer)}`; }
      catch (e) { console.warn('Update: Rechner-Image nicht auflösbar:', (e as Error).message); }
      if (computerPinned && VERIFY) {
        const bad = await verifySignature(computerPinned);
        if (bad) return fail('verify', `Signatur des Rechner-Images ungültig, Update nicht installiert: ${bad}`);
      }
    } else if (computer && !VERIFY) computerPinned = computer;
    run = { step: 'restart', startedAt: run!.startedAt };
    await sh('docker', ['rm', '-f', 'plush-updater'], 15_000);
    // Wait briefly so the UI still picks up "restarting", then compose replaces this container.
    const helper = await sh('docker', ['run', '-d', '--rm', '--name', 'plush-updater', '--label', 'plush.updater=1',
      '-v', '/var/run/docker.sock:/var/run/docker.sock', '-v', `${me.dir}:${me.dir}`, '-w', me.dir,
      // Overrides PLUSH_IMAGE from .env for this one `compose up`: exactly the checked digest is started.
      '-e', `PLUSH_IMAGE=${pinned}`,
      ...(computer && computerPinned ? ['-e', `COMPUTER_IMAGE=${computer}`, '-e', `COMPUTER_PINNED=${computerPinned}`] : []),
      // The image for the agent computers is large: pull it only after the restart, when Plush is already back.
      '--entrypoint', 'sh', pinned, '-c', 'sleep 3 && docker compose up -d plush && { [ -z "$COMPUTER_PINNED" ] || { docker pull -q "$COMPUTER_PINNED" && docker tag "$COMPUTER_PINNED" "$COMPUTER_IMAGE"; }; } ; docker image prune -f >/dev/null'], 60_000);
    if (helper.code !== 0) return fail('restart', helper.err || helper.out || '?');
    console.log('Update: neue Version geladen, Plush startet neu.');
  })();
  return { ok: true };
}

/** State for the UI, including whether the click works here. */
export async function updateState(): Promise<UpdateInfo> {
  return { ...updateInfo(), canRun: await canRun() };
}
