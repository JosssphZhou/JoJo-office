import { lockRoom } from './lock.js';
import type { Client } from '../office/client.js';
import type { ServerMsg } from '../../shared/protocol.js';
import { visitorOutput } from '../visitor-rules/policy.js';
import { startVisitorServer } from '../visitor/server.js';
import type { VisitorCtx, VisitorOptions } from '../visitor/context.js';
import { RoomStore } from './store.js';
import { LiveSource } from './live-source.js';
import { SceneState } from './scene.js';
import { Federation } from './federation.js';
import { cookieToken, roomHttp, sameOrigin } from './http.js';
export interface RoomOptions extends Partial<VisitorOptions> {
  stateDir: string;
  secureCookies?: boolean;
}
/** Permanent social room with the local office's scene and one bounded federation connection. */
export async function startRoomServer(options: RoomOptions) {
  if (options.secureCookies === false && !['127.0.0.1', 'localhost', '::1'].includes(options.host ?? '127.0.0.1'))
    throw Error('Insecure cookies require a loopback host');
  const unlock = lockRoom(options.stateDir);
  try {
    const store = new RoomStore(options.stateDir),
      secure = options.secureCookies !== false,
      scene = new SceneState(options.stateDir);
    let ctx: VisitorCtx | undefined, source: LiveSource;
    const pending = new Map<string, NodeJS.Timeout>(),
      sessions = new WeakMap<Client, string>();
    const valid = (c: Client) => {
      const m = store.session(sessions.get(c));
      return m && m.id === c.accountId ? m : undefined;
    };
    const refresh = (id: string) => {
      for (const c of ctx?.clients.values() ?? []) {
        if (c.accountId !== id) continue;
        c.live = undefined;
        c.liveAway = 0;
        c.ws.close(4001, 'Permissions changed');
      }
    };
    const federation = new Federation({ store, scene, secure, ctx: () => ctx, source: () => source, changed: refresh });
    const output = (c: Client, msg: ServerMsg): ServerMsg | undefined => {
      const member = valid(c);
      if (!member) return;
      const read = store.canRead(member.id);
      c.terminalsGranted = read;
      c.peer.visitor = { terminals: read };
      if (msg.t === 'welcome')
        msg = {
          ...msg,
          version: 'room-federation-1',
          me: { admin: false, visitor: true, canGrantTerminals: false, account: { name: member.name, role: 'member' } },
          map: scene.value?.map ?? msg.map,
        };
      if (!read) {
        if (msg.t === 'ping' && msg.target.type === 'worker') msg = { ...msg, target: { type: 'ground' } };
        if (msg.t === 'welcome' || msg.t === 'floor.enter')
          msg = {
            ...msg,
            workers: [],
            ...(msg.t === 'welcome'
              ? { floors: msg.floors.map((f) => ({ ...f, workers: 0, busy: 0, waiting: 0 })) }
              : {}),
          };
        if (msg.t === 'floors')
          msg = { ...msg, floors: msg.floors.map((f) => ({ ...f, workers: 0, busy: 0, waiting: 0 })) };
        if (
          msg.t.startsWith('worker.') ||
          msg.t.startsWith('task.') ||
          msg.t === 'tests.state' ||
          msg.t === 'desk.said'
        )
          return;
      }
      if (msg.t === 'dispatcher.state') return { ...msg, connected: federation.online };
      const safe = visitorOutput(c, msg);
      // Scene-only owl/castle shapes contain no live task text; preserve their physical appearance.
      if (
        safe &&
        (msg.t === 'welcome' || msg.t === 'floor.enter') &&
        (safe.t === 'welcome' || safe.t === 'floor.enter')
      )
        return { ...safe, castle: msg.castle, owl: msg.owl };
      return safe;
    };
    const http = roomHttp({ store, scene, secure, online: () => federation.online, changed: refresh, ctx: () => ctx });
    const app = await startVisitorServer(options, {
      floors: scene.defs(),
      director: (host) => (source = new LiveSource(host)),
      request: http,
      output,
      authorize: (req) => !!scene.value && sameOrigin(req, secure) && !!store.session(cookieToken(req)),
      clientId: (req) => 'room:' + store.session(cookieToken(req))!.id,
      extraPeers: () => federation.extraPeers(),
      arrivalFloor: () => {
        const ownerFloor = federation.extraPeers()[0]?.floor;
        if (ownerFloor && (ownerFloor === '@roof' || ctx?.floors.has(ownerFloor))) return ownerFloor;
        // Herdr's lobby is the original source identity, irrespective of source enumeration order.
        return ctx?.floors.has('herdr-all') ? 'herdr-all' : undefined;
      },
      floorView: (id, base) => ({ ...scene.view(id, base), ...(id ? federation.socialState(id) : {}) }),
      incoming: (ctx, c, msg) => federation.incoming(ctx, c, msg),
      outbound: (msg, floor) => federation.outbound(msg, floor),
      upgrade: (req, socket, head) => federation.upgrade(req, socket, head),
      connected(current, c, req) {
        ctx = current;
        const token = cookieToken(req)!,
          m = store.session(token)!;
        sessions.set(c, token);
        c.accountId = m.id;
        c.peer.name = m.name;
        c.terminalsGranted = store.canRead(m.id);
        c.peer.visitor = { terminals: c.terminalsGranted };
        const previous = ctx.clients.get(c.id);
        if (previous) previous.ws.close(4001, 'Session replaced');
        clearTimeout(pending.get(m.id));
        pending.delete(m.id);
        c.ws.on('close', () => {
          if (
            [...current.clients.values()].some(
              (other) => other !== c && other.accountId === m.id && other.ws.readyState === 1,
            )
          )
            return;
          clearTimeout(pending.get(m.id));
          const timer = setTimeout(() => {
            store.clearGrant(m.id);
            pending.delete(m.id);
          }, 15000);
          timer.unref();
          pending.set(m.id, timer);
        });
      },
    });
    ctx = app.ctx;
    if (scene.value) scene.install(ctx);
    const watchdog = setInterval(() => {
      federation.tick();
      for (const c of ctx!.clients.values()) if (!valid(c)) c.ws.close(4001, 'Session expired');
    }, 5000);
    watchdog.unref();
    return {
      ...app,
      store,
      scene,
      source: source!,
      federation,
      shutdown() {
        clearInterval(watchdog);
        for (const t of pending.values()) clearTimeout(t);
        federation.shutdown();
        app.shutdown();
        unlock();
      },
    };
  } catch (error) {
    unlock();
    throw error;
  }
}
