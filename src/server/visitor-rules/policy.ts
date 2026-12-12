import { VISITOR_ALLOWED } from '../../shared/visitor.js';
import { lanOutput } from '../lan-visitor/output.js';
import type { Client } from '../office/client.js';
import type { ClientMsg, ServerMsg, WorkerInfo } from '../../shared/protocol.js';
import { LOFT, STAIRS } from '../../shared/boss-loft.js';
import { ELEVATOR, ELEVATOR_FRONT } from '../../shared/layout.js';
import { ESCORT_MS, ESCORT_COOLDOWN_MS, SECURITY_NOTICE, isVisitor } from '../../shared/visitor-rules.js';

declare module '../office/client.js' {
  interface Client { visitorMode?: boolean; signedIn?: boolean; localObserver?: boolean; role?: string; visitorToken?: string; terminalsGranted?: boolean }
}
export interface RulesCtx {
  clients: ReadonlyMap<string, Client>;
  floors: ReadonlyMap<string, { id: string }>;
  sendTo(c: Client, msg: ServerMsg): void;
  broadcast(msg: ServerMsg, except?: string): void;
  goToFloor(c: Client, f: { id: string }, at?: { x: number; y: number; z: number; rotY: number }, force?: boolean): void;
  toLobby?(c: Client): void;
}
const active = new WeakMap<Client, ReturnType<typeof setTimeout>>();
export const visitorOf = (c: Client) => isVisitor({ visitorMode: c.visitorMode, role: c.role, localObserver: c.localObserver, signedIn: c.authenticated ? c.authenticated() : c.signedIn ?? (!!c.accountId || c.admin) });
export const canReadTerminals = (c: Client) => !visitorOf(c) || c.terminalsGranted === true;
const READS = new Set(['worker.attach', 'desk.card', 'live.open', 'live.watch', 'live.scroll', 'changes.watch', 'changes.diff']);
const WRITES = new Set(['term.input', 'term.typing', 'term.resize', 'live.input', 'live.image', 'desk.reply', 'desk.jump', 'worker.prompt', 'station.prompt', 'worker.spawn', 'worker.resume', 'worker.rebuild', 'worker.kill', 'worker.pr']);
// The lobby's bell and guestbook are the real office's own (the demo office has no reception desk): its handler
// cleans and checks every note and only takes them in the lobby (ws/handlers/reception.ts). So is the photo booth's
// E, which counts down for a visitor and never keeps a picture (ws/handlers/photo-booth.ts).
const PLAY = new Set<string>([...VISITOR_ALLOWED, 'worker.detach', 'live.close', 'changes.unwatch', 'reception.ring', 'reception.sign', 'photo.shoot']);
const POSITION = new Set(['move', 'floor.go', 'sit', 'car.drive', 'car.enter', 'ball.throw']);
export const LOFT_SAFE: [number, number, number] = [STAIRS.fromX - 0.6, 0, (STAIRS.minZ + STAIRS.maxZ) / 2];

export function inLoft(x: unknown, y: unknown, z: unknown): boolean {
  if (![x, y, z].every(v => typeof v === 'number' && Number.isFinite(v))) return false;
  const [px, py, pz] = [x, y, z] as number[];
  return (px >= LOFT.minX && px <= LOFT.maxX && pz >= LOFT.minZ && pz <= LOFT.maxZ && py >= LOFT.y - 0.3)
    || (px >= (STAIRS.fromX + STAIRS.toX) / 2 && px <= STAIRS.toX && pz >= STAIRS.minZ && pz <= STAIRS.maxZ && py >= LOFT.y / 2 - 0.3);
}
export function safeArrival(c: Client) {
  if (visitorOf(c) && inLoft(c.peer.x, c.peer.y, c.peer.z)) {
    [c.peer.x, c.peer.y, c.peer.z] = LOFT_SAFE;
    c.peer.moving = false;
  }
}
export function cancelEscort(c: Client) { clearTimeout(active.get(c)); active.delete(c); }
export function escort(ctx: RulesCtx, c: Client) {
  const now = Date.now(), last = c.throttles.get('visitor.escort');
  if (active.has(c) || (last !== undefined && now - last < ESCORT_COOLDOWN_MS)) return;
  c.throttles.set('visitor.escort', now);
  c.peer.moving = false;
  const was = c.peer.floor;
  const tell = (floor: string | undefined, phase: 'start' | 'done') => {
    for (const o of ctx.clients.values()) if (o.peer.floor === floor) ctx.sendTo(o, { t: 'guard.escort', visitor: c.id, phase });
  };
  tell(was, 'start');
  const timer = setTimeout(() => {
    active.delete(c);
    if (ctx.clients.get(c.id) !== c || c.out) return;
    const lobby = ctx.floors.get('herdr-all') ?? ctx.floors.values().next().value;
    const spot = { x: ELEVATOR.x, z: ELEVATOR_FRONT + 0.6, y: 0, rotY: 0 };
    if (lobby) ctx.goToFloor(c, lobby, spot, true);
    else ctx.toLobby?.(c);
    tell(was, 'done');
    if (c.peer.floor !== was) tell(c.peer.floor, 'done');
    ctx.sendTo(c, { t: 'toast', key: SECURITY_NOTICE, text: SECURITY_NOTICE, level: 'warn' });
  }, ESCORT_MS);
  timer.unref?.(); active.set(c, timer);
}
/** Runs before all domain handlers, including observer handlers. */
export function visitorMessage(ctx: RulesCtx, c: Client, msg: ClientMsg): boolean {
  if (!visitorOf(c)) return false;
  if (active.has(c) && POSITION.has(msg.t)) return true;
  if (WRITES.has(msg.t)) return true;
  if (msg.t === 'live.watch' && Array.isArray(msg.workerIds) && !msg.workerIds.length && !canReadTerminals(c)) return true;
  if (READS.has(msg.t) && !canReadTerminals(c)) { escort(ctx, c); return true; }
  if (!READS.has(msg.t) && !PLAY.has(msg.t)) return true;
  const position = msg.t === 'move' ? msg : msg.t === 'floor.go' ? msg.at : undefined;
  if (position && inLoft(position.x, position.y, position.z)) {
    [c.peer.x, c.peer.y, c.peer.z] = LOFT_SAFE;
    c.peer.moving = false;
    ctx.sendTo(c, { t: 'visitor.blocked', where: 'loft', at: [...LOFT_SAFE] });
    ctx.broadcast({ t: 'peer.update', peer: c.peer }, c.id);
    return true;
  }
  // The boss chair can teleport a browser independently of move messages.
  if (msg.t === 'sit' && typeof msg.seat === 'string' && (msg.seat.startsWith('boss') || msg.seat.startsWith('loft'))) return true;
  return false;
}
function publicWorker(w: WorkerInfo): WorkerInfo {
  const { activity, prompt, task, title, asking, ...publicInfo } = w;
  return publicInfo;
}
/** Also protects asynchronous replies and automatic screen/employee broadcasts. */
export function visitorOutput(c: Client, msg: ServerMsg): ServerMsg | undefined {
  const publicMsg = lanOutput(c, msg);
  if (!publicMsg) return;
  msg = publicMsg;
  // The castle and the boss's own list for today are his alone, terminals granted or not (server/herdr/castle.ts).
  if (visitorOf(c)) {
    if (msg.t === 'castle.today' || msg.t === 'castle.state' || msg.t === 'castle.decision.doc' || msg.t === 'castle.decision.saved') return;
    if (msg.t === 'welcome' || msg.t === 'floor.enter') msg = { ...msg, today: null, castle: undefined };
  }
  if (canReadTerminals(c)) return msg;
  if (['screen', 'term.snapshot', 'term.data', 'live.frame', 'desk.card', 'desk.said', 'changes.diff'].includes(msg.t)) return;
  if (msg.t === 'tests.state') return { ...msg, summary: '' };
  if (msg.t === 'worker.update') return { ...msg, worker: publicWorker(msg.worker) };
  if (msg.t === 'welcome' || msg.t === 'floor.enter') return { ...msg, workers: msg.workers.map(publicWorker), owl: msg.owl ? { ...msg.owl, worker: publicWorker(msg.owl.worker) } : null };
  if (msg.t === 'owl' && msg.owl) return { ...msg, owl: { ...msg.owl, worker: publicWorker(msg.owl.worker) } };
  return msg;
}
