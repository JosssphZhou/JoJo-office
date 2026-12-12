import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import { loadConfig, type Config } from '../config.js';

declare module '../config.js' { interface Config { source?: 'herdr' | 'native' } }
export const isHerdr = (cfg: Config) => cfg.source === 'herdr' || (cfg.source === undefined && process.env.AGENT_OFFICE_HERDR === '1');

/** CLI defaults to observation; programmatic native-server callers retain their existing behavior. */
export function sourceConfig(argv: string[]): Config {
  const args = [...argv];
  const at = args.indexOf('--source');
  const source = at < 0 ? (process.env.AGENT_OFFICE_SOURCE ?? (process.env.AGENT_OFFICE_HERDR === '0' ? 'native' : 'herdr')) : args.splice(at, 2)[1];
  if (source !== 'herdr' && source !== 'native') throw new Error('--source must be herdr or native');
  if (source === 'herdr') {
    if (!args.includes('--home') && !process.env.AGENT_OFFICE_HOME) args.push('--home', path.join(os.homedir(), '.local/state/agent-office-herdr'));
    // Refuse remote exposure before config loading can write anything.
    const host = args.includes('--host') ? args[args.indexOf('--host') + 1] : process.env.AGENT_OFFICE_HOST;
    if (host && host !== '127.0.0.1') throw new Error('herdr observation only listens on 127.0.0.1');
    args.push('--host', '127.0.0.1', '--no-open');
  }
  const cfg = loadConfig(args);
  cfg.source = source;
  if (source === 'herdr' && cfg.project) throw new Error('herdr floors come from workspaces; omit the project directory');
  validateObserver(cfg);
  return cfg;
}

/** The local connection and exact Host, independent of the browser's Origin. */
export function localObserverPeer(req: IncomingMessage, cfg: Config): boolean {
  if (!isHerdr(cfg) || cfg.host !== '127.0.0.1') return false;
  const remote = req.socket.remoteAddress;
  if (remote !== '127.0.0.1' && remote !== '::ffff:127.0.0.1') return false;
  if (req.headers['x-forwarded-for'] !== undefined || req.headers.forwarded !== undefined) return false;
  const hosts = new Set([`127.0.0.1:${cfg.port}`, `localhost:${cfg.port}`]);
  return hosts.has(req.headers.host ?? '');
}

/** Loopback + exact Host + same Origin prevents another website reading unauthenticated panes. */
export function localObserver(req: IncomingMessage, cfg: Config): boolean {
  if (!localObserverPeer(req, cfg)) return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  return !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;
}

/** A request from this computer in either source: loopback peer, exact Host, nothing a proxy forwarded, and not another website. */
export function localRequest(req: IncomingMessage, cfg: Config): boolean {
  const remote = req.socket.remoteAddress;
  if (remote !== '127.0.0.1' && remote !== '::ffff:127.0.0.1') return false;
  if (req.headers['x-forwarded-for'] !== undefined || req.headers.forwarded !== undefined) return false;
  const host = req.headers.host ?? '';
  if (host !== `127.0.0.1:${cfg.port}` && host !== `localhost:${cfg.port}`) return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  return !req.headers.origin || req.headers.origin === `${cfg.tls ? 'https' : 'http'}://${host}`;
}

export function validateObserver(cfg: Config): void {
  if (isHerdr(cfg) && (cfg.host !== '127.0.0.1' || cfg.tls || cfg.trustProxy)) throw new Error('herdr observation requires local HTTP on 127.0.0.1 without a proxy');
}
