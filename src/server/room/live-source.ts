import { isAgentProvider } from '../../shared/providers.js';
import type { Lang } from '../visitor/lang.js';
import { renderScreen } from './screens.js';
import type { ScreenFrame } from '../visitor/demo/terminal.js';
import { Director, type DirectorHost } from '../visitor/demo/director.js';
import type { WorkerInfo } from '../../shared/protocol.js';
import type { LiveFrame } from '../../shared/protocol/live-terminal.js';
import type { WorkFloor } from '../../shared/federation/protocol.js';
const keyOf = (floor: string, worker: string) => JSON.stringify([floor, worker]);
const parts = (key: string): [string, string] => JSON.parse(key);
const text = (v: unknown, n = 256) => (typeof v === 'string' ? v.slice(0, n) : '');
/** A work mirror retains exact source floor and desk identities; it never allocates seats. */
export class LiveSource extends Director {
  private list = new Map<string, WorkerInfo[]>();
  private floors = new Map<string, string>();
  private frames = new Map<string, LiveFrame>();
  private rendered = new Map<string, ScreenFrame>();
  private seq = -1;
  online = false;
  constructor(private sink: DirectorHost) {
    super({ toFloor() {}, toAll() {}, toViewers() {}, changed() {} }, { seed: 1 });
  }
  override start() {}
  override stop() {
    this.offline();
  }
  override table() {
    return { sides: 0, head: false };
  }
  override workers(floorId: string | undefined) {
    return this.list.get(floorId ?? '') ?? [];
  }
  override screens(floorId: string | undefined) {
    return [...this.rendered]
      .filter(([id]) => this.floors.get(id) === floorId)
      .map(([key, frame]) => ({ workerId: parts(key)[1], frame }));
  }
  override failing() {
    return [];
  }
  override counts(floorId: string) {
    const l = this.workers(floorId);
    return {
      workers: l.length,
      busy: l.filter((w) => w.status === 'working').length,
      waiting: l.filter((w) => !w.acked).length,
    };
  }
  override floorOf(id: string) {
    return [...this.floors].find(([key]) => parts(key)[1] === id)?.[1];
  }
  override card(id: string, _lang: Lang, floorId?: string) {
    const w = this.workers(floorId).find((w) => w.id === id);
    return w ? { workerId: id, origName: w.name, workspace: floorId ?? '', lines: [] } : undefined;
  }
  override frame(id: string, _lang: Lang, _away = 0, floorId?: string) {
    return floorId ? this.frames.get(keyOf(floorId, id)) : undefined;
  }
  override scrollable() {
    return 0;
  }
  reset() {
    this.seq = -1;
    this.offline();
  }
  offline() {
    for (const [key, floor] of this.floors) {
      const id = parts(key)[1];
      this.sink.toFloor(floor, () => ({ t: 'worker.remove', workerId: id }));
      this.sink.toViewers(id, () => ({ t: 'live.closed', workerId: id, reason: 'unavailable' }), undefined, floor);
    }
    this.list.clear();
    this.floors.clear();
    this.frames.clear();
    this.rendered.clear();
    this.online = false;
  }
  acceptWork(seq: number, raw: unknown, knownFloors: ReadonlySet<string>) {
    if (!Number.isSafeInteger(seq) || seq <= this.seq || !Array.isArray(raw) || raw.length > 64)
      throw Error('Invalid work snapshot');
    const list = new Map<string, WorkerInfo[]>(),
      floors = new Map<string, string>(),
      frames = new Map<string, LiveFrame>();
    let count = 0;
    for (const f of raw as WorkFloor[]) {
      if (
        !f ||
        typeof f.floorId !== 'string' ||
        !knownFloors.has(f.floorId) ||
        list.has(f.floorId) ||
        !Array.isArray(f.workers) ||
        f.workers.length > 96 ||
        !f.screens ||
        typeof f.screens !== 'object' ||
        Array.isArray(f.screens)
      )
        throw Error('Invalid work floor');
      const workers = f.workers.map((raw) => {
        if (!raw || typeof raw !== 'object' || ++count > 2048) throw Error('Invalid worker');
        const id = text(raw.id, 128),
          deskId = text(raw.deskId, 128);
        const key = keyOf(f.floorId, id);
        if (!id || !deskId || floors.has(key)) throw Error('Invalid worker identity');
        floors.set(key, f.floorId);
        const screen = Object.hasOwn(f.screens, id) ? f.screens[id] : undefined;
        if (screen) {
          if (
            typeof screen.snapshot !== 'string' ||
            Buffer.byteLength(screen.snapshot) > 65536 ||
            !Number.isInteger(screen.cols) ||
            !Number.isInteger(screen.rows) ||
            screen.cols < 1 ||
            screen.cols > 400 ||
            screen.rows < 1 ||
            screen.rows > 200
          )
            throw Error('Invalid terminal');
          frames.set(key, { data: screen.snapshot, cols: screen.cols, rows: screen.rows, full: true });
        }
        const status = ['starting', 'idle', 'working', 'needs_input', 'done', 'exited', 'offline'].includes(raw.status)
          ? raw.status
          : 'idle';
        const w: WorkerInfo = {
          id,
          deskId,
          kind: raw.kind === 'shell' ? 'shell' : 'agent',
          name: text(raw.name, 64) || 'Agent',
          color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#5486ff',
          status,
          acked: !!raw.acked,
          createdBy: 'herdr',
          createdAt: 0,
          cols: screen?.cols ?? 80,
          rows: screen?.rows ?? 24,
          viewers: [],
          viewerIds: [],
          title: text(raw.title),
          topic: text(raw.topic),
          activity: text(raw.activity),
        };
        if (isAgentProvider(raw.provider)) w.provider = raw.provider;
        if (['pane', 'tab', 'workspace', 'main', 'fallback'].includes(raw.nameSource ?? ''))
          w.nameSource = raw.nameSource;
        if (raw.headLabel && typeof raw.headLabel === 'object')
          w.headLabel = {
            name: text(raw.headLabel.name, 64),
            task: text(raw.headLabel.task, 128),
            ...(raw.headLabel.fixed ? { fixed: true } : {}),
          };
        if (raw.task && typeof raw.task === 'object')
          w.task = { name: text(raw.task.name, 200), summary: text(raw.task.summary, 1000) };
        if (['read', 'edit', 'test', 'web', 'failing'].includes(raw.action ?? '')) w.action = raw.action;
        for (const key of ['workingSince', 'waitingSince', 'createdAt'] as const)
          if (typeof raw[key] === 'number' && Number.isFinite(raw[key])) w[key] = raw[key];
        return w;
      });
      list.set(f.floorId, workers);
    }
    for (const [key, floor] of this.floors)
      if (!floors.has(key)) this.sink.toFloor(floor, () => ({ t: 'worker.remove', workerId: parts(key)[1] }));
    for (const [key, old] of this.frames)
      if (!frames.has(key)) {
        const [floor, id] = parts(key);
        this.sink.toViewers(id, () => ({ t: 'live.closed', workerId: id, reason: 'unavailable' }), undefined, floor);
        const lines: ScreenFrame['lines'] = {};
        for (let y = 0; y < old.rows; y++) lines[y] = [];
        this.sink.toFloor(floor, () => ({
          t: 'screen',
          workerId: id,
          cols: old.cols,
          rows: old.rows,
          lines,
          full: true,
          cursor: [0, 0],
        }));
      }
    for (const key of this.rendered.keys()) if (!frames.has(key)) this.rendered.delete(key);
    const previous = this.frames;
    this.list = list;
    this.frames = frames;
    this.floors = floors;
    this.seq = seq;
    this.online = true;
    for (const [id, frame] of frames)
      if (
        !this.rendered.has(id) ||
        previous.get(id)?.data !== frame.data ||
        previous.get(id)?.cols !== frame.cols ||
        previous.get(id)?.rows !== frame.rows
      )
        renderScreen(frame, (screen) => {
          if (this.frames.get(id) !== frame) return;
          this.rendered.set(id, screen);
          this.sink.toFloor(this.floors.get(id)!, () => ({ t: 'screen', workerId: parts(id)[1], ...screen }), true);
        });
    for (const [floor, workers] of list)
      for (const worker of workers) {
        this.sink.toFloor(floor, () => ({ t: 'worker.update', worker }));
        this.sink.changed(floor, worker);
        const frame = frames.get(keyOf(floor, worker.id));
        if (frame)
          this.sink.toViewers(worker.id, () => ({ t: 'live.frame', workerId: worker.id, ...frame }), undefined, floor);
      }
  }
}
