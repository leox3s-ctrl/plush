/**
 * An agent's own computer: a Docker container with a screen, browser and shell (image from computer/).
 *
 * Only the tools run in the container. Model loop, keys, Freiraum and vault stay on the host,
 * so no Claude login and no Plush secret gets into the container. The only mount is the agent's own
 * working folder (data/workspaces/<id> → /home/agent/work), so the same files as for the file tools.
 *
 * A container starts on the first tool call and stops after TEAMWERK_COMPUTER_IDLE_MIN minutes without a call.
 * The home (/home/agent: browser profile with logins, programs installed with pip --user) lives permanently on the host
 * under data/computers/<id>/home and so also survives a new image. Only deleting the agent removes it.
 *
 * The agent operates the browser in two ways: by pixels (screenshot, click, …) or by page structure
 * (browser_*, computer/pw.cjs via CDP in the container). Both act on the same visible Chromium.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { DATA } from './store.ts';
import { TENANT } from './tenant.ts';
import { t } from './i18n/index.ts';

const IMAGE = process.env.TEAMWERK_COMPUTER_IMAGE || 'teamwerk-computer';
const IDLE_MIN = Number(process.env.TEAMWERK_COMPUTER_IDLE_MIN) || 10;
const MEMORY = process.env.TEAMWERK_COMPUTER_MEMORY || '1g';
const CPUS = process.env.TEAMWERK_COMPUTER_CPUS || '1';
const NETWORK = 'teamwerk-computers';
/** Fixed name of the network's bridge on the host, so a firewall rule can name it (DOCKER-USER/INPUT -i tw-computers). */
const BRIDGE = 'tw-computers';
/** At most this many computers of one team run at the same time (memory and CPU of the server are shared). */
const MAX_RUNNING = Math.max(1, Number(process.env.TEAMWERK_MAX_COMPUTERS) || 3);
/** PATH for commands without a login shell; ~/.local/bin is where pip install --user puts programs. */
const PLAIN_PATH = '/home/agent/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
export const WORKDIR = '/home/agent/work';
export const SCREEN = { width: 1280, height: 800 };
/** Tool names as Claude Code sees them; the server key is fixed. */
export const PC = 'computer';
export const PC_SHELL = `mcp__${PC}__shell`;
/** Only look, never change anything: no Freiraum check. */
export const PC_SAFE = new Set(['screenshot', 'zoom', 'wait', 'browser_read', 'browser_text'].map((t) => `mcp__${PC}__${t}`));
export const isPcTool = (name: string) => name.startsWith(`mcp__${PC}__`);

const safeId = (agentId: string) => agentId.replace(/[^a-zA-Z0-9_.-]/g, '');
// Other teams on the same server: ID in the name and as a label, so no team touches another team's computers.
const nameOf = (agentId: string) => 'teamwerk-' + (TENANT ? TENANT + '-' : '') + safeId(agentId);
/** The agent's persistent home on the host (logins, installed programs). */
const homeOf = (agentId: string) => path.join(DATA, 'computers', safeId(agentId), 'home');
const MAX_OUT = 20 * 1024 * 1024;

type Out = { code: number; stdout: Buffer; stderr: string };
function docker(args: string[], o: { stdin?: string | Buffer; timeoutMs?: number; signal?: AbortSignal; env?: Record<string, string> } = {}): Promise<Out> {
  return new Promise((resolve, reject) => {
    // env: values for docker exec -e NAME (taken from this process's environment, so they never show in the command line).
    const p = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'], ...(o.env ? { env: { ...process.env, ...o.env } } : {}) });
    const chunks: Buffer[] = []; let size = 0, stderr = '', done = false;
    const kill = () => { try { p.kill('SIGKILL'); } catch {} };
    const timer = o.timeoutMs ? setTimeout(() => { stderr += `\n(Abgebrochen nach ${Math.round(o.timeoutMs! / 1000)} s)`; kill(); }, o.timeoutMs) : null;
    const onAbort = () => { stderr += '\n(Angehalten)'; kill(); };
    // An already aborted signal never fires 'abort' again: the run was stopped, the command must not go on.
    if (o.signal?.aborted) onAbort(); else o.signal?.addEventListener('abort', onAbort, { once: true });
    p.stdout.on('data', (d: Buffer) => { if (size < MAX_OUT) { chunks.push(d); size += d.length; } });
    p.stderr.on('data', (d: Buffer) => { if (stderr.length < 100_000) stderr += d.toString(); });
    p.on('error', (e: any) => {
      if (done) return; done = true; if (timer) clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      reject(new Error(e?.code === 'ENOENT' ? t('Docker ist auf diesem Rechner nicht installiert.') : String(e?.message ?? e)));
    });
    p.on('close', (code) => {
      if (done) return; done = true; if (timer) clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      resolve({ code: code ?? 137, stdout: Buffer.concat(chunks), stderr });
    });
    p.stdin.on('error', () => {});
    p.stdin.end(o.stdin ?? '');
  });
}

const lastUsed = new Map<string, number>();
/** Containers checked against the current image in this process. */
const current = new Set<string>();
const starting = new Map<string, Promise<void>>();
/** Open live views per agent (server/vnc.ts). While someone watches or steers, the computer stays on. */
const viewers = new Map<string, number>();
export function viewing(agentId: string, delta: 1 | -1) {
  const n = Math.max(0, (viewers.get(agentId) ?? 0) + delta);
  if (n) viewers.set(agentId, n); else viewers.delete(agentId);
  lastUsed.set(agentId, Date.now());
}
let reaper: NodeJS.Timeout | null = null;
let busyCheck: (agentId: string) => boolean = () => false;

/** Who is mid-run: their computer is never stopped for being idle. Set by runtime.ts. */
export function setBusyCheck(fn: (agentId: string) => boolean) { busyCheck = fn; }

/** Host user for the container, so files in the mounted workspace stay the server's. Root becomes 1000. */
function userArg(): string {
  const uid = process.getuid?.() ?? 1000, gid = process.getgid?.() ?? 1000;
  return uid === 0 ? '1000:1000' : `${uid}:${gid}`;
}

async function ensureNetwork() {
  if ((await docker(['network', 'inspect', NETWORK])).code === 0) return;
  // Containers on this network can't talk to each other (icc off); each agent only reaches the internet.
  const r = await docker(['network', 'create', '--driver', 'bridge', '-o', 'com.docker.network.bridge.enable_icc=false', '-o', `com.docker.network.bridge.name=${BRIDGE}`, NETWORK]);
  if (r.code !== 0 && /Cannot connect to the Docker daemon|docker daemon/i.test(r.stderr)) throw new Error(t('Docker läuft gerade nicht.'));
  if (r.code !== 0 && !/already exists/.test(r.stderr)) throw new Error(t('Docker-Netz für die Agenten-Rechner ließ sich nicht anlegen: {err}', { err: r.stderr.trim() }));
}

async function state(agentId: string): Promise<'none' | 'stopped' | 'running'> {
  const r = await docker(['inspect', '-f', '{{.State.Running}}', nameOf(agentId)]);
  if (r.code !== 0) return 'none';
  return r.stdout.toString().trim() === 'true' ? 'running' : 'stopped';
}

/** Starts (or creates) the agent's computer and waits until its screen is up. */
export function ensure(agentId: string, workspace: string): Promise<void> {
  lastUsed.set(agentId, Date.now());
  const pending = starting.get(agentId);
  if (pending) return pending;
  const p = (async () => {
    let s = await state(agentId);
    if (s === 'running' && current.has(agentId)) return;
    const name = nameOf(agentId);
    // docker start keeps the old image: a computer built from an outdated image is created anew (a running one too,
    // once after a deploy). Only the container goes; home and workspace are bind mounts and stay.
    if (s !== 'none') {
      const [have, want] = await Promise.all([docker(['inspect', '-f', '{{.Image}}', name]), docker(['image', 'inspect', '-f', '{{.Id}}', IMAGE])]);
      if (want.code === 0 && have.stdout.toString().trim() !== want.stdout.toString().trim()) { await docker(['rm', '-f', name]); s = 'none'; }
    }
    if (s !== 'running') await roomFor(agentId);
    current.add(agentId);
    if (s === 'running') return;
    if (s === 'stopped') {
      const r = await docker(['start', name]);
      if (r.code !== 0) throw new Error(t('Der Rechner des Agenten ließ sich nicht starten: {err}', { err: r.stderr.trim() }));
    } else {
      await ensureNetwork();
      fs.mkdirSync(workspace, { recursive: true });
      const home = homeOf(agentId);
      fs.mkdirSync(path.join(home, 'work'), { recursive: true });
      const r = await docker(['run', '-d', '--name', name, '--init', '--hostname', 'computer',
        '--label', `teamwerk.agent=${agentId}`, ...(TENANT ? ['--label', `teamwerk.tenant=${TENANT}`] : []), '--network', NETWORK,
        '--memory', MEMORY, '--cpus', CPUS, '--pids-limit', '512', '--shm-size', '512m',
        '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', userArg(),
        '-v', `${home}:/home/agent`, '-v', `${workspace}:${WORKDIR}`,
        // noVNC for the live view later; bound to localhost only, never to the network.
        '-p', '127.0.0.1::6080',
        IMAGE]);
      if (r.code !== 0) {
        if (/Unable to find image|pull access denied|No such image/i.test(r.stderr)) throw new Error(t('Das Image „{image}“ fehlt. Bauen mit: docker build -t {image} computer/', { image: IMAGE }));
        if (/Cannot connect to the Docker daemon|docker daemon/i.test(r.stderr)) throw new Error(t('Docker läuft gerade nicht.'));
        throw new Error(t('Der Rechner des Agenten ließ sich nicht anlegen: {err}', { err: r.stderr.trim() }));
      }
    }
    // Ask the X server itself; a socket file left over from the last run would pass a file check too early.
    const up = await docker(['exec', '-e', 'DISPLAY=:99', name, 'bash', '-c', 'for _ in $(seq 1 100); do xdotool getdisplaygeometry >/dev/null 2>&1 && exit 0; sleep 0.1; done; exit 1'], { timeoutMs: 20_000 });
    if (up.code !== 0) throw new Error(t('Der Bildschirm des Rechners ist nicht hochgefahren.'));
    startReaper();
  })().finally(() => starting.delete(agentId));
  starting.set(agentId, p);
  return p;
}

/** Refuses to start one more computer when the team already has MAX_RUNNING running (or starting). */
async function roomFor(agentId: string) {
  const r = await docker(['ps', '--filter', 'label=teamwerk.agent', '--format', '{{.Label "teamwerk.agent"}} {{.Label "teamwerk.tenant"}}']);
  if (r.code !== 0) return;
  const mine = new Set(r.stdout.toString().split('\n').map((x) => x.trim().split(' ')).filter(([id, t]) => id && (t ?? '') === TENANT).map(([id]) => id));
  for (const id of starting.keys()) mine.add(id);
  mine.delete(agentId);
  if (mine.size >= MAX_RUNNING) throw new Error(t('Es laufen schon {n} Rechner in diesem Team (höchstens {max} gleichzeitig). Halte unter „Bildschirm“ einen anderen an oder warte, bis einer nach {min} Minuten ohne Arbeit von selbst ausgeht.', { n: mine.size, max: MAX_RUNNING, min: IDLE_MIN }));
}

function startReaper() {
  if (reaper) return;
  reaper = setInterval(() => {
    const now = Date.now();
    for (const [id, t] of lastUsed) {
      if (now - t < IDLE_MIN * 60_000 || busyCheck(id) || (viewers.get(id) ?? 0) > 0) continue;
      lastUsed.delete(id);
      void docker(['stop', '-t', '3', nameOf(id)]);
    }
  }, 60_000);
  reaper.unref();
}

export async function stop(agentId: string) { lastUsed.delete(agentId); await docker(['stop', '-t', '3', nameOf(agentId)]).catch(() => {}); }
/** Removes the container and its home (logins, programs) for good (agent deleted). The workspace folder stays where it is. */
export async function remove(agentId: string) {
  lastUsed.delete(agentId); current.delete(agentId);
  await docker(['rm', '-f', nameOf(agentId)]).catch(() => {});
  fs.rmSync(path.dirname(homeOf(agentId)), { recursive: true, force: true });
}

/** After a server restart: computers still running are unknown to the idle timer. Count them as just used. */
export async function adoptRunning() {
  try {
    // Only our own: computers without a team label belong to the main team.
    const r = await docker(['ps', '--filter', 'label=teamwerk.agent', '--format', '{{.Label "teamwerk.agent"}} {{.Label "teamwerk.tenant"}}']);
    const ids = r.stdout.toString().split('\n').map((x) => x.trim().split(' ')).filter(([id, t]) => id && (t ?? '') === TENANT).map(([id]) => id);
    for (const id of ids) if (!lastUsed.has(id)) lastUsed.set(id, Date.now());
    if (ids.length) startReaper();
  } catch {}
}

export async function status(agentId: string): Promise<{ state: 'none' | 'stopped' | 'running' | 'unavailable'; vncPort?: number }> {
  try {
    const s = await state(agentId);
    if (s !== 'running') return { state: s };
    const r = await docker(['port', nameOf(agentId), '6080/tcp']);
    const port = Number(r.stdout.toString().match(/127\.0\.0\.1:(\d+)/)?.[1]);
    return { state: s, ...(port ? { vncPort: port } : {}) };
  } catch { return { state: 'unavailable' }; }
}

/**
 * Tresor values approved for one command (runtime.ts, after the human's yes), until that command runs.
 * Keyed by agent and the exact command text; a grant is used once and expires after GRANT_TTL.
 */
const grants = new Map<string, { command: string; env: Record<string, string>; at: number }[]>();
const GRANT_TTL = 5 * 60_000;
export function grantVault(agentId: string, command: string, vars: { name: string; value: string }[]) {
  const list = (grants.get(agentId) ?? []).filter((g) => Date.now() - g.at < GRANT_TTL);
  list.push({ command, env: Object.fromEntries(vars.map((v) => [v.name, v.value])), at: Date.now() });
  grants.set(agentId, list);
}
function takeVault(agentId: string, command: string): Record<string, string> | null {
  const list = (grants.get(agentId) ?? []).filter((g) => Date.now() - g.at < GRANT_TTL);
  const i = list.findIndex((g) => g.command === command);
  const hit = i >= 0 ? list.splice(i, 1)[0] : null;
  if (list.length) grants.set(agentId, list); else grants.delete(agentId);
  return hit?.env ?? null;
}

/**
 * Runs a shell command on the agent's computer, in its workspace.
 * With Tresor values: they go in as environment (docker exec -e NAME, value from the docker process's environment, not
 * its arguments), and bash starts without ~/.profile and ~/.bashrc, which the agent can write and so could read the values.
 */
async function sh(agentId: string, command: string, o: { timeoutMs?: number; signal?: AbortSignal; stdin?: string } = {}) {
  lastUsed.set(agentId, Date.now());
  const vault = takeVault(agentId, command);
  const r = vault
    ? await docker(['exec', '-i', '-w', WORKDIR, '-e', 'DISPLAY=:99', '-e', `PATH=${PLAIN_PATH}`, ...Object.keys(vault).flatMap((k) => ['-e', k]), nameOf(agentId), 'bash', '--noprofile', '--norc', '-c', command], { ...o, env: vault })
    : await docker(['exec', '-i', '-w', WORKDIR, '-e', 'DISPLAY=:99', nameOf(agentId), 'bash', '-lc', command], o);
  lastUsed.set(agentId, Date.now());
  return r;
}
/** Runs a program without a shell, so arguments from the model are never parsed as shell code. */
async function run(agentId: string, argv: string[], o: { timeoutMs?: number; signal?: AbortSignal; stdin?: string } = {}) {
  lastUsed.set(agentId, Date.now());
  return docker(['exec', '-i', '-e', 'DISPLAY=:99', nameOf(agentId), ...argv], { timeoutMs: 30_000, ...o });
}

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: 'text' as const, text: t }], isError: true });
const LIMIT = 30_000;
function clip(s: string): string {
  if (s.length <= LIMIT) return s;
  return s.slice(0, LIMIT / 2) + `\n… (${s.length - LIMIT} Zeichen ausgelassen) …\n` + s.slice(-LIMIT / 2);
}
const BUTTON = { left: '1', middle: '2', right: '3' } as const;
const inScreen = { x: z.number().int().min(0).max(SCREEN.width - 1), y: z.number().int().min(0).max(SCREEN.height - 1) };

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

/** The in-process MCP server with the computer tools. The Freiraum decides in canUseTool like for every other tool. */
export function computerServer(agentId: string, workspace: string, signal: AbortSignal) {
  const ready = () => ensure(agentId, workspace);
  const guarded = <A,>(fn: (a: A) => Promise<any>) => async (a: A) => {
    try { await ready(); return await fn(a); } catch (e: any) { return fail(String(e?.message ?? e)); }
  };
  /** The screen as an image block, optionally a region scaled up to the full screen size. */
  const capture = async (region?: { x: number; y: number; width: number; height: number }): Promise<Content | null> => {
    const r = region
      ? await run(agentId, ['bash', '-c', 'import -window root png:- | convert png:- -crop "$1" +repage -resize "$2" png:-', '_',
          `${region.width}x${region.height}+${region.x}+${region.y}`, `${SCREEN.width}x${SCREEN.height}`], { signal })
      : await run(agentId, ['import', '-window', 'root', 'png:-'], { signal });
    return r.code === 0 && r.stdout.length ? { type: 'image', data: r.stdout.toString('base64'), mimeType: 'image/png' } : null;
  };
  /** Text plus the screen right after, so the agent sees the result without an extra step. */
  const withShot = async (t: string, waitMs: number) => {
    if (waitMs) await new Promise((r) => setTimeout(r, waitMs));
    const img = await capture();
    return { content: [{ type: 'text' as const, text: img ? t : t + ' (Kein Bildschirmfoto erhalten.)' }, ...(img ? [img] : [])] };
  };
  const act = async (argv: string[], ok: string, waitMs: number, stdin?: string) => {
    const r = await run(agentId, argv, { signal, stdin });
    return r.code === 0 ? withShot(ok, waitMs) : fail(r.stderr.trim() || `Fehlgeschlagen (Exit-Code ${r.code}).`);
  };
  /** One action of the structure browser (computer/pw.cjs), job as JSON on stdin. */
  const pw = async (job: Record<string, unknown>) => {
    const r = await run(agentId, ['node', '/opt/pw/pw.cjs'], { signal, stdin: JSON.stringify(job), timeoutMs: 60_000 });
    let o: { ok?: boolean; text?: string } | null = null;
    try { o = JSON.parse(r.stdout.toString()); } catch {}
    if (!o) return { ok: false, text: r.stderr.trim().split('\n').slice(-3).join(' ') || `Browser-Werkzeug fehlgeschlagen (Exit-Code ${r.code}).` };
    return { ok: !!o.ok, text: String(o.text ?? '') };
  };
  const pwTool = async (job: Record<string, unknown>) => {
    const o = await pw(job);
    return o.ok ? text(clip(o.text)) : fail(o.text);
  };
  const ref = z.number().int().min(1).describe('Nummer aus browser_read, z. B. 12 für [12]');
  return createSdkMcpServer({
    name: PC, version: '0.2.0', alwaysLoad: true,
    tools: [
      tool('shell', `Führt einen Befehl in bash auf deinem eigenen Linux-Rechner aus (Debian, Python 3, Node, git, curl, Chromium). Startverzeichnis ist dein Arbeitsordner ${WORKDIR}. Programme installierst du ohne sudo, z. B. mit pip install --user; sie bleiben erhalten.`,
        { command: z.string().min(1), timeout_seconds: z.number().int().min(1).max(600).optional() },
        guarded(async (a: { command: string; timeout_seconds?: number }) => {
          const r = await sh(agentId, a.command, { timeoutMs: (a.timeout_seconds ?? 120) * 1000, signal });
          const out = [r.stdout.toString(), r.stderr.trim()].filter(Boolean).join('\n').trim();
          return text(clip(out || '(keine Ausgabe)') + (r.code ? `\n(Exit-Code ${r.code})` : ''));
        })),
      tool('screenshot', `Zeigt den aktuellen Bildschirm deines Rechners (${SCREEN.width}×${SCREEN.height}). Koordinaten für click, scroll und drag beziehen sich auf dieses Bild.`, {},
        guarded(async () => {
          const img = await capture();
          return img ? { content: [img] } : fail('Kein Bild erhalten.');
        })),
      tool('zoom', 'Zeigt einen Ausschnitt des Bildschirms vergrößert, um kleine Schrift oder Symbole zu erkennen. Koordinaten wie beim screenshot; klicken musst du danach weiter mit den Koordinaten des ganzen Bildschirms.',
        { ...inScreen, width: z.number().int().min(20).max(SCREEN.width), height: z.number().int().min(20).max(SCREEN.height) },
        guarded(async (a: { x: number; y: number; width: number; height: number }) => {
          const width = Math.min(a.width, SCREEN.width - a.x), height = Math.min(a.height, SCREEN.height - a.y);
          const img = await capture({ x: a.x, y: a.y, width, height });
          return img ? { content: [{ type: 'text' as const, text: `Ausschnitt ${width}×${height} ab ${a.x},${a.y}, vergrößert.` }, img] } : fail('Kein Bild erhalten.');
        })),
      tool('click', 'Klickt auf deinem Bildschirm an die Stelle x,y. Gibt danach ein Bildschirmfoto zurück.', { ...inScreen, button: z.enum(['left', 'middle', 'right']).optional(), double: z.boolean().optional() },
        guarded((a: { x: number; y: number; button?: keyof typeof BUTTON; double?: boolean }) =>
          act(['xdotool', 'mousemove', String(a.x), String(a.y), 'click', ...(a.double ? ['--repeat', '2'] : []), BUTTON[a.button ?? 'left']], `Geklickt bei ${a.x},${a.y}.`, 600))),
      tool('move', 'Bewegt die Maus an x,y, ohne zu klicken (z. B. um ein Menü oder einen Hinweis aufzuklappen). Gibt danach ein Bildschirmfoto zurück.', inScreen,
        guarded((a: { x: number; y: number }) => act(['xdotool', 'mousemove', String(a.x), String(a.y)], `Maus bei ${a.x},${a.y}.`, 400))),
      tool('drag', 'Zieht mit gedrückter linker Maustaste von x,y nach to_x,to_y (Schieberegler, Dateien, Markieren). Gibt danach ein Bildschirmfoto zurück.',
        { ...inScreen, to_x: inScreen.x, to_y: inScreen.y },
        guarded((a: { x: number; y: number; to_x: number; to_y: number }) =>
          act(['xdotool', 'mousemove', String(a.x), String(a.y), 'mousedown', '1', 'sleep', '0.15', 'mousemove', String(Math.round((a.x + a.to_x) / 2)), String(Math.round((a.y + a.to_y) / 2)),
            'sleep', '0.1', 'mousemove', String(a.to_x), String(a.to_y), 'sleep', '0.15', 'mouseup', '1'], `Gezogen von ${a.x},${a.y} nach ${a.to_x},${a.to_y}.`, 400))),
      tool('type', 'Tippt Text an der Stelle, die gerade den Fokus hat. Gibt danach ein Bildschirmfoto zurück.', { text: z.string().min(1).max(5000) },
        guarded((a: { text: string }) => act(['xdotool', 'type', '--delay', '12', '--file', '-'], 'Getippt.', 300, a.text))),
      tool('key', 'Drückt Tasten oder Kombinationen, xdotool-Schreibweise, mehrere mit Leerzeichen getrennt: z. B. "Return", "ctrl+l", "ctrl+a BackSpace". Gibt danach ein Bildschirmfoto zurück.', { keys: z.string().regex(/^[A-Za-z0-9_+\- ]{1,120}$/) },
        guarded((a: { keys: string }) => act(['xdotool', 'key', '--delay', '40', ...a.keys.trim().split(/\s+/)], `Gedrückt: ${a.keys}.`, 600))),
      tool('scroll', 'Scrollt an der Stelle x,y. Gibt danach ein Bildschirmfoto zurück.', { ...inScreen, direction: z.enum(['up', 'down', 'left', 'right']), amount: z.number().int().min(1).max(30).optional() },
        guarded((a: { x: number; y: number; direction: 'up' | 'down' | 'left' | 'right'; amount?: number }) =>
          act(['xdotool', 'mousemove', String(a.x), String(a.y), 'click', '--repeat', String(a.amount ?? 5), { up: '4', down: '5', left: '6', right: '7' }[a.direction]], 'Gescrollt.', 400))),
      tool('wait', 'Wartet einige Sekunden (z. B. bis eine Seite oder ein Programm geladen hat) und gibt dann ein Bildschirmfoto zurück.', { seconds: z.number().int().min(1).max(10) },
        guarded((a: { seconds: number }) => withShot(`${a.seconds} s gewartet.`, a.seconds * 1000))),
      tool('open_url', 'Öffnet eine Adresse im Browser (Chromium) auf deinem Bildschirm, im aktuellen Tab. Gibt ein Bildschirmfoto zurück; die Bedienelemente liefert danach browser_read.', { url: z.string().url().refine((u) => /^https?:\/\//i.test(u), 'Nur http(s)') },
        guarded(async (a: { url: string }) => {
          const o = await pw({ action: 'goto', url: a.url, brief: true });
          if (o.ok) return withShot(o.text, 300);
          // Without the structure browser (e.g. an old image): the plain way, in a new tab.
          const r = await run(agentId, ['bash', '-c', 'setsid browser "$1" >/dev/null 2>&1 < /dev/null & sleep 2', '_', a.url], { signal });
          return r.code === 0 ? withShot(`Geöffnet: ${a.url}.`, 500) : fail(o.text || r.stderr.trim() || 'Browser ließ sich nicht öffnen.');
        })),
      tool('browser_read', 'Liest die Bedienelemente der Seite, die im Browser gerade zu sehen ist: Links, Knöpfe, Eingabefelder, Auswahllisten, jeweils mit Nummer [n], Beschriftung und aktuellem Wert. Mit den Nummern arbeiten browser_click, browser_fill und browser_check. Schneller und genauer als Koordinaten aus dem Bildschirmfoto.', {},
        guarded(() => pwTool({ action: 'read' }))),
      tool('browser_text', 'Gibt den sichtbaren Text der aktuellen Seite zurück (zum Lesen von Inhalten, Tabellen, Meldungen).', {},
        guarded(() => pwTool({ action: 'text' }))),
      tool('browser_click', 'Klickt auf das Element mit der Nummer aus browser_read. Gibt danach die Bedienelemente der (neuen) Seite zurück.', { ref },
        guarded((a: { ref: number }) => pwTool({ action: 'click', ref: a.ref }))),
      tool('browser_fill', 'Füllt ein Eingabefeld (ersetzt den bisherigen Inhalt) oder wählt in einer Auswahlliste die Option mit diesem Text. submit: danach Enter drücken.', { ref, text: z.string().max(10000), submit: z.boolean().optional() },
        guarded((a: { ref: number; text: string; submit?: boolean }) => pwTool({ action: 'fill', ref: a.ref, text: a.text, submit: !!a.submit }))),
      tool('browser_check', 'Hakt eine Checkbox oder ein Optionsfeld an (checked true) oder ab (false).', { ref, checked: z.boolean() },
        guarded((a: { ref: number; checked: boolean }) => pwTool({ action: 'check', ref: a.ref, checked: a.checked }))),
      tool('browser_back', 'Geht im Browser eine Seite zurück und gibt die Bedienelemente zurück.', {},
        guarded(() => pwTool({ action: 'back' }))),
    ],
  });
}

/** System prompt section for agents with their own computer. */
export function computerPrompt(): string {
  return `\n\nDEIN RECHNER
Du hast einen eigenen Linux-Rechner (Debian) mit Bildschirm (${SCREEN.width}×${SCREEN.height}), Chromium, Python 3, Node, git und curl. Dein Arbeitsordner dort ist ${WORKDIR}; es ist derselbe Ordner wie für deine Datei-Werkzeuge. Browser-Profil und installierte Programme bleiben erhalten.
- Befehle: mcp__${PC}__shell (statt Bash). Kein sudo; Pakete mit pip install --user oder npm im Arbeitsordner.
- Webseiten bedienen: mcp__${PC}__open_url, dann browser_read (Bedienelemente mit Nummern) und browser_click, browser_fill, browser_check per Nummer. Das ist schneller und genauer als Klicken nach Koordinaten. Ändert sich die Seite, gelten die alten Nummern nicht mehr: erneut browser_read. Inhalte liest du mit browser_text.
- Pixel-Werkzeuge (screenshot, click, type, key, scroll, drag, move, wait, zoom) nimmst du für alles, was browser_read nicht findet: Programme außerhalb des Browsers, Canvas, eingebettete Rahmen, Drag & Drop. click, type, key, scroll, drag, move und wait geben dir das Bildschirmfoto danach gleich mit; ein extra screenshot ist dann nicht nötig.
- Angemeldet bist du nur dort, wo sich der Mensch über die Live-Ansicht („Bildschirm“) für dich eingeloggt hat; das bleibt erhalten. Brauchst du einen Login, bitte ihn darum. Logins, Käufe und Absenden von Formularen nur, wenn der Mensch es ausdrücklich will.
- Für reines Lesen von Webseiten ohne Klicks sind WebSearch/WebFetch schneller.`;
}
