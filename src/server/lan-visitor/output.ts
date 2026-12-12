// A LAN visitor gets an explicit public view, even after the boss permits terminal reading.
// Unknown messages are closed; private fields are never copied by spreading an office view.
import type { Client } from '../office/client.js';
import type { FloorInfo, FloorView, GuestNote, PeerInfo, ServerMsg, WorkerInfo } from '../../shared/protocol.js';
import type { AwayView } from '../../shared/protocol/away.js';
import type { DiceThrow } from '../../shared/dice.js';
import type { HonorWall } from '../../shared/honor-wall.js';
import type { GachaView } from '../../shared/gacha.js';
import type { PhotoInfo } from '../../shared/photo-booth.js';

declare module '../office/client.js' {
  interface Client { lanVisitor?: boolean; lanWorkers?: Set<string> }
}

const peer = (p: PeerInfo): PeerInfo => ({
  id: p.id, name: p.name, color: p.color, look: p.look,
  x: p.x, y: p.y, z: p.z, rotY: p.rotY, moving: p.moving,
  voice: false, muted: true, sharing: false, floor: p.floor,
  seat: p.seat, smoking: p.smoking, throwing: p.throwing, drink: p.drink,
  visitor: p.visitor ? { terminals: p.visitor.terminals } : undefined,
});
const floor = (f: FloorInfo): FloorInfo => ({
  id: f.id, name: f.name, dir: '', palette: f.palette, addedBy: '', addedAt: 0,
  workers: f.workers, busy: f.busy, waiting: 0, people: f.people, wing: f.wing,
});
const note = (n: GuestNote): GuestNote => ({ id: n.id, name: n.name, text: n.text, at: n.at, ...(n.visitor ? { visitor: true as const } : {}) });
const worker = (w: WorkerInfo): WorkerInfo => ({
  id: w.id, kind: w.kind, deskId: w.deskId, name: w.name, color: w.color,
  status: w.status, acked: true, createdBy: '', createdAt: 0,
  cols: 0, rows: 0, viewers: [], viewerIds: [],
});
/** Only the name used to find the figure, its action and animation start time are public. */
function publicAway(a: AwayView | null | undefined): AwayView | undefined {
  return a ? { name: a.name, status: { state: a.status.state, since: a.status.since } } : undefined;
}
/** A throw at the lobby's dice table: the faces, how they tumble, from which side, who threw them (whose name the guest sees on them anyway) and when. */
const diceThrow = (d: DiceThrow): DiceThrow => ({ faces: [d.faces[0], d.faces[1]], seed: d.seed, from: d.from, by: d.by, at: d.at });
/** The lobby's honor wall: task names, how many each merged, the weeks and the milestones' days; never a repository, link or branch. */
const honorWall = (w: HonorWall): HonorWall => ({
  total: w.total,
  weeks: w.weeks.map((x) => ({ week: x.week, merged: x.merged, ...(x.top ? { top: { name: x.top.name, count: x.top.count } } : {}) })),
  ranking: w.ranking.map((r) => ({ name: r.name, count: r.count })),
  milestones: w.milestones.map((m) => ({ goal: m.goal, ...(m.reached ? { reached: m.reached } : {}) })),
});
/** The lobby's coin jar and the prizes won: the two numbers the jar shows, and what the dressing room lets a visitor put on. */
const gacha = (g: GachaView): GachaView => ({ coins: g.coins, earned: g.earned, won: [...g.won] });
/** A photo on the booth's wall: its id (the address of its picture, which shows only the game's people) and when it was taken. */
const photo = (p: PhotoInfo): PhotoInfo => ({ id: p.id, at: p.at });
function publicFloor(c: Client, v: FloorView): FloorView {
  const workers = v.workers.filter(w => !w.mainPane);
  c.lanWorkers = new Set(workers.map(w => w.id));
  return {
    floor: v.floor, guardGreeting: v.guardGreeting, away: publicAway(v.away), project: null, workers: workers.map(worker),
    issues: { items: [], fetchedAt: 0, loading: false }, pulls: { items: [], fetchedAt: 0, loading: false },
    queue: { tasks: [], maxWorkers: 0 }, decor: [],
    plan: { wing: v.plan.wing, labels: {}, table: v.plan.table }, services: { items: [], port: 0 },
    dog: null, cat: null, ball: v.ball, cars: v.cars,
    jail: { prisoners: [], bones: 0 }, owl: null,
    jukebox: { on: false, track: 'rainy-window', startedAt: 0, elapsed: 0 },
    whiteboard: { elements: [], people: [] }, meeting: { current: null, past: [] },
    // The guestbook's notes are public: they are what visitors and the boss wrote for the board.
    ...(v.reception ? { reception: { notes: v.reception.notes.map(note) } } : {}),
    // The lobby's last throw of the dice, with the same fields as the throw itself.
    ...(v.dice ? { dice: diceThrow(v.dice) } : {}),
    // The honor wall, as anyone in the lobby reads it: task names, counts and days, no repository, link or branch.
    ...(v.honor ? { honor: honorWall(v.honor) } : {}),
    ...(v.gacha ? { gacha: gacha(v.gacha) } : {}),
    // The photo booth's wall: which photos hang there.
    ...(v.photos ? { photos: v.photos.map(photo) } : {}),
  };
}
const ZERO_USAGE = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, calls: 0 };
/** Runs on every send, including asynchronous broadcasts, before the first-part terminal policy. */
export function lanOutput(c: Client, m: ServerMsg): ServerMsg | undefined {
  if (!c.lanVisitor) return m;
  switch (m.t) {
    case 'welcome': return {
      t: m.t, you: m.you, peers: m.peers.map(peer), floors: m.floors.map(floor),
      projectsDir: { dir: '', custom: false }, ice: [], chat: [], invites: false, version: m.version,
      upgrade: { available: false, phase: 'idle' },
      usage: { total: ZERO_USAGE, today: ZERO_USAGE, day: '', pauseHiring: false },
      limits: { windows: [], at: 0 }, me: { admin: false, visitor: true, canGrantTerminals: false },
      notify: {}, machine: { cpu: 0, cores: 0, memUsed: 0, memTotal: 0, history: [], workers: 0 },
      sky: m.sky, theme: { pick: m.theme.pick, active: m.theme.active },
      map: { pick: m.map.pick, custom: [] }, prompts: { custom: {} }, leaveOnMerge: { on: false },
      ...publicFloor(c, m),
    };
    case 'floor.enter': return { t: m.t, peers: m.peers.map(peer), ...publicFloor(c, m) };
    case 'away': return { t: m.t, ...publicAway(m)! };
    case 'floors': return { t: m.t, floors: m.floors.map(floor) };
    case 'peer.join': case 'peer.update': return { t: m.t, peer: peer(m.peer) };
    case 'worker.update':
      if (m.worker.mainPane) { c.lanWorkers?.delete(m.worker.id); return; }
      c.lanWorkers?.add(m.worker.id);
      return { t: m.t, worker: worker(m.worker) };
    case 'worker.remove': c.lanWorkers?.delete(m.workerId); return { t: m.t, workerId: m.workerId };
    case 'me': return { t: m.t, me: { admin: false, visitor: true, canGrantTerminals: false } };
    case 'plan': return { t: m.t, plan: { wing: m.plan.wing, labels: {}, table: m.plan.table } };
    case 'map': return { t: m.t, state: { pick: m.state.pick, custom: [] } };
    case 'theme': return { t: m.t, state: { pick: m.state.pick, active: m.state.active } };
    case 'toast': return m.key === 'Security asked you to go to the lobby' ? m : undefined;
    case 'screen': case 'term.snapshot': case 'term.data': case 'live.frame': case 'live.scrolled':
      return c.terminalsGranted === true && c.lanWorkers?.has(m.workerId) ? m : undefined;
    case 'dice.rolled': return { t: m.t, ...diceThrow(m) };
    case 'honor.wall': return { t: m.t, wall: honorWall(m.wall) };
    // The jar filling and the capsule machine turning, as the lobby sees them; whether this page may draw stays the office's.
    case 'gacha.coins': return { t: m.t, ...gacha(m), ...(m.dropped ? { dropped: true as const } : {}) };
    case 'gacha.drawn': return { t: m.t, by: m.by, prize: m.prize, rarity: m.rarity };
    case 'peer.move': case 'peer.leave': case 'peer.act': case 'peer.emote':
    case 'chat': case 'pong': case 'sit.refused': case 'guard.greeting': case 'guard.escort': case 'visitor.blocked':
    case 'ball': case 'cars': case 'car.move': case 'car.honk': case 'sky':
      return m;
    case 'reception.rang': return { t: m.t, by: m.by };
    case 'reception.notes': return { t: m.t, notes: m.notes.map(note) };
    // The booth's countdown and its wall; never the pass that keeps a picture (photo.take), which is the boss's alone.
    case 'photo.countdown': return { t: m.t, by: m.by, ms: m.ms };
    case 'photo.wall': return { t: m.t, photos: m.photos.map(photo) };
    default: return;
  }
}
