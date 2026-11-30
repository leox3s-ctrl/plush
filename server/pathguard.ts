/**
 * Where an agent's file tools (Read, Write, Edit, Glob, Grep …) may go.
 *
 * inside: the agent's own workspace, free (writing still follows the Freiraum table as "files").
 * outside: anywhere else, goes through the Freiraum like any other request (routeOf in runtime.ts).
 * deny: places no approval can open: Plush's own data and code, other teams, the server's environment
 * (/proc/<pid>/environ), its logins and keys (~/.claude, ~/.ssh …) and /etc/*.env. Searching a folder that
 * contains one of them (Glob/Grep on /, /etc, the home …) counts as touching it.
 *
 * Paths are resolved like the tools resolve them: relative to the workspace, ~ as the server's home, and
 * symlinks of the deepest existing ancestor, so a link inside the workspace can't point outside.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const FILE_TOOLS = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep']);
export const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);

/** Resolves symlinks of the deepest existing ancestor, so a link inside the workspace can't point outside. */
export function realish(p: string): string {
  const rest: string[] = [];
  let cur = p;
  for (;;) {
    try { return path.join(fs.realpathSync.native(cur), ...rest); } catch {}
    const parent = path.dirname(cur);
    if (parent === cur) return p;
    rest.unshift(path.basename(cur));
    cur = parent;
  }
}

/** t is root itself or lies below it. */
export function within(root: string, t: string): boolean {
  const rel = path.relative(root, t);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

/** What a guard checks against. All paths absolute; they are resolved with realish when checked. */
export type Guard = {
  /** The agent's own workspace. */
  ws: string;
  /** Never readable or writable, nor a folder that contains them. */
  deny: string[];
  /** The server's home: its dotfiles and dot folders are denied (logins, keys, tokens). */
  home?: string;
  /** Read only (not Glob/Grep, not write): e.g. Claude Code's own session folder of this agent (large tool outputs land there). */
  readable?: string[];
};

export type Access = { verdict: 'none' | 'inside' | 'outside' | 'deny'; /** First path outside the workspace (for the card and the table). */ path?: string };

const expandHome = (p: string, home: string) => (p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p);
const WILD = /[*?[{]/;

/** The paths a file tool call reaches: the file, the searched folder or the fixed folder part of a Glob pattern. null = refuse (a Glob pattern climbing up with ..). */
function targets(g: Guard, toolName: string, input: Record<string, unknown>): string[] | null {
  const home = g.home ?? os.homedir();
  const at = (p: string, base = g.ws) => path.resolve(base, expandHome(p, home));
  const out: string[] = [];
  for (const k of ['file_path', 'notebook_path']) if (typeof input[k] === 'string' && input[k]) out.push(at(input[k] as string));
  const dir = typeof input.path === 'string' && input.path ? at(input.path) : undefined;
  if (toolName === 'Glob') {
    const base = dir ?? g.ws;
    const pattern = typeof input.pattern === 'string' ? input.pattern : '';
    const cut = pattern.search(WILD);
    // Without a wildcard the pattern is a path; with one, only the folder before it is fixed ("/etc/tea*" searches /etc).
    const fixed = cut < 0 ? pattern : pattern.slice(0, pattern.lastIndexOf('/', cut) + 1);
    if (pattern.slice(Math.max(cut, 0)).split(/[\\/]/).includes('..') && cut >= 0) return null;
    out.push(fixed ? at(fixed, base) : base);
  } else if (toolName === 'Grep') out.push(dir ?? g.ws);
  else if (dir) out.push(dir);
  return out;
}

export function fileAccess(g: Guard, toolName: string, input: Record<string, unknown>): Access {
  if (!FILE_TOOLS.has(toolName)) return { verdict: 'none' };
  const list = targets(g, toolName, input ?? {});
  if (!list) return { verdict: 'deny' };
  const ws = realish(path.resolve(g.ws));
  const deny = g.deny.filter(Boolean).map((p) => realish(path.resolve(p)));
  const home = realish(path.resolve(g.home ?? os.homedir()));
  const etc = realish('/etc');
  const readable = toolName === 'Read' ? (g.readable ?? []).map((p) => realish(path.resolve(p))) : [];
  let outside: string | undefined;
  for (const raw of list) {
    const t = realish(raw);
    if (within(ws, t)) continue;
    if (readable.some((r) => within(r, t))) continue;
    // Inside a protected place, or a folder that contains one.
    if (deny.some((d) => within(d, t) || within(t, d))) return { verdict: 'deny' };
    if (within(t, home)) return { verdict: 'deny' };
    if (within(home, t) && path.relative(home, t).split(path.sep)[0].startsWith('.')) return { verdict: 'deny' };
    if (path.dirname(t) === etc && /\.env$/i.test(t)) return { verdict: 'deny' };
    outside ??= t;
  }
  return outside ? { verdict: 'outside', path: outside } : { verdict: 'inside' };
}

/**
 * Claude Code's session folders for a working directory (projects/<cwd with every non-alphanumeric as ->).
 * Large tool outputs are saved there and read back with Read; they belong to this agent's own conversations.
 */
export function sessionDirs(configDir: string, cwd: string): string[] {
  const variants = new Set([cwd, realish(cwd)]);
  return [...variants].map((c) => path.join(configDir, 'projects', c.replace(/[^a-zA-Z0-9]/g, '-')));
}

/**
 * The places no agent file tool may reach on this server, given its data folder.
 * Other teams: TEAMWERK_MAIN_DATA and AGENT_MAIL_TEAMS_DIR / TEAMWERK_TEAMS_DIR (set by the gateway), plus the default <main>-teams.
 */
export function protectedPaths(data: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const main = env.TEAMWERK_MAIN_DATA?.trim() ? path.resolve(env.TEAMWERK_MAIN_DATA.trim()) : path.resolve(data);
  const out = [
    '/proc', '/sys', '/dev', '/etc/teamwerk.env', '/var/run/docker.sock', '/run/docker.sock',
    path.resolve(data), main, `${main}-teams`, `${path.resolve(data)}-teams`,
    env.AGENT_MAIL_TEAMS_DIR?.trim(), env.TEAMWERK_TEAMS_DIR?.trim(), env.CLAUDE_CONFIG_DIR?.trim(),
    // Plush's own code (and auth.env/.env next to it).
    process.cwd(),
  ];
  return [...new Set(out.filter((p): p is string => !!p).map((p) => path.resolve(p)))];
}
