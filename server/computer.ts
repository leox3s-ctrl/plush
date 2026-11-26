/**
 * Der eigene Rechner eines Agenten: ein Docker-Container mit Bildschirm, Browser und Shell (Image aus computer/).
 *
 * Nur die Werkzeuge laufen im Container. Modell-Schleife, Schlüssel, Freiraum und Tresor bleiben auf dem Host,
 * deshalb kommt kein Claude-Login und kein Teamwerk-Geheimnis in den Container. Eingehängt ist nur der eigene
 * Arbeitsordner (data/workspaces/<id> → /home/agent/work), also dieselben Dateien wie für die Datei-Werkzeuge.
 *
 * Ein Container startet beim ersten Werkzeugaufruf und hält nach TEAMWERK_COMPUTER_IDLE_MIN Minuten ohne Aufruf an.
 * Angehalten bleibt er erhalten (installierte Programme, Browser-Profil); erst das Löschen des Agenten entfernt ihn.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

const IMAGE = process.env.TEAMWERK_COMPUTER_IMAGE || 'teamwerk-computer';
const IDLE_MIN = Number(process.env.TEAMWERK_COMPUTER_IDLE_MIN) || 10;
const MEMORY = process.env.TEAMWERK_COMPUTER_MEMORY || '1g';
const CPUS = process.env.TEAMWERK_COMPUTER_CPUS || '1';
const NETWORK = 'teamwerk-computers';
export const WORKDIR = '/home/agent/work';
export const SCREEN = { width: 1280, height: 800 };
/** Tool names as Claude Code sees them; the server key is fixed. */
export const PC = 'computer';
export const PC_SHELL = `mcp__${PC}__shell`;
export const PC_SAFE = new Set([`mcp__${PC}__screenshot`]);
export const isPcTool = (name: string) => name.startsWith(`mcp__${PC}__`);

const nameOf = (agentId: string) => 'teamwerk-' + agentId.replace(/[^a-zA-Z0-9_.-]/g, '');
const MAX_OUT = 20 * 1024 * 1024;

type Out = { code: number; stdout: Buffer; stderr: string };
function docker(args: string[], o: { stdin?: string | Buffer; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Out> {
  return new Promise((resolve, reject) => {
    const p = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] });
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
      reject(new Error(e?.code === 'ENOENT' ? 'Docker ist auf diesem Rechner nicht installiert.' : String(e?.message ?? e)));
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
  const r = await docker(['network', 'create', '--driver', 'bridge', '-o', 'com.docker.network.bridge.enable_icc=false', NETWORK]);
  if (r.code !== 0 && /Cannot connect to the Docker daemon|docker daemon/i.test(r.stderr)) throw new Error('Docker läuft gerade nicht.');
  if (r.code !== 0 && !/already exists/.test(r.stderr)) throw new Error('Docker-Netz für die Agenten-Rechner ließ sich nicht anlegen: ' + r.stderr.trim());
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
    if (s === 'running') return;
    const name = nameOf(agentId);
    // docker start keeps the old image: a stopped computer built from an outdated image is created anew.
    // Only the container goes; the workspace is a bind mount and stays.
    if (s === 'stopped') {
      const [have, want] = await Promise.all([docker(['inspect', '-f', '{{.Image}}', name]), docker(['image', 'inspect', '-f', '{{.Id}}', IMAGE])]);
      if (want.code === 0 && have.stdout.toString().trim() !== want.stdout.toString().trim()) { await docker(['rm', '-f', name]); s = 'none'; }
    }
    if (s === 'stopped') {
      const r = await docker(['start', name]);
      if (r.code !== 0) throw new Error('Der Rechner des Agenten ließ sich nicht starten: ' + r.stderr.trim());
    } else {
      await ensureNetwork();
      fs.mkdirSync(workspace, { recursive: true });
      const r = await docker(['run', '-d', '--name', name, '--init', '--hostname', 'computer',
        '--label', `teamwerk.agent=${agentId}`, '--network', NETWORK,
        '--memory', MEMORY, '--cpus', CPUS, '--pids-limit', '512', '--shm-size', '512m',
        '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', userArg(),
        '-v', `${workspace}:${WORKDIR}`,
        // noVNC for the live view later; bound to localhost only, never to the network.
        '-p', '127.0.0.1::6080',
        IMAGE]);
      if (r.code !== 0) {
        if (/Unable to find image|pull access denied|No such image/i.test(r.stderr)) throw new Error(`Das Image „${IMAGE}“ fehlt. Bauen mit: docker build -t ${IMAGE} computer/`);
        if (/Cannot connect to the Docker daemon|docker daemon/i.test(r.stderr)) throw new Error('Docker läuft gerade nicht.');
        throw new Error('Der Rechner des Agenten ließ sich nicht anlegen: ' + r.stderr.trim());
      }
    }
    const up = await docker(['exec', name, 'bash', '-c', 'for _ in $(seq 1 100); do [ -e /tmp/.X11-unix/X99 ] && exit 0; sleep 0.1; done; exit 1'], { timeoutMs: 20_000 });
    if (up.code !== 0) throw new Error('Der Bildschirm des Rechners ist nicht hochgefahren.');
    startReaper();
  })().finally(() => starting.delete(agentId));
  starting.set(agentId, p);
  return p;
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
/** Removes the container for good (agent deleted). The workspace folder stays where it is. */
export async function remove(agentId: string) { lastUsed.delete(agentId); await docker(['rm', '-f', nameOf(agentId)]).catch(() => {}); }

export async function status(agentId: string): Promise<{ state: 'none' | 'stopped' | 'running' | 'unavailable'; vncPort?: number }> {
  try {
    const s = await state(agentId);
    if (s !== 'running') return { state: s };
    const r = await docker(['port', nameOf(agentId), '6080/tcp']);
    const port = Number(r.stdout.toString().match(/127\.0\.0\.1:(\d+)/)?.[1]);
    return { state: s, ...(port ? { vncPort: port } : {}) };
  } catch { return { state: 'unavailable' }; }
}

/** Runs a shell command on the agent's computer, in its workspace. */
async function sh(agentId: string, command: string, o: { timeoutMs?: number; signal?: AbortSignal; stdin?: string } = {}) {
  lastUsed.set(agentId, Date.now());
  const r = await docker(['exec', '-i', '-w', WORKDIR, '-e', 'DISPLAY=:99', nameOf(agentId), 'bash', '-lc', command], o);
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

/** The in-process MCP server with the computer tools. The Freiraum decides in canUseTool like for every other tool. */
export function computerServer(agentId: string, workspace: string, signal: AbortSignal) {
  const ready = () => ensure(agentId, workspace);
  const guarded = <A,>(fn: (a: A) => Promise<any>) => async (a: A) => {
    try { await ready(); return await fn(a); } catch (e: any) { return fail(String(e?.message ?? e)); }
  };
  const act = async (argv: string[], ok: string, stdin?: string) => {
    const r = await run(agentId, argv, { signal, stdin });
    return r.code === 0 ? text(ok + ' Mach einen Screenshot, um das Ergebnis zu sehen.') : fail(r.stderr.trim() || `Fehlgeschlagen (Exit-Code ${r.code}).`);
  };
  return createSdkMcpServer({
    name: PC, version: '0.1.0',
    tools: [
      tool('shell', `Führt einen Befehl in bash auf deinem eigenen Linux-Rechner aus (Debian, Python 3, Node, git, curl, Chromium). Startverzeichnis ist dein Arbeitsordner ${WORKDIR}. Programme installierst du mit pip/npm im Arbeitsordner (kein sudo).`,
        { command: z.string().min(1), timeout_seconds: z.number().int().min(1).max(600).optional() },
        guarded(async (a: { command: string; timeout_seconds?: number }) => {
          const r = await sh(agentId, a.command, { timeoutMs: (a.timeout_seconds ?? 120) * 1000, signal });
          const out = [r.stdout.toString(), r.stderr.trim()].filter(Boolean).join('\n').trim();
          return text(clip(out || '(keine Ausgabe)') + (r.code ? `\n(Exit-Code ${r.code})` : ''));
        })),
      tool('screenshot', `Zeigt den aktuellen Bildschirm deines Rechners (${SCREEN.width}×${SCREEN.height}). Koordinaten für click und scroll beziehen sich auf dieses Bild.`, {},
        guarded(async () => {
          const r = await run(agentId, ['import', '-window', 'root', 'png:-'], { signal });
          if (r.code !== 0 || !r.stdout.length) return fail(r.stderr.trim() || 'Kein Bild erhalten.');
          return { content: [{ type: 'image' as const, data: r.stdout.toString('base64'), mimeType: 'image/png' }] };
        })),
      tool('click', 'Klickt auf deinem Bildschirm an die Stelle x,y.', { ...inScreen, button: z.enum(['left', 'middle', 'right']).optional(), double: z.boolean().optional() },
        guarded((a: { x: number; y: number; button?: keyof typeof BUTTON; double?: boolean }) =>
          act(['xdotool', 'mousemove', String(a.x), String(a.y), 'click', ...(a.double ? ['--repeat', '2'] : []), BUTTON[a.button ?? 'left']], `Geklickt bei ${a.x},${a.y}.`))),
      tool('type', 'Tippt Text an der Stelle, die gerade den Fokus hat.', { text: z.string().min(1).max(5000) },
        guarded((a: { text: string }) => act(['xdotool', 'type', '--delay', '12', '--file', '-'], 'Getippt.', a.text))),
      tool('key', 'Drückt Tasten oder Kombinationen, xdotool-Schreibweise, mehrere mit Leerzeichen getrennt: z. B. "Return", "ctrl+l", "ctrl+a BackSpace".', { keys: z.string().regex(/^[A-Za-z0-9_+\- ]{1,120}$/) },
        guarded((a: { keys: string }) => act(['xdotool', 'key', '--delay', '40', ...a.keys.trim().split(/\s+/)], `Gedrückt: ${a.keys}.`))),
      tool('scroll', 'Scrollt an der Stelle x,y.', { ...inScreen, direction: z.enum(['up', 'down', 'left', 'right']), amount: z.number().int().min(1).max(30).optional() },
        guarded((a: { x: number; y: number; direction: 'up' | 'down' | 'left' | 'right'; amount?: number }) =>
          act(['xdotool', 'mousemove', String(a.x), String(a.y), 'click', '--repeat', String(a.amount ?? 5), { up: '4', down: '5', left: '6', right: '7' }[a.direction]], 'Gescrollt.'))),
      tool('open_url', 'Öffnet eine Adresse im Browser (Chromium) auf deinem Bildschirm, in einem neuen Tab, falls er schon läuft.', { url: z.string().url().refine((u) => /^https?:\/\//i.test(u), 'Nur http(s)') },
        guarded(async (a: { url: string }) => {
          const r = await run(agentId, ['bash', '-c', 'setsid browser "$1" >/dev/null 2>&1 < /dev/null & sleep 2', '_', a.url], { signal });
          return r.code === 0 ? text(`Geöffnet: ${a.url}. Mach einen Screenshot, um die Seite zu sehen.`) : fail(r.stderr.trim() || 'Browser ließ sich nicht öffnen.');
        })),
    ],
  });
}

/** System prompt section for agents with their own computer. */
export function computerPrompt(): string {
  return `\n\nDEIN RECHNER
Du hast einen eigenen Linux-Rechner (Debian) mit Bildschirm (${SCREEN.width}×${SCREEN.height}), Chromium, Python 3, Node, git und curl. Dein Arbeitsordner dort ist ${WORKDIR}; es ist derselbe Ordner wie für deine Datei-Werkzeuge.
- Befehle: mcp__${PC}__shell (statt Bash). Kein sudo; installier Pakete mit pip/npm in deinen Arbeitsordner.
- Browser: mcp__${PC}__open_url, dann screenshot, click, type, key, scroll. Nach jeder Aktion ein screenshot, bevor du die nächste planst.
- Auf diesem Rechner bist du nirgends angemeldet. Logins, Käufe und Absenden von Formularen nur, wenn der Mensch es ausdrücklich will.
- Für reines Lesen von Webseiten sind WebSearch/WebFetch schneller; den Browser nimmst du, wenn eine Seite Klicks oder JavaScript braucht.`;
}
