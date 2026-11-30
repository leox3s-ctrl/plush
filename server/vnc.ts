/**
 * Live view: forwards the UI's WebSocket to noVNC (websockify) in the agent's container.
 *
 * noVNC listens in the container and is only bound to the host's 127.0.0.1; from outside it is only reachable through this
 * proxy, so behind sign-in. As with EventSource, the token comes as ?access_token= (a WebSocket can't
 * set a header). The Origin must be there and match the server's address, otherwise a foreign web page in the
 * browser could reach a local Plush without sign-in and remote-control the computer. The only client is the
 * web UI (also inside the Mac and iPhone app, which load it from the server), and a browser always sends Origin.
 */
import net from 'node:net';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { authOn, memberForToken } from './auth.ts';
import { db } from './store.ts';
import { status, viewing } from './computer.ts';
/** Where the published noVNC ports are. In the Docker image on the Mac: host.docker.internal (deploy/selfhost). */
const VNC_HOST = process.env.TEAMWERK_VNC_HOST || '127.0.0.1';

const PATH = /^\/api\/agents\/([^/]+)\/computer\/vnc$/;

function refuse(socket: Duplex, code: number, text: string) {
  socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Same host as the request. Without an Origin: refused. Behind a proxy, X-Forwarded-Host counts. */
export function originOk(req: Pick<IncomingMessage, 'headers'>): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  let host: string;
  try { host = new URL(origin).host; } catch { return false; }
  const fwd = String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim();
  return host === req.headers.host || (!!fwd && host === fwd);
}

/** Handles an HTTP upgrade. Returns false if the path isn't the live view, so another handler may take it. */
export function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const m = url.pathname.match(PATH);
  if (!m) return false;
  socket.on('error', () => socket.destroy());
  void (async () => {
    if (!originOk(req)) return refuse(socket, 403, 'Forbidden');
    if (authOn && !(await memberForToken(url.searchParams.get('access_token')))) return refuse(socket, 401, 'Unauthorized');
    const agentId = decodeURIComponent(m[1]);
    const agent = db.agents.find((a) => a.id === agentId);
    if (!agent?.tools.includes('computer')) return refuse(socket, 404, 'Not Found');
    const st = await status(agentId);
    if (st.state !== 'running' || !st.vncPort) return refuse(socket, 409, 'Conflict');
    // The browser may have gone while we checked: its 'close' is already past, the viewer would count forever.
    if (socket.destroyed) return;

    const up = net.connect(st.vncPort, VNC_HOST);
    let counted = false;
    const close = () => { up.destroy(); socket.destroy(); if (counted) { counted = false; viewing(agentId, -1); } };
    up.on('error', close); up.on('close', close); socket.on('close', close);
    up.on('connect', () => {
      if (socket.destroyed) return close();
      // The browser's handshake, minus anything personal (token in the URL, cookies, auth), to websockify in the container.
      const lines = ['GET /websockify HTTP/1.1', `Host: ${VNC_HOST}:${st.vncPort}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        if (/^(host|cookie|authorization|origin|x-forwarded-.*)$/i.test(k)) continue;
        lines.push(`${k}: ${req.rawHeaders[i + 1]}`);
      }
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head?.length) up.write(head);
      socket.pipe(up).pipe(socket);
      counted = true; viewing(agentId, 1);
    });
  })().catch(() => socket.destroy());
  return true;
}
