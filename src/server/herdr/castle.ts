// The castle under the building (shared/castle.ts), on the herdr office: a floor of its own, built on the
// castle's map whatever the building is on, and kept off the building's floor list. The herdr source puts the
// engineering managers round its small council's table as well as at the head of their own tables; this adds
// the other machines' employees at the long tables (castle-machines.ts), what waits on the boss in line before
// the throne (castle-asks.ts), today's three things on the board (castle-today.ts), and every pane that closes
// to the dungeon, which shows today's. It types into no pane and closes none.

import { CASTLE_FLOOR, CASTLE_NAME, castlePlan, DECISION_PREFIX, type CastleView, type TodayList } from '../../shared/castle.js';
import { DESK_BY_ID, deskBuilt } from '../../shared/layout.js';
import type { JailState, ServerMsg, WorkerInfo } from '../../shared/protocol.js';
import type { Client } from '../office/client.js';
import type { Ctx } from '../office/context.js';
import type { Floor } from '../floor.js';
import { visitorOf } from '../visitor-rules/policy.js';
import { workedMs } from '../workers/clock.js';
import { CastleAsks } from './castle-asks.js';
import { CastleMachines } from './castle-machines.js';
import { CastleToday } from './castle-today.js';

const ASK_MS = 5000;

/** The castle's dungeon holds only the panes closed today. */
export function todaysJail(s: JailState, now = new Date()): JailState {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return { prisoners: s.prisoners.filter((p) => p.at >= start.getTime()), bones: 0 };
}

/** Someone who may be in the castle: not a visitor, of any kind. */
export const mayEnterCastle = (c: Client) => !visitorOf(c);

/** One of the herdr source's own panes, as far as the castle cares. */
export interface CastlePane {
  info: WorkerInfo;
  manager: boolean;
  owl?: boolean;
  project: string;
  desks: Map<string, string>;
}

export class CastleRoom {
  private machines: CastleMachines;
  private asks = new CastleAsks();
  private today = new CastleToday();
  private view: CastleView = { machines: [], decisions: [] };
  private todayList: TodayList | null = null;
  /** Who else is on the castle (the other machines' employees and the decisions in line), as last sent. */
  private extras = new Map<string, WorkerInfo>();
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private scans: Promise<void> = Promise.resolve();

  constructor(
    private ctx: Ctx,
    read: (args: string[]) => Promise<string>,
    options: { machinesPollMs?: number; projectsFile?: string } = {},
  ) {
    this.machines = new CastleMachines(read, () => this.refresh(), options.projectsFile, options.machinesPollMs);
  }

  floor(): Floor | undefined {
    return this.ctx.floors.get(CASTLE_FLOOR);
  }

  /** Opens the floor (with the herdr source's own way of opening one) and starts reading. */
  start(ensure: (id: string, name: string) => Floor | undefined) {
    ensure(CASTLE_FLOOR, CASTLE_NAME);
    void this.machines.start();
    const tick = () => void this.scan();
    tick();
    this.timer = setInterval(tick, ASK_MS);
    this.timer.unref?.();
  }

  stop() {
    this.stopped = true;
    this.machines.stop();
    clearInterval(this.timer);
  }

  /** The floors a pane of the herdr source's is on: an engineering manager is at the council too. */
  floorsOf(p: Pick<CastlePane, 'manager' | 'project'>): string[] {
    return p.manager && p.project !== CASTLE_FLOOR ? [p.project, CASTLE_FLOOR] : [p.project];
  }

  /** How a pane looks on `floorId`: at the council, a manager goes by its project's name. */
  dress(floorId: string, info: WorkerInfo, project: string): WorkerInfo {
    if (floorId !== CASTLE_FLOOR) return info;
    const name = this.ctx.floors.get(project)?.def.name ?? '';
    return { ...info, headLabel: { name, task: info.headLabel?.task ?? '', fixed: true } };
  }

  /** The managers' chairs round the council's table, by their projects' names; past its five, the ones left stand at their own tables only. */
  seat(panes: Iterable<CastlePane>, pending: Set<CastlePane>) {
    const chairs = castlePlan().meeting.map((d) => d.id);
    const managers = [...panes].filter((p) => p.manager && !p.owl).sort((a, b) => (this.ctx.floors.get(a.project)?.def.name ?? '').localeCompare(this.ctx.floors.get(b.project)?.def.name ?? '') || a.info.id.localeCompare(b.info.id));
    managers.forEach((p, i) => {
      const chair = chairs[i] ?? '';
      if (p.desks.get(CASTLE_FLOOR) === chair) return;
      p.desks.set(CASTLE_FLOOR, chair);
      pending.add(p);
    });
  }

  /** A pane closed: it's locked up in the castle's dungeon, and whoever's down there sees it (marched off, if it was there). */
  closed(info: WorkerInfo) {
    const floor = this.floor();
    if (!floor || info.meeting) return;
    const jail = floor.jail.add({ ...info, workedMs: workedMs(info) });
    this.ctx.toFloor(floor, { t: 'worker.remove', workerId: info.id, jail: todaysJail(jail) });
  }

  /** The castle's own people: the other machines' employees, each at a seat on its side, and the decisions in line. */
  workers(): WorkerInfo[] {
    return [...this.extras.values()];
  }

  state(): CastleView {
    return this.view;
  }

  async decision(c: Client, id: unknown): Promise<void> {
    if (typeof id !== 'string' || !id.startsWith(DECISION_PREFIX) || !this.here(c)) return;
    const doc = await this.asks.document(id.slice(DECISION_PREFIX.length));
    if (!this.here(c)) return;
    if (doc) {
      const { source: _source, ...card } = doc;
      this.ctx.sendTo(c, { t: 'castle.decision.doc', id, ...card, canDecide: this.asks.log.on && this.boss(c) });
    }
    else this.ctx.sendTo(c, { t: 'toast', text: '这件事已经不在了。', level: 'warn' });
  }

  /** Identity comes from the signed server session, never the browser's name or flags. */
  private boss(c: Client): boolean {
    if (!this.here(c) || c.authenticated?.() !== true) return false;
    const account = this.ctx.accounts.get(c.accountId);
    return !c.accountId || account?.role === 'admin' || (!!this.ctx.features.king && account?.name === this.ctx.features.king);
  }

  async resolveDecision(c: Client, id: unknown, text: unknown, choice: unknown): Promise<void> {
    if (typeof id !== 'string' || !id.startsWith(DECISION_PREFIX) || !this.boss(c)) return;
    let ok = false;
    try {
      ok = await this.asks.resolve(id.slice(DECISION_PREFIX.length), text, choice, () => this.boss(c));
      if (ok) await this.scan();
    } catch {
      // Decision text, titles and paths must never enter the server log.
      this.ctx.sendTo(c, { t: 'toast', text: '决定保存失败', level: 'error' });
    }
    if (this.here(c)) this.ctx.sendTo(c, { t: 'castle.decision.saved', id, ok });
  }

  /** Today's three things, for every castle's board of the day (visitor-rules/policy.ts keeps them from visitors). */
  todayView(): TodayList | null {
    return this.todayList;
  }

  /** Ticks one of today's three things off, or back on: from the boss, at any castle's board. */
  async toggleToday(c: Client, index: unknown): Promise<void> {
    if (this.stopped || c.out || !mayEnterCastle(c) || typeof index !== 'number') return;
    let list: TodayList | undefined;
    try {
      list = await this.today.toggle(index);
    } catch {
      console.warn('agent-office: today list save failed');
      this.ctx.sendTo(c, { t: 'toast', text: '今日清单保存失败，请稍后重试。', level: 'error' });
      return;
    }
    if (!list) return;
    this.setToday(list);
  }

  private setToday(list: TodayList | null) {
    if (JSON.stringify(list) === JSON.stringify(this.todayList)) return;
    this.todayList = list;
    this.ctx.broadcast({ t: 'castle.today', today: list });
  }

  /** In the castle, and someone who may be: the boss. */
  private here(c: Client): boolean {
    return !this.stopped && !c.out && c.peer.floor === CASTLE_FLOOR && mayEnterCastle(c);
  }

  private send(msg: ServerMsg) {
    const floor = this.floor();
    if (floor) this.ctx.toFloor(floor, msg);
  }

  private scan(): Promise<void> {
    const run = this.scans.then(() => this.scanNow());
    this.scans = run.catch(() => {});
    return run;
  }

  private async scanNow() {
    let decisions;
    let today;
    try { [decisions, today] = await Promise.all([this.asks.scan(), this.today.read()]); }
    catch { return; }
    if (this.stopped) return;
    const changed = JSON.stringify(decisions) !== JSON.stringify(this.view.decisions);
    this.view = { ...this.view, decisions };
    this.setToday(today);
    this.refresh();
    if (changed) this.send({ t: 'castle.state', state: this.view });
  }

  /** Seats the castle's own people and tells the castle what changed. */
  private refresh() {
    if (this.stopped) return;
    const plan = castlePlan();
    // Not the back office's desks: the castle has none built.
    const seats = [...plan.desks, ...plan.overflow].filter((d) => { const o = DESK_BY_ID.get(d.id); return !o || deskBuilt(o, 0); });
    const sideOf = (x: number) => (x < 0 ? 'west' : 'east');
    const free = { east: seats.filter((d) => sideOf(d.x) === 'east').map((d) => d.id), west: seats.filter((d) => sideOf(d.x) === 'west').map((d) => d.id) };
    const next = new Map<string, WorkerInfo>();
    for (const { side, info } of this.machines.workers()) {
      const desk = free[side].shift();
      if (desk) next.set(info.id, { ...info, deskId: desk });
    }
    // The decisions take the seats left nearest the throne, and get up from there to stand in line.
    const z = new Map(seats.map((d) => [d.id, d.z]));
    const left = [...free.east, ...free.west].sort((a, b) => z.get(a)! - z.get(b)!);
    const shown = this.view.decisions.slice(0, plan.lineup.length);
    // Keep surviving figures' seats: Court owns their movement and interaction while they stand in line.
    // Renumbering seats here would make the next figure's E point at somebody else's desk.
    const held = new Map<string, string>();
    for (const d of shown) {
      const id = DECISION_PREFIX + d.id;
      const seat = this.extras.get(id)?.deskId;
      const index = seat ? left.indexOf(seat) : -1;
      if (index >= 0) held.set(id, left.splice(index, 1)[0]);
    }
    for (const d of shown) {
      const id = DECISION_PREFIX + d.id;
      const desk = held.get(id) ?? left.shift();
      if (!desk) break;
      next.set(id, decisionWorker(id, d.title, d.from, d.since, desk));
    }
    const machines = this.machines.machines();
    const view = { ...this.view, machines };
    const changed = JSON.stringify(view) !== JSON.stringify(this.view);
    this.view = view;
    for (const [id, w] of next) if (JSON.stringify(this.extras.get(id)) !== JSON.stringify(w)) this.send({ t: 'worker.update', worker: w });
    for (const id of this.extras.keys()) if (!next.has(id)) this.send({ t: 'worker.remove', workerId: id });
    this.extras = next;
    if (changed) this.send({ t: 'castle.state', state: this.view });
  }
}

/** A decision as a figure in line: waiting on the boss since it came up. */
function decisionWorker(id: string, title: string, from: 'handback' | 'ask', since: number, deskId: string): WorkerInfo {
  return {
    id,
    kind: 'agent',
    provider: 'custom',
    deskId,
    name: title,
    color: from === 'ask' ? '#c9a227' : '#b5651d',
    status: 'needs_input',
    acked: false,
    createdBy: 'herdr',
    createdAt: since,
    waitingSince: since,
    cols: 0,
    rows: 0,
    viewers: [],
    viewerIds: [],
    headLabel: { name: '待决策', task: title },
  };
}
