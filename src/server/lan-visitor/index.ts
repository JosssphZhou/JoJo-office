import http from 'node:http';
import { isIP } from 'node:net';
import { WebSocketServer } from 'ws';
import type { Ctx } from '../office/context.js';
import { onConnection } from '../ws/connection.js';
import { issueVisitorToken, visitorToken } from '../visitor-rules/http.js';
import { lanRequest } from './http.js';

export interface LanVisitorConfig { port: number; host?: string }
/** Disabled by default. An explicit port starts a second listener without changing the office host. */
export function lanConfig(env: NodeJS.ProcessEnv = process.env): LanVisitorConfig | undefined {
  if (!env.AGENT_OFFICE_LAN_VISITOR_PORT) return;
  const raw = env.AGENT_OFFICE_LAN_VISITOR_PORT;
  if (!/^\d+$/.test(raw)) throw new Error('AGENT_OFFICE_LAN_VISITOR_PORT must be a port number');
  return { port: Number(raw), host: env.AGENT_OFFICE_LAN_VISITOR_HOST || '0.0.0.0' };
}
/** A second socket on the same context, with its own HTTP/WS policies. No credentials are inspected. */
export async function startLanVisitor(ctx: Ctx, main: http.Server, shutdown: () => void, option?: LanVisitorConfig | null) {
  let server: http.Server | undefined;
  let wss: WebSocketServer | undefined;
  const stop = () => { for (const ws of wss?.clients ?? []) ws.terminate(); wss?.close(); server?.close(); };
  try {
    const cfg = option === null ? undefined : option ?? lanConfig();
    if (!cfg) return;
    if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535 || cfg.port === ctx.cfg.port) throw new Error('LAN visitor port must be 1–65535 and distinct from the office port');
    const host = cfg.host ?? '0.0.0.0';
    if (!isIP(host)) throw new Error('LAN visitor host must be an IP address');
    const handler = lanRequest(ctx);
    server = http.createServer((req, res) => { issueVisitorToken(req, res); handler(req, res); });
    server.requestTimeout = 10000;
    wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
    const connections = wss;
    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy());
      const refuse = () => { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); };
      let url: URL;
      try { url = new URL(req.url ?? '/', 'http://lan'); } catch { return refuse(); }
      // Check this listener's actual port, never a forwarded address or the office cfg's host.
      const authority = req.headers.host;
      let validHost = false;
      try { validHost = !!authority && new URL(`http://${authority}`).port === String(cfg.port); } catch { /* bad host */ }
      if (url.pathname !== '/ws' || !validHost || req.headers['sec-fetch-site'] === 'cross-site' ||
          (req.headers.origin && req.headers.origin !== `http://${authority}`)) return refuse();
      connections.handleUpgrade(req, socket, head, ws => onConnection(ctx, ws, url, {}, undefined, visitorToken(req), true));
    });
    main.once('close', stop);
    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject);
      server!.listen(cfg.port, host, () => resolve());
    });
    return server;
  } catch (err) { stop(); shutdown(); throw err; }
}
