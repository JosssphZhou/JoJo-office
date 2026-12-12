import { CloudSocial } from './social.js';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, ServerMsg, PeerInfo } from '../../shared/protocol.js';
import { RPC_PATHS, type ToCloud, type FromCloud } from '../../shared/federation/protocol.js';
import { cleanPeer, socialCommand, socialEvent, wireId } from '../../shared/federation/validation.js';
import type { VisitorClient, VisitorCtx } from '../visitor/context.js';
import type { LiveSource } from './live-source.js';
import type { SceneState } from './scene.js';
import type { RoomStore } from './store.js';
import { roomPath } from './path.js';
import { federationRpc } from './federation-rpc.js';
interface Host {
  store: RoomStore;
  scene: SceneState;
  secure: boolean;
  ctx(): VisitorCtx | undefined;
  source(): LiveSource;
  changed(id: string): void;
}
/** This transport accepts scene/work and a narrow social vocabulary, never local commands. */
export class Federation {
  private wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  private socket?: WebSocket;
  private epoch?: string;
  private revision = -1;
  private lastFrame = 0;
  private peers = new Map<string, PeerInfo>();
  private relaying = false;
  private publicOrigin = '';
  private social: CloudSocial;
  constructor(private host: Host) {
    this.social = new CloudSocial({
      ctx: host.ctx,
      sendOwner: (msg, to, floorId) => {
        const event = socialEvent(msg);
        if (event && this.epoch)
          this.send({ type: 'federation.event', epoch: this.epoch, to, event, ...(floorId ? { floorId } : {}) });
      },
    });
  }
  socialState(floorId: string) {
    return this.host.ctx() ? this.social.state(floorId) : undefined;
  }
  private sendState(to: string, floorId: string | undefined) {
    if (!floorId || !this.epoch) return;
    const state = this.social.state(floorId);
    if (state) this.send({ type: 'federation.state', epoch: this.epoch, to, floorId, state });
  }
  get online() {
    return !!this.epoch && this.socket?.readyState === 1;
  }
  extraPeers() {
    return [...this.peers.values()];
  }
  private send(msg: FromCloud) {
    if (this.socket?.readyState === 1 && this.socket.bufferedAmount < 4 * 1024 * 1024)
      this.socket.send(JSON.stringify(msg));
  }
  outbound(msg: ServerMsg, floorId?: string) {
    if (this.relaying || !this.epoch) return;
    const event = socialEvent(msg);
    if (event) this.send({ type: 'federation.event', epoch: this.epoch, event, ...(floorId ? { floorId } : {}) });
  }
  incoming(_ctx: VisitorCtx, c: VisitorClient, msg: ClientMsg) {
    if (msg.t !== 'rtc') return this.social.cloud(c, msg);
    const clean = socialCommand(msg);
    if (clean?.t !== 'rtc') return true;
    if (this.peers.has(clean.to) && this.epoch) {
      this.send({
        type: 'federation.event',
        epoch: this.epoch,
        to: clean.to,
        event: { t: 'rtc', from: c.id, data: clean.data },
      });
      return true;
    }
    // Browser-to-browser RTC still uses the ordinary room handler, but never an invented target.
    return !this.host.ctx()?.clients.has(clean.to);
  }
  tick() {
    if (this.socket && Date.now() - this.lastFrame > 15000) {
      this.socket.terminate();
      this.disconnect();
    }
  }
  shutdown() {
    this.socket?.terminate();
    this.disconnect();
    this.wss.close();
  }
  private relay(fn: () => void) {
    this.relaying = true;
    try {
      fn();
    } finally {
      this.relaying = false;
    }
  }
  private disconnect() {
    this.socket = undefined;
    this.epoch = undefined;
    this.host.source().offline();
    if (this.host.ctx()) this.social.remove();
    const ctx = this.host.ctx();
    if (ctx)
      this.relay(() => {
        for (const id of this.peers.keys()) ctx.broadcast({ t: 'peer.leave', id });
        ctx.floorsChanged();
      });
    this.peers.clear();
  }
  upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
    const pathname = roomPath(req.url);
    if (pathname === undefined) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return true;
    }
    if (pathname === '/room/publisher') {
      socket.end('HTTP/1.1 410 Gone\r\nConnection: close\r\n\r\n');
      return true;
    }
    if (pathname !== '/room/federation') return false;
    const supplied = Buffer.from(req.headers.authorization?.replace(/^Bearer /, '') ?? ''),
      expected = Buffer.from(this.host.store.publisherToken);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return true;
    }
    let publicOrigin: string;
    try {
      const origin = new URL(`${this.host.secure ? 'https' : 'http'}://${req.headers.host}`);
      if (origin.host !== req.headers.host || origin.username || origin.password || origin.pathname !== '/')
        throw Error('Invalid host');
      publicOrigin = origin.origin;
    } catch {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return true;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.socket?.terminate();
      this.disconnect();
      this.socket = ws;
      this.lastFrame = Date.now();
      this.revision = -1;
      this.publicOrigin = publicOrigin;
      ws.on('message', (raw) => {
        if (this.socket !== ws) return;
        try {
          this.receive(JSON.parse(raw.toString()));
          this.lastFrame = Date.now();
        } catch (error) {
          const allowed = [
            'Invalid worker identity',
            'Invalid work floor',
            'Invalid work snapshot',
            'Invalid worker',
            'Invalid terminal',
          ];
          const reason =
            error instanceof Error && allowed.includes(error.message) ? error.message : 'Invalid federation message';
          console.warn('[room federation] Rejected source message:', reason);
          ws.close(1008, reason);
        }
      });
      ws.on('close', () => {
        if (this.socket === ws) this.disconnect();
      });
      ws.on('error', () => ws.terminate());
    });
    return true;
  }
  private receive(raw: unknown) {
    if (!raw || typeof raw !== 'object') throw Error('Invalid message');
    const msg = raw as ToCloud,
      ctx = this.host.ctx();
    if (!ctx) throw Error('Room not ready');
    if (msg.type === 'federation.hello') {
      if (this.epoch || msg.version !== 1 || !wireId(msg.epoch)) throw Error('Invalid hello');
      this.epoch = msg.epoch;
      this.host.source().reset();
      this.host.store.localOwner();
      this.send({
        type: 'federation.ready',
        epoch: this.epoch,
        peers: [...ctx.clients.values()].map((c) => c.peer),
        iceServers: ctx.ice.servers('local-owner'),
      });
      return;
    }
    if (!this.epoch || msg.epoch !== this.epoch) throw Error('Stale epoch');
    if (msg.type === 'federation.scene') {
      if (!Number.isSafeInteger(msg.revision) || msg.revision <= this.revision) throw Error('Invalid revision');
      this.host.scene.save(msg.scene, ctx);
      this.revision = msg.revision;
      for (const p of this.peers.values()) this.sendState(p.id, p.floor);
      return;
    }
    if (msg.type === 'federation.ambient') {
      this.host.scene.ambient(msg.floors, ctx);
      return;
    }
    if (msg.type === 'federation.work') {
      this.host.source().acceptWork(msg.seq, msg.floors, new Set(ctx.floors.keys()));
      ctx.floorsChanged();
      return;
    }
    if (msg.type === 'federation.peers') {
      if (!Array.isArray(msg.peers) || msg.peers.length > 1) throw Error('One local owner only');
      const next = new Map<string, PeerInfo>();
      for (const raw of msg.peers) {
        const p = cleanPeer(raw);
        if (
          !p ||
          ctx.clients.has(p.id) ||
          next.has(p.id) ||
          (p.floor && p.floor !== '@roof' && !ctx.floors.has(p.floor))
        )
          throw Error('Invalid owner peer');
        next.set(p.id, p);
      }
      this.relay(() => {
        for (const id of this.peers.keys()) if (!next.has(id)) ctx.broadcast({ t: 'peer.leave', id });
        for (const p of next.values())
          ctx.broadcast({ t: this.peers.has(p.id) ? 'peer.update' : 'peer.join', peer: p });
      });
      const before = this.peers;
      this.peers = next;
      if (!next.size) this.social.remove();
      for (const p of next.values()) {
        this.social.bind(p);
        if (!before.has(p.id) || before.get(p.id)?.floor !== p.floor) this.sendState(p.id, p.floor);
      }
      ctx.floorsChanged();
      return;
    }
    if (msg.type === 'federation.social') {
      const owner = this.peers.get(msg.from),
        command = socialCommand(msg.message);
      if (!owner || !command) throw Error('Invalid social message');
      this.ownerSocial(ctx, owner, command);
      return;
    }
    if (msg.type === 'federation.rpc') {
      if (
        !wireId(msg.id) ||
        !(RPC_PATHS as readonly string[]).includes(msg.path) ||
        JSON.stringify(msg.body ?? null).length > 4096
      )
        throw Error('Invalid RPC');
      const result = federationRpc(this.host.store, ctx, msg, {
        publicOrigin: this.publicOrigin,
        online: this.online,
        sceneVersion: this.host.scene.version(),
        ownerOnline: this.peers.size > 0,
        changed: this.host.changed,
      });
      this.send({ type: 'federation.result', epoch: this.epoch, id: msg.id, ...result });
      return;
    }
    throw Error('Unknown federation message');
  }
  private ownerSocial(ctx: VisitorCtx, owner: PeerInfo, msg: ReturnType<typeof socialCommand> & {}) {
    if (msg.t === 'rtc') {
      const target = ctx.clients.get(msg.to);
      if (target) this.relay(() => ctx.sendTo(target, { t: 'rtc', from: owner.id, data: msg.data }));
      return;
    }
    this.social.local(msg);
    this.outbound({ t: 'peer.update', peer: owner });
    if (msg.t === 'floor.go') this.sendState(owner.id, owner.floor);
  }
}
