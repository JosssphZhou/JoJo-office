import type { BossQueue, BossQueueServerMsg } from '../../shared/boss-queue.js';
import type { WorkerInfo } from '../../shared/protocol.js';
import type { OwlView } from '../../shared/protocol/owl.js';
import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import type { HerdrAgent } from '../herdr/mapping.js';
import { PaneLinks } from '../herdr/meeting-links.js';
import { Decisions } from './decisions.js';
import { visitorOf } from '../visitor-rules/policy.js';

export interface BossQueueOptions {
  env?: NodeJS.ProcessEnv;
  /** An isolated test may advance the production polling callback itself. */
  every?: (tick: () => Promise<void>, ms: number) => () => void;
}
interface Staff { paneId: string; project: string; manager: boolean; owl?: boolean; info: WorkerInfo }
const active = new WeakMap<Ctx, BossReports>();
export const bossReports = (ctx: Ctx) => active.get(ctx);

export class BossReports {
  private decisions: Decisions;
  private links: PaneLinks;
  private queue: BossQueue = { items: [] };
  private stopped = false;
  private reading = false;
  private owl: OwlView | null = null;
  private staff: Staff[] = [];
  private activity = new Map<string, { signature: string; at: number }>();
  private recent = new Map<string, number>();
  private attending = new Map<string, Extract<BossQueueServerMsg, { t: 'manager.attend' }>>();
  private stopTimer: () => void = () => {};
  constructor(private ctx: Ctx, private env: NodeJS.ProcessEnv) {
    this.decisions = new Decisions((env.AGENT_OFFICE_TASK_ROOTS ?? '').split(':'));
    this.links = new PaneLinks(env.AGENT_OFFICE_DISPATCH_BOOK ?? '', '');
  }

  boss(c: Client): boolean {
    if (this.stopped || c.out || !this.ctx.stillIn(c)) return false;
    // A visitor (docs/访客模式.md) is never the boss, whatever name it gives.
    if (visitorOf(c)) return false;
    if (c.localObserver) return true;
    const name = c.accountId ? this.ctx.accounts.get(c.accountId)?.name : c.peer.name;
    return !!this.env.AGENT_OFFICE_KING && name === this.env.AGENT_OFFICE_KING && !!c.authenticated?.();
  }
  private send(msg: BossQueueServerMsg) {
    for (const c of this.ctx.clients.values()) if (this.boss(c)) this.ctx.sendTo(c, msg);
  }
  private publish() {
    const items: BossQueue['items'] = [...this.queue.items.filter(i => i.kind === 'decision')];
    if (this.owl?.waiting) items.unshift({ kind: 'owl', since: this.owl.worker.waitingSince ?? this.owl.worker.createdAt });
    if (JSON.stringify(items) !== JSON.stringify(this.queue.items)) {
      this.queue = { items }; this.send({ t: 'boss.queue', queue: this.queue });
    }
  }
  async poll() {
    if (this.stopped || this.reading) return;
    this.reading = true;
    try {
      const items = await this.decisions.scan();
      if (this.stopped) return;
      const before = JSON.stringify(this.queue);
      this.queue = { items: this.owl?.waiting ? [{ kind: 'owl', since: this.owl.worker.waitingSince ?? this.owl.worker.createdAt }, ...items] : items };
      if (JSON.stringify(this.queue) !== before) this.send({ t: 'boss.queue', queue: this.queue });
    } finally { this.reading = false; }
  }
  update(agents: readonly HerdrAgent[], staff: Iterable<Staff>, owl: OwlView | null) {
    if (this.stopped) return;
    this.owl = owl; this.staff = [...staff]; this.publish();
    const seen = new Set<string>();
    for (const s of this.staff) {
      if (s.owl) continue;
      seen.add(s.info.id);
      const signature = JSON.stringify([s.project, s.info.status]);
      const old = this.activity.get(s.info.id);
      if (old?.signature !== signature) {
        const at = Date.now();
        this.activity.set(s.info.id, { signature, at }); this.recent.set(s.project, at);
      }
    }
    for (const id of this.activity.keys()) if (!seen.has(id)) this.activity.delete(id);
    const links = this.links.of(agents);
    const next = new Map<string, Extract<BossQueueServerMsg, { t: 'manager.attend' }>>();
    for (const s of this.staff) {
      if (s.owl || s.manager || s.info.status !== 'needs_input') continue;
      const dispatcher = links.get(s.paneId)?.dispatcher;
      const manager = dispatcher && this.staff.find(m => m.paneId === dispatcher && m.manager && !m.owl);
      if (!manager) continue;
      const msg = { t: 'manager.attend' as const, manager: manager.info.id, worker: s.info.id, active: manager.info.status === 'working' };
      next.set(s.info.id, msg);
      if (JSON.stringify(this.attending.get(s.info.id)) !== JSON.stringify(msg)) this.send(msg);
    }
    for (const [id, msg] of this.attending) if (!next.has(id) && msg.active) this.send({ ...msg, active: false });
    this.attending = next;
  }
  welcome(c: Client): { bossQueue?: BossQueue; landing?: string } {
    if (!this.boss(c)) return {};
    const floors = [...this.ctx.floors.values()];
    const projectFloor = (name: string) => floors.find(f => f.def.name.normalize('NFC') === name);
    const decision = this.queue.items.find(i => i.kind === 'decision' && projectFloor(i.project));
    const latest = [...this.recent].filter(([id]) => this.ctx.floors.has(id) && id !== 'herdr-all' && id !== 'herdr-other').sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
    return { bossQueue: this.queue, landing: decision?.kind === 'decision' ? projectFloor(decision.project)!.id : latest ?? 'herdr-all' };
  }
  arrived(c: Client) {
    if (!this.boss(c)) return;
    this.ctx.sendTo(c, { t: 'boss.queue', queue: this.queue });
    for (const msg of this.attending.values()) this.ctx.sendTo(c, msg);
  }
  async open(c: Client, id: unknown) {
    if (!this.boss(c)) return;
    const doc = await this.decisions.document(id);
    if (!this.boss(c)) return;
    if (doc) this.ctx.sendTo(c, { t: 'boss.decision.doc', ...doc });
    else this.ctx.sendTo(c, { t: 'toast', text: '这份待决策交回已不可用。', level: 'warn' });
  }
  schedule(options: BossQueueOptions) {
    const tick = () => this.poll().catch(() => {});
    this.stopTimer = options.every ? options.every(tick, 2000) : (() => {
      const timer = setInterval(() => void tick(), 2000); timer.unref();
      return () => clearInterval(timer);
    })();
  }
  stop() { this.stopped = true; this.stopTimer(); }
}

export async function startBossQueue(ctx: Ctx, options: BossQueueOptions = {}): Promise<() => void> {
  const env = options.env ?? process.env;
  if (env.AGENT_OFFICE_BOSS_MODE !== '1') return () => {};
  const reports = new BossReports(ctx, env);
  active.set(ctx, reports);
  await reports.poll(); reports.schedule(options);
  return () => { reports.stop(); active.delete(ctx); };
}

/** The herdr poll hands the module its existing recognition; no extra pane reads or writes. */
export function updateBossStaff(ctx: Ctx, agents: readonly HerdrAgent[], staff: Iterable<Staff>, owl: OwlView | null) {
  bossReports(ctx)?.update(agents, staff, owl);
}
