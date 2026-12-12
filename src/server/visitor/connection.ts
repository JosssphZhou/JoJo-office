import { visitorToken } from '../visitor-rules/http.js';
import { visitorMessage, safeArrival, cancelEscort } from '../visitor-rules/policy.js';
// A visitor's browser comes in: where they arrive, the welcome with everything they see, then whatever
// they send (handlers.ts) until they leave. Nobody signs in: a visitor is a name and a character.
import { randomBytes } from 'node:crypto';
import type http from 'node:http';
import type { WebSocket } from 'ws';
import { lookFromSeed, sanitizeLook, wearFromParam } from '../../shared/avatar.js';
import { EMPTY_PLAN } from '../../shared/floorplan.js';
import { elevatorSpot } from '../../shared/layout.js';
import { OFFICE_MAP } from '../../shared/maps/index.js';
import type { ClientMsg, FloorView, ProjectInfo, ServerMsg } from '../../shared/protocol.js';
import { ROOF } from '../../shared/rooftop.js';
import { newClient } from '../office/client.js';
import type { Ctx } from '../office/context.js';
import { COLOR_RE, spotFrom, str, type Spot } from '../office/input.js';
import { lastThrow } from '../dice.js';
import { ballView } from '../ws/handlers/ball.js';
import { carsView } from '../ws/handlers/car.js';
import { jukeboxView } from '../ws/handlers/jukebox.js';
import type { VisitorClient, VisitorCtx } from './context.js';
import type { VisitorFloor } from './floor.js';
import { handlers, hooks } from './handlers.js';
import type { Lang } from './lang.js';
import { Bucket } from './limits.js';
import { machineState } from './machine.js';

/** What the page is told the server is: a change after a reconnect means a new version, and the page reloads. */
export const VERSION = 'visitor-1';

const ZERO_USAGE = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, calls: 0 };
const day = () => new Date().toISOString().slice(0, 10);

/** A demo floor's project, for the top bar. It has no folder, no branch and nothing to start. */
const projectOf = (floor: VisitorFloor): ProjectInfo => ({ name: floor.def.name, dir: '', agentCmd: '', defaultProvider: 'claude', agentProviders: ['claude'] });

/** Everything on a floor, for whoever just arrived there; the roof and the lobby have none of it. */
export function floorView(ctx: VisitorCtx, floor: VisitorFloor | undefined, lang: Lang): FloorView {
  const office = ctx as unknown as Ctx;
  const f = floor as never;
  const last = lastThrow(floor);
  const view: FloorView = {
    floor: floor?.id ?? null,
    project: floor ? projectOf(floor) : null,
    workers: ctx.director.workers(floor?.id, lang),
    issues: { items: [], fetchedAt: 0, loading: false },
    pulls: { items: [], fetchedAt: 0, loading: false },
    queue: { tasks: [], maxWorkers: 0 },
    decor: [],
    plan: floor?.plan.state() ?? EMPTY_PLAN,
    services: { items: [], port: 0 },
    dog: floor?.dog.view() ?? null,
    cat: floor?.cat.view() ?? null,
    ball: ballView(office, f),
    cars: carsView(office, f),
    jail: { prisoners: [], bones: 0 },
    jukebox: jukeboxView(office, f),
    whiteboard: { elements: [], people: [] },
    meeting: { current: null, past: [] },
    // The owl stands for one person's main conversation: the demo's main conversation sits at the lobby's table.
    owl: null,
    // The lobby's last throw of the dice, so whoever walks in finds them as they landed.
    ...(last ? { dice: last } : {}),
  };
  return ctx.extensions?.floorView?.(floor?.id, view) ?? view;
}

/** The laptops' screens on a floor, and whose tests are red there, for whoever just arrived. */
function greet(ctx: VisitorCtx, c: VisitorClient, floor: VisitorFloor | undefined) {
  for (const { workerId, frame } of ctx.director.screens(floor?.id, c.lang)) ctx.sendTo(c, { t: 'screen', workerId, ...frame });
  for (const { workerId, summary } of ctx.director.failing(floor?.id)) ctx.sendTo(c, { t: 'tests.state', workerId, state: 'failed', summary });
}

/** Taking visitors between the floors and up to the roof (the office's own is office/navigation.ts). */
export function navigation(ctx: VisitorCtx): Pick<VisitorCtx, 'goToFloor' | 'goToRoof'> {
  const office = ctx as unknown as Ctx;
  const everyone = () => [...ctx.clients.values()].map((o) => o.peer).concat(ctx.extensions?.extraPeers?.() ?? []);
  /** Off the floor `c` was on, into the next one's elevator car, or to `at`. */
  const leave = (c: VisitorClient, at?: Spot) => {
    const was = ctx.floorOf(c);
    const after = hooks.map((h) => h.leaving?.(office, c, was as never)).filter((a) => typeof a === 'function');
    const spot = at ?? { ...elevatorSpot(), y: 0, rotY: 0 };
    Object.assign(c.peer, { x: spot.x, y: spot.y, z: spot.z, rotY: spot.rotY, moving: false });
    delete c.peer.seat;
    delete c.peer.throwing;
    delete c.peer.drink;
    return after;
  };
  const arrived = (c: VisitorClient, after: ReturnType<typeof leave>) => {
    ctx.broadcast({ t: 'peer.update', peer: c.peer }, c.id);
    for (const then of after) then();
    ctx.floorsChanged();
  };
  return {
    goToFloor(c, floor, at, force = false) {
      if (c.peer.floor === floor.id && !force) return;
      const left = leave(c, at);
      c.peer.floor = floor.id;
      ctx.sendTo(c, { t: 'floor.enter', peers: everyone(), ...floorView(ctx, floor, c.lang) });
      greet(ctx, c, floor);
      arrived(c, left);
    },
    goToRoof(c) {
      if (c.peer.floor === ROOF) return;
      const left = leave(c);
      c.peer.floor = ROOF;
      ctx.sendTo(c, { t: 'floor.enter', peers: everyone(), ...floorView(ctx, undefined, c.lang), floor: ROOF });
      arrived(c, left);
    },
  };
}

/** Hands a message to the handler for its type. A type with no handler here, whatever it is, goes nowhere. */
export function dispatch(ctx: VisitorCtx, c: VisitorClient, msg: ClientMsg): void {
  if (visitorMessage(ctx, c, msg)) return;
  if (ctx.extensions?.incoming?.(ctx, c, msg)) return;
  if (typeof msg.t !== 'string' || !Object.hasOwn(handlers, msg.t)) return;
  (handlers[msg.t as keyof typeof handlers] as (ctx: VisitorCtx, c: VisitorClient, msg: ClientMsg) => void)(ctx, c, msg);
}

export function onConnection(ctx: VisitorCtx, ws: WebSocket, req: http.IncomingMessage, who: { lang: Lang; address: string }) {
  const { clients, floors } = ctx;
  const url = new URL(req.url ?? '/', 'http://x');
  const id = ctx.extensions?.clientId?.(req) ?? randomBytes(5).toString('hex');
  // Back on the floor they were on before a reload, else the lobby.
  const wanted = url.searchParams.get('floor');
  const preferred = ctx.extensions?.arrivalFloor?.();
  const selected = wanted === ROOF || (wanted && floors.has(wanted)) ? wanted : preferred;
  const onRoof = selected === ROOF;
  const floor = onRoof ? undefined : ((selected && floors.get(selected)) || floors.values().next().value);
  const back = wanted !== null && (wanted === ROOF || floor?.id === wanted);
  const spot = (back && spotFrom(url.searchParams)) || { ...elevatorSpot(), y: 0, rotY: 0 };
  const intParam = (k: string) => (url.searchParams.get(k) ? Number(url.searchParams.get(k)) : undefined);
  const colorParam = url.searchParams.get('color') ?? '';
  const client: VisitorClient = Object.assign(
    newClient(id, ws, { accountId: undefined, admin: false }, {
      id,
      name: str(url.searchParams.get('name'), 24).trim() || `Guest ${id.slice(0, 3)}`,
      color: COLOR_RE.test(colorParam) ? colorParam : '#4f86f7',
      look: sanitizeLook({ skin: intParam('skin'), hair: intParam('hair'), style: intParam('style'), suit: url.searchParams.get('suit'), wear: wearFromParam(url.searchParams.get('wear')) }, lookFromSeed(id)),
      x: spot.x,
      y: spot.y,
      z: spot.z,
      rotY: spot.rotY,
      moving: false,
      voice: false,
      muted: true,
      sharing: false,
      floor: onRoof ? ROOF : floor!.id,
    }),
    { lang: who.lang, address: who.address, bucket: new Bucket() },
  );
  client.visitorMode = true;
  client.peer.visitor = { terminals: false };
  client.visitorToken = visitorToken(req);
  ctx.extensions?.connected?.(ctx, client, req);
  safeArrival(client);
  clients.set(id, client);
  ws.on('pong', () => (client.isAlive = true));

  const welcome: ServerMsg = {
    t: 'welcome',
    you: id,
    peers: [...clients.values()].map((c) => c.peer).concat(ctx.extensions?.extraPeers?.() ?? []),
    floors: ctx.floorInfos(client.lang),
    projectsDir: { dir: '', custom: false },
    ice: ctx.ice.servers(id),
    chat: ctx.chat.recent(50),
    invites: false,
    version: VERSION,
    upgrade: { available: false, phase: 'idle' },
    usage: { total: ZERO_USAGE, today: ZERO_USAGE, day: day(), pauseHiring: false },
    limits: { windows: [], at: 0 },
    me: { admin: false, visitor: true, canGrantTerminals: false },
    notify: {},
    machine: machineState(Date.now()),
    sky: { lat: 37.8, lon: -122.4, utcOffset: 0, weather: 'clear', intensity: 0 },
    theme: { pick: 'off', active: null },
    map: { pick: OFFICE_MAP, custom: [] },
    prompts: { custom: {} },
    leaveOnMerge: { on: false },
    ...floorView(ctx, floor, client.lang),
    ...(onRoof ? { floor: ROOF } : {}),
  };
  ctx.sendTo(client, welcome);
  // The dispatcher machine has its record to read: the demo's (demo/director.ts sends each dispatch, handoff and merge).
  ctx.sendTo(client, { t: 'dispatcher.state', connected: true });
  greet(ctx, client, floor);
  ctx.broadcast({ t: 'peer.join', peer: client.peer }, id);
  ctx.floorsChanged();

  ws.on('message', (raw) => {
    if (!client.bucket.take()) {
      if (client.bucket.flooding) ws.close(1008, 'Too many messages');
      return;
    }
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    try {
      dispatch(ctx, client, msg);
    } catch (err) {
      // One bad message must not take the office down for everyone else.
      console.error('agent-office visitor: a message could not be handled', (err as Error).message);
    }
  });
  ws.on('close', () => {
    cancelEscort(client);
    if (clients.get(id) !== client) return;
    clients.delete(id);
    const office = ctx as unknown as Ctx;
    for (const h of hooks) h.closed?.(office, client);
    for (const f of floors.values()) for (const h of hooks) h.closedOn?.(office, client, f as never);
    ctx.broadcast({ t: 'peer.leave', id });
    ctx.floorsChanged();
  });
  ws.on('error', () => ws.terminate());
}
