import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import type { ClientMsg, PeerInfo, ServerMsg } from '../../shared/protocol.js';
import type { ToCloud, IceServer, RpcPath, SocialState } from '../../shared/federation/protocol.js';
import { cleanPeer, socialCommand, socialEvent } from '../../shared/federation/validation.js';
import { readPublisherToken, validateEndpoints } from '../publisher/security.js';
import { sceneSnapshot, sceneStructure, WorkExporter } from './scene.js';
import { registerFederation, type Federation } from './registry.js';
import { federationHttp } from './http.js';
export interface FederationOptions {
  url: string;
  tokenFile: string;
}
export function federationConfig(env: NodeJS.ProcessEnv = process.env): FederationOptions | undefined {
  if (!env.AGENT_OFFICE_FEDERATION_URL) return;
  if (!env.AGENT_OFFICE_FEDERATION_TOKEN_FILE) throw Error('Federation token file required');
  return { url: env.AGENT_OFFICE_FEDERATION_URL, tokenFile: env.AGENT_OFFICE_FEDERATION_TOKEN_FILE };
}
const CLOUD_TOYS = new Set([
  'ball',
  'cars',
  'car.move',
  'car.honk',
  'jukebox',
  'dice.rolled',
  'toss',
  'gong',
  'horn',
]);
const LOCAL_FIRST = new Set(['move', 'profile', 'floor.go']);
/** Embedded in the real office; remote events are presentation data, never input to dispatch(). */
export function startFederation(ctx: Ctx, options?: FederationOptions | null): () => void {
  const config = options === null ? undefined : (options ?? federationConfig());
  if (!config) return () => {};
  const url = new URL(config.url);
  if (url.pathname !== '/room/federation') throw Error('Federation endpoint required');
  const check = new URL(url);
  check.pathname = '/room/publisher';
  validateEndpoints('ws://127.0.0.1:4610/ws', check.href);
  const token = readPublisherToken(config.tokenFile),
    work = new WorkExporter();
  let ws: WebSocket | undefined,
    stopped = false,
    epoch = '',
    online = false,
    owner: Client | undefined,
    ice: IceServer[] = [],
    lastPong = 0,
    lastPing = 0,
    retryAt = 0,
    backoff = 1000,
    revision = 0,
    seq = 0,
    lastScene = '',
    lastExport = 0,
    lastPeers = '',
    voicedOwner = '';
  let deliveringCloud = false;
  function sendRemote(c: Client, message: ServerMsg) {
    const previous = deliveringCloud;
    deliveringCloud = true;
    try {
      ctx.sendTo(c, message);
    } finally {
      deliveringCloud = previous;
    }
  }
  const remote = new Map<string, PeerInfo>();
  const social = new Map<string, SocialState>();
  const pending = new Map<
    string,
    { resolve: (r: { status: number; body: unknown }) => void; reject: () => void; timer: NodeJS.Timeout }
  >();
  const eligible = (c: Client) =>
    !c.out &&
    !c.lanVisitor &&
    !c.peer.lite &&
    !c.visitorMode &&
    (c.localObserver === true || (ctx.cfg.source === 'herdr' && !!c.authenticated?.() && (c.admin || !!c.desktopName)));
  function pickOwner() {
    if (owner && ctx.clients.get(owner.id) === owner && eligible(owner)) return owner;
    const choices = [...ctx.clients.values()].filter(eligible);
    owner = choices.length === 1 ? choices[0] : undefined;
    return owner;
  }
  const send = (message: ToCloud) => {
    if (ws?.readyState === WebSocket.OPEN) {
      const data = JSON.stringify(message);
      if (Buffer.byteLength(data) <= 2200000 && ws.bufferedAmount < 4000000) ws.send(data);
    }
  };
  function voice(enabled: boolean, ids = [...remote.keys()]) {
    if (owner)
      sendRemote(owner, {
        t: 'voice.config',
        iceServers: enabled ? ice : [],
        enabled,
        generation: epoch,
        peerIds: ids,
      });
  }
  function clear() {
    online = false;
    voicedOwner = '';
    social.clear();
    const ids = [...remote.keys()];
    for (const id of ids) if (owner) sendRemote(owner, { t: 'peer.leave', id });
    remote.clear();
    voice(false, ids);
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject();
    }
    pending.clear();
  }
  function peers() {
    const c = pickOwner();
    if (c && online && voicedOwner !== c.id) {
      voicedOwner = c.id;
      voice(true);
    }
    const list = c ? [cleanPeer(c.peer)!].filter(Boolean) : [];
    const json = JSON.stringify(list);
    if (json !== lastPeers) {
      lastPeers = json;
      send({ type: 'federation.peers', epoch, peers: list });
    }
  }
  function publish() {
    const scene = sceneSnapshot(ctx),
      json = sceneStructure(scene);
    if (json !== lastScene) {
      lastScene = json;
      send({ type: 'federation.scene', epoch, revision: ++revision, scene });
    }
    send({
      type: 'federation.ambient',
      epoch,
      floors: scene.floors.map((f) => ({ floorId: f.info.id, dog: f.view.dog, cat: f.view.cat, away: f.view.away })),
    });
    send({ type: 'federation.work', epoch, seq: ++seq, floors: work.snapshot(ctx) });
    peers();
  }
  function receive(raw: WebSocket.RawData) {
    let m: any;
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!m || m.epoch !== epoch) return;
    if (m.type === 'federation.ready') {
      if (!Array.isArray(m.peers) || m.peers.length > 100 || !Array.isArray(m.iceServers) || m.iceServers.length > 16)
        return;
      online = true;
      ice = m.iceServers;
      pickOwner();
      for (const rawPeer of m.peers) {
        const p = cleanPeer(rawPeer);
        if (p && !ctx.clients.has(p.id)) {
          remote.set(p.id, p);
          if (owner) sendRemote(owner, { t: 'peer.join', peer: p });
        }
      }
      voice(true);
      publish();
    } else if (m.type === 'federation.state' && online) {
      if (typeof m.floorId !== 'string' || !m.state || typeof m.state !== 'object' || (m.to && m.to !== owner?.id))
        return;
      const raw = m.state;
      const state: SocialState = {
        ball: raw.ball,
        cars: raw.cars,
        jukebox: raw.jukebox,
        dice: raw.dice,
      };
      social.set(m.floorId, state);
      if (owner && owner.peer.floor === m.floorId) {
        sendRemote(owner, { t: 'ball', ball: state.ball });
        sendRemote(owner, { t: 'cars', cars: state.cars });
        sendRemote(owner, { t: 'jukebox', state: state.jukebox });
      }
    } else if (m.type === 'federation.event' && online) {
      const event = socialEvent(m.event);
      if (!event) return;
      const c = pickOwner();
      if (!c || (m.to && m.to !== c.id)) return;
      if (event.t === 'peer.join' || event.t === 'peer.update') {
        if (event.peer.id === c.id) {
          delete c.peer.seat;
          delete c.peer.drink;
          delete c.peer.throwing;
          const { seat, drink, throwing, smoking, voice, muted } = event.peer;
          Object.assign(c.peer, { seat, drink, throwing, smoking, voice, muted });
          // Position, floor and profile remain authoritative in the existing local session.
          sendRemote(c, { t: 'peer.update', peer: c.peer });
          return;
        }
        if (ctx.clients.has(event.peer.id)) return;
        const fresh = !remote.has(event.peer.id);
        remote.set(event.peer.id, event.peer);
        sendRemote(c, event);
        if (fresh) voice(true);
        return;
      }
      if (event.t === 'peer.leave') {
        remote.delete(event.id);
        sendRemote(c, event);
        voice(true);
        return;
      }
      if (event.t === 'peer.move') {
        const p = remote.get(event.id);
        if (p) Object.assign(p, { x: event.x, y: event.y, z: event.z, rotY: event.rotY, moving: event.moving });
      }
      if (event.t === 'peer.act') {
        const p = remote.get(event.id);
        if (p) {
          if (typeof event.smoke === 'boolean') p.smoking = event.smoke;
          if (event.drink !== undefined) {
            if (event.drink) p.drink = event.drink;
            else delete p.drink;
          }
          if (event.throwing !== undefined) {
            if (event.throwing) p.throwing = event.throwing;
            else delete p.throwing;
          }
        }
      }
      if (event.t === 'rtc' && !remote.has(event.from)) return;
      if (m.floorId && m.floorId !== c.peer.floor && event.t !== 'rtc') return;
      const state = social.get(m.floorId ?? c.peer.floor ?? '');
      if (state) {
        if (event.t === 'dice.rolled') {
          const { t, ...dice } = event;
          state.dice = dice;
        }
        if (event.t === 'ball') state.ball = event.ball;
        if (event.t === 'cars') state.cars = event.cars;
        if (event.t === 'jukebox') state.jukebox = event.state;
        if (event.t === 'car.move' && state.cars[event.car])
          Object.assign(state.cars[event.car], {
            x: event.x,
            z: event.z,
            rotY: event.rotY,
            speed: event.speed,
            steer: event.steer,
          });
      }
      sendRemote(c, event);
    } else if (m.type === 'federation.result' && typeof m.id === 'string') {
      const p = pending.get(m.id);
      if (p && Number.isInteger(m.status) && m.status >= 200 && m.status <= 599) {
        pending.delete(m.id);
        clearTimeout(p.timer);
        p.resolve({ status: m.status, body: m.body });
      }
    }
  }
  function connect() {
    epoch = randomUUID();
    lastScene = '';
    lastPeers = '';
    revision = 0;
    seq = 0;
    const socket = new WebSocket(url, {
      headers: { Authorization: `Bearer ${token}` },
      maxPayload: 2300000,
      handshakeTimeout: 10000,
      followRedirects: false,
    });
    ws = socket;
    socket.on('error', () => {});
    socket.on('pong', () => {
      lastPong = Date.now();
    });
    socket.on('open', () => {
      lastPong = Date.now();
      backoff = 1000;
      pickOwner();
      send({ type: 'federation.hello', version: 1, epoch });
      publish();
    });
    socket.on('message', receive);
    socket.on('close', () => {
      if (ws !== socket) return;
      clear();
      ws = undefined;
      retryAt = Date.now() + backoff;
      backoff = Math.min(backoff * 2, 30000);
    });
  }
  const bridge: Federation = {
    input(c, m) {
      if (!online || pickOwner() !== c) return false;
      const message = socialCommand(m);
      if (!message) return false;
      if (LOCAL_FIRST.has(message.t)) return false;
      if (message.t === 'rtc' && !remote.has(message.to)) return false;
      send({ type: 'federation.social', epoch, from: c.id, message });
      return true;
    },
    after(c, m) {
      if (!online || pickOwner() !== c || !LOCAL_FIRST.has(m.t)) return;
      const message = socialCommand(m);
      if (message) {
        peers();
        send({ type: 'federation.social', epoch, from: c.id, message });
      }
    },
    output(c, m) {
      if (pickOwner() !== c) return m;
      if (online && !deliveringCloud && CLOUD_TOYS.has(m.t)) return null;
      if (m.t === 'welcome' || m.t === 'floor.enter')
        return {
          ...m,
          ...(social.get(m.floor ?? '') ?? {}),
          peers: [...m.peers, ...[...remote.values()].filter((p) => !m.peers.some((x) => x.id === p.id))],
          ...(m.t === 'welcome' && online ? { ice } : {}),
        };
      return m;
    },
    http: () => false,
    stop() {
      stopped = true;
      clearInterval(timer);
      clear();
      ws?.terminate();
      work.stop();
      registerFederation(ctx, undefined);
    },
  };
  const host = {
    get online() {
      return online;
    },
    publicOrigin: url.origin.replace(/^ws/, 'http'),
    bindingRequired: () => !pickOwner(),
    bind: (id: string) => {
      const c = ctx.clients.get(id);
      if (!c || !eligible(c)) return false;
      const old = owner;
      if (old && old !== c) {
        for (const id of remote.keys()) sendRemote(old, { t: 'peer.leave', id });
        sendRemote(old, {
          t: 'voice.config',
          iceServers: [],
          enabled: false,
          generation: epoch,
          peerIds: [...remote.keys()],
        });
      }
      owner = c;
      for (const p of remote.values()) sendRemote(c, { t: 'peer.join', peer: p });
      voice(online);
      lastPeers = '';
      peers();
      return true;
    },
    ownerName: () => pickOwner()?.peer.name ?? 'Owner',
    rpc: (path: RpcPath, method: 'GET' | 'POST' | 'DELETE', body?: unknown) =>
      new Promise<{ status: number; body: unknown }>((resolve, reject) => {
        if (!online) return reject(Error('Offline'));
        if (pending.size >= 32) return reject(Error('Busy'));
        const id = randomUUID(),
          timer = setTimeout(() => {
            pending.delete(id);
            reject(Error('Timeout'));
          }, 6500);
        pending.set(id, { resolve, reject: () => reject(Error('Disconnected')), timer });
        send({ type: 'federation.rpc', epoch, id, method, path, body });
      }),
  };
  bridge.http = federationHttp(ctx, host);
  registerFederation(ctx, bridge);
  const timer = setInterval(() => {
    if (stopped) return;
    if (!ws && Date.now() >= retryAt) connect();
    if (ws?.readyState === WebSocket.OPEN) {
      if (Date.now() - lastPong > 15000) {
        ws.terminate();
        return;
      }
      if (Date.now() - lastPing > 5000) {
        lastPing = Date.now();
        ws.ping();
      }
      peers();
      if (Date.now() - lastExport > 2000) {
        lastExport = Date.now();
        publish();
      }
    }
  }, 150);
  connect();
  return () => bridge.stop();
}
