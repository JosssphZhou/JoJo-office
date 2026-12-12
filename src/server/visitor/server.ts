import type { VisitorExtensions } from './extensions.js';
import { visitorOutput, cancelEscort } from '../visitor-rules/policy.js';
// The visitor office (`agent-office visitor`): the same building, to walk around and play in, with
// made-up employees. This is its composition root, and it is a different one from the office's own
// (server/server.ts) on purpose. It never imports the herdr source, the worker manager, terminals,
// GitHub, Linear, the hook server, accounts or the office's config, and it runs no program: what it
// loads is the pets and the toys, the handlers that pass visitors' moves between browsers, and the
// demo (demo/*). tests/visitor-isolation.test.ts follows every import from here to check.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { OFFICE_PLAN } from '../../shared/maps/index.js';
import type { ChatLine, ServerMsg } from '../../shared/protocol.js';
import { findPublicDir } from '../http/static.js';
import { clientIp } from '../http/util.js';
import { navigation, onConnection } from './connection.js';
import type { VisitorClient, VisitorCtx, VisitorOptions } from './context.js';
import { DEMO_FLOORS, LOBBY_ID } from './demo/cast.js';
import { Director, type DirectorHost, type DirectorOptions } from './demo/director.js';
import { VisitorFloor } from './floor.js';
import { requestHandler } from './http.js';
import { iceSource } from './ice.js';
import { LANGS, langOf, type Lang } from './lang.js';
import { MACHINE_EVERY_MS, machineState } from './machine.js';

export const VISITOR_DEFAULTS: VisitorOptions = { host: '127.0.0.1', port: 4720, maxVisitors: 24, maxPerAddress: 8, trustProxy: false, chat: true, turn: [] };

/**
 * Where a visitor comes from, for the limit on connections from one address. Behind a tunnel or a
 * platform's router every connection comes from the router, so the address is the one it names:
 * in the header the office was told to read (--address-header: Fly.io's fly-client-ip, Cloudflare's
 * cf-connecting-ip), which that router writes itself whatever the browser sent; else (--trust-proxy)
 * the last hop of X-Forwarded-For, the one the nearest proxy added, as in the office's own clientIp.
 * No other header a browser sends is looked at.
 */
function addressOf(req: http.IncomingMessage, opts: Pick<VisitorOptions, 'trustProxy' | 'addressHeader'>): string {
  const named = opts.addressHeader && req.headers[opts.addressHeader];
  if (typeof named === 'string' && named.trim()) return named.split(',').pop()!.trim().slice(0, 64);
  return clientIp(req, opts.trustProxy).slice(0, 64);
}
/**
 * This machine, a private network, or nobody knows: not counted against the limit for one address.
 * A browser here, a tunnel that wasn't said to be one, a home network, and a platform whose last
 * hop is its own router all look like this, and holding every visitor to one address's share there
 * would keep people out. The limit on everyone (--max-visitors) still holds.
 */
function isPrivate(address: string): boolean {
  const a = address.replace(/^::ffff:/i, '').toLowerCase();
  if (a === '' || a === '?' || a === '::1') return true;
  if (/^(127|10)\./.test(a) || /^192\.168\./.test(a) || /^169\.254\./.test(a)) return true;
  const m = /^(172|100)\.(\d+)\./.exec(a);
  if (m) return m[1] === '172' ? Number(m[2]) >= 16 && Number(m[2]) <= 31 : Number(m[2]) >= 64 && Number(m[2]) <= 127;
  return /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
}

/** The most of a message a browser may send: a call's offer is a few kilobytes. */
const MAX_PAYLOAD = 64 * 1024;
/** The most waiting to go out to a browser before droppable messages (walking, screens) skip it. */
const SLOW_BYTES = 4 * 1024 * 1024;

export async function startVisitorServer(given: Partial<VisitorOptions> = {}, extensions: VisitorExtensions = {}) {
  const opts: VisitorOptions = { ...VISITOR_DEFAULTS, ...given };
  const publicDir = opts.publicDir ?? findPublicDir();
  // The toys' own folder: a new one for this run unless one was named. Nothing of the real office is in it.
  const ownState = !opts.stateDir;
  const stateDir = opts.stateDir ? path.resolve(opts.stateDir) : mkdtempSync(path.join(os.tmpdir(), 'agent-office-visitor-'));
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });

  const clients = new Map<string, VisitorClient>();
  const floors = new Map<string, VisitorFloor>();
  const open = (c: VisitorClient) => c.ws.readyState === WebSocket.OPEN;
  const said: ChatLine[] = [];

  const ctx = { opts, publicDir, clients, floors, extensions } as VisitorCtx;
  const sendTo: VisitorCtx['sendTo'] = (c, msg) => {
    const safe = (extensions.output ?? visitorOutput)(c, msg);
    if (safe && c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(safe));
  };
  /** One JSON for everyone it goes to. */
  const sendAll = (to: (c: VisitorClient) => boolean, msg: ServerMsg, droppable = false) => {
    const json = JSON.stringify(msg);
    for (const c of clients.values()) {
      if (!to(c) || !open(c) || (droppable && c.ws.bufferedAmount > SLOW_BYTES)) continue;
      const safe = (extensions.output ?? visitorOutput)(c, msg);
      if (safe) c.ws.send(safe === msg ? json : JSON.stringify(safe));
    }
  };
  const localized: VisitorCtx['localized'] = (to, msg, droppable = false) => {
    const json: Partial<Record<Lang, string>> = {};
    for (const c of clients.values()) {
      if (!to(c) || !open(c) || (droppable && c.ws.bufferedAmount > SLOW_BYTES)) continue;
      const original = msg(c.lang), safe = (extensions.output ?? visitorOutput)(c, original);
      if (safe) c.ws.send(safe === original ? (json[c.lang] ??= JSON.stringify(original)) : JSON.stringify(safe));
    }
  };
  const toFloor: VisitorCtx['toFloor'] = (floor, msg, droppable) => { extensions.outbound?.(msg, floor.id); sendAll((c) => c.peer.floor === floor.id, msg, droppable); };

  let floorsTimer: NodeJS.Timeout | undefined;
  const floorsSent: Partial<Record<Lang, string>> = {};
  const people = (floorId: string) => [...clients.values()].filter((c) => c.peer.floor === floorId);
  Object.assign(ctx, {
    sendTo,
    localized,
    toFloor,
    broadcast: (msg, except, droppable) => { extensions.outbound?.(msg); sendAll((c) => c.id !== except, msg, droppable); },
    toastFloor: (floor, text, level = 'info') => floor && toFloor(floor, { t: 'toast', text, level }),
    toNeighbors: (c, msg, droppable) => { extensions.outbound?.(msg, c.peer.floor); if (c.peer.floor) sendAll((o) => o.id !== c.id && o.peer.floor === c.peer.floor, msg, droppable); },
    warn: (c, error) => error && sendTo(c, { t: 'toast', text: error, level: 'warn' }),
    floorOf: (c) => (c.peer.floor ? floors.get(c.peer.floor) : undefined),
    floorInfos: (lang) => [...floors.values()].map((f) => ({ ...f.info(ctx.director.counts(f.id), people(f.id).length), ...(f.id === LOBBY_ID && lang === 'en' ? { name: 'Lobby' } : {}) })),
    // The elevator's counts change with every employee and every arrival; everyone hears at most a few times a second.
    floorsChanged: () => {
      floorsTimer ??= setTimeout(() => {
        floorsTimer = undefined;
        const changed = new Set<Lang>();
        for (const lang of LANGS) {
          const json = JSON.stringify(ctx.floorInfos(lang));
          if (floorsSent[lang] !== json) changed.add(lang);
          floorsSent[lang] = json;
        }
        if (changed.size) localized((c) => changed.has(c.lang), (lang) => ({ t: 'floors', floors: ctx.floorInfos(lang) }));
      }, 250);
    },
    chat: {
      add: (line) => {
        said.push(line);
        if (said.length > 100) said.shift();
      },
      recent: (n) => said.slice(-n),
    },
    maps: { plan: () => OFFICE_PLAN },
    ice: iceSource({ turn: opts.turn, turnSecret: opts.turnSecret, cloudflare: opts.turnCloudflare }, opts.fetch),
  } satisfies Partial<VisitorCtx>);
  Object.assign(ctx, navigation(ctx));

  // The demo's employees, already at work by the time the first floor opens.
  ctx.director = (extensions.director ?? ((host: DirectorHost, options?: DirectorOptions) => new Director(host, options)))(
    {
      toFloor: (floorId, msg, droppable) => localized((c) => c.peer.floor === floorId, msg, droppable),
      toAll: (msg) => localized(() => true, msg),
      toViewers: (workerId, msg, added, floorId) => {
        // Someone reading further up keeps their place: what's new goes in below what they see. A new screen brings everyone back down.
        for (const c of clients.values()) {
          if ((floorId && c.peer.floor !== floorId) || c.live !== workerId || !c.liveAway) continue;
          c.liveAway = added ? Math.min(c.liveAway + added[c.lang], ctx.director.scrollable(workerId, c.lang)) : 0;
          sendTo(c, { t: 'live.scrolled', workerId, away: c.liveAway });
        }
        localized((c) => c.live === workerId && !c.liveAway && (!floorId || c.peer.floor === floorId), msg);
      },
      changed: (floorId, worker) => {
        floors.get(floorId)?.dog.onWorker(worker);
        ctx.floorsChanged();
      },
    },
    { seed: opts.seed },
  );
  for (const def of extensions.floors ?? DEMO_FLOORS) {
    const floor: VisitorFloor = new VisitorFloor(
      def,
      stateDir,
      {
        workers: () => ctx.director.workers(def.id, 'en'),
        peers: () => people(def.id).map((c) => c.peer),
        emit: (msg) => toFloor(floor, msg),
      },
      ctx.director.table(def.id),
    );
    floors.set(def.id, floor);
    for (const w of ctx.director.workers(def.id, 'en')) floor.dog.onWorker(w);
  }
  ctx.director.start();
  // A TURN login from Cloudflare, when there is a key for one: asked for before anyone walks in.
  await ctx.ice.start();

  const fallback = requestHandler(ctx);
  const server = http.createServer((req, res) => { if (!extensions.request?.(ctx, req, res)) fallback(req, res); });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const refuse = (status: string) => {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://x').pathname;
    } catch {
      // refused below
    }
    if (extensions.upgrade?.(req, socket, head)) return;
    if (extensions.authorize && !extensions.authorize(req)) return refuse('401 Unauthorized');
    if (pathname !== '/ws') return refuse('404 Not Found');
    const address = addressOf(req, opts);
    const full = clients.size >= opts.maxVisitors || (!isPrivate(address) && [...clients.values()].filter((c) => c.address === address).length >= opts.maxPerAddress);
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (full) {
        // The page keeps knocking by itself, and gets in when someone leaves.
        ws.send(JSON.stringify({ t: 'toast', text: 'The office is full right now', level: 'warn' } satisfies ServerMsg));
        return ws.close(1013, 'Full');
      }
      onConnection(ctx, ws, req, { lang: langOf(req), address });
    });
  });

  // Dead connections are dropped so nobody lingers in the office as a ghost; the wall monitor ticks.
  const heartbeat = setInterval(() => {
    for (const c of clients.values()) {
      if (!c.isAlive) {
        c.ws.terminate();
        continue;
      }
      c.isAlive = false;
      c.ws.ping();
    }
  }, 20_000);
  const monitor = setInterval(() => ctx.broadcast({ t: 'machine', state: machineState(Date.now()) }, undefined, true), MACHINE_EVERY_MS);
  heartbeat.unref();
  monitor.unref();

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, opts.host, () => resolve());
  });

  const shutdown = () => {
    clearInterval(heartbeat);
    clearInterval(monitor);
    clearTimeout(floorsTimer);
    ctx.director.stop();
    ctx.ice.stop();
    for (const f of floors.values()) f.shutdown();
    for (const c of clients.values()) { cancelEscort(c); c.ws.close(); }
    wss.close();
    server.close();
    if (ownState) rmSync(stateDir, { recursive: true, force: true });
  };

  return { server, shutdown, ctx, port: (server.address() as { port: number }).port, publicDir, stateDir };
}
