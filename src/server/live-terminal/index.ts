import headless from '@xterm/headless';
import serialize from '@xterm/addon-serialize';
import type { LiveFrame, LiveTerminalClientMsg } from '../../shared/protocol/live-terminal.js';
import type { Client } from '../office/client.js';
import { SLOW_CLIENT_BYTES } from '../office/client.js';
import type { Ctx } from '../office/context.js';
import { snapshotScreen } from '../workers/terminal.js';
import { screenSnapshot } from '../screen.js';
import { inputCommands, keyCommands } from './input.js';
import path from 'node:path';
import { MAX_IMAGE } from '../../shared/live-image.js';
import { imageExt, pasteFileCommand, saveImage } from './images.js';
import { observe, type Observe } from './observe.js';
import { offsetOf, ptySize, type PtySize, type Size } from './size.js';
import { control, type Control, type Controller } from './control.js';

interface Host {
  pane(id: string): string | undefined;
  allowed(c: Client, id: string): boolean;
  act(args: string[]): Promise<{ ok: boolean }>;
  /** Runs a herdr command and returns what it printed ('' when it fails). */
  read(args: string[]): Promise<string>;
  observe?: Observe;
  /** The pane's exact terminal size (size.ts); a controller is only ever started at it. */
  size?: PtySize;
  control?: Control;
}
interface Stream {
  pane: string;
  term: InstanceType<typeof headless.Terminal>;
  snapshot(): string;
  stop(): void;
  /** The pane's terminal size it observes at, once read; undefined if it couldn't be. */
  size?: Size;
  /** When it last checked the size, while the terminal is open (a pane can be resized in Ghostty). */
  sizedAt: number;
  /** The wheel's controller, while it's in use, and when it lets go. */
  control?: Controller;
  idle?: ReturnType<typeof setTimeout>;
  measuring?: ReturnType<typeof setTimeout>;
  /** Lines the pane is scrolled up from its bottom, as herdr last said, and where it was before the office first scrolled it. */
  away: number;
  from?: number;
  ready: boolean;
  /** Settles when the first frame has arrived, or the stream has been dropped. */
  firstFrame: Promise<void>;
  settle(): void;
  dirty: boolean;
  pending: number;
  queue: Promise<void>;
}
interface Viewer { active?: string; previews: Set<string>; upload?: { id: string; mime: string; seq: number; chunks: Buffer[]; bytes: number } }
const running = new WeakMap<Ctx, LiveTerminals>();
/** How long the wheel's controller stays after the last scroll, and how often an open pane's size is checked. */
const CONTROL_IDLE_MS = 4000;
const SIZE_MS = 2000;
export const liveTerminals = (ctx: Ctx) => running.get(ctx);

/** Shared observers: one Herdr process per visible pane, never a process for every office employee. */
export class LiveTerminals {
  private streams = new Map<string, Stream>();
  private viewers = new Map<Client, Viewer>();
  private retryAt = new Map<string, number>();
  private timer: ReturnType<typeof setInterval>;

  constructor(private ctx: Ctx, private host: Host) {
    running.set(ctx, this);
    this.timer = setInterval(() => this.flush(), 200);
    this.timer.unref();
  }

  has(id: string) { return this.streams.has(id); }

  /** Read an existing rendered stream; never subscribe, control, resize or create a pane. */
  snapshot(id: string) {
    const s = this.streams.get(id);
    return s?.ready ? { data: s.snapshot(), cols: s.term.cols, rows: s.term.rows } : undefined;
  }

  open(c: Client, id: string) {
    if (!this.host.allowed(c, id)) return this.closed(c, id, 'unavailable');
    const v = this.viewer(c);
    v.active = id;
    this.reconcile();
    const s = this.streams.get(id);
    if (!s) return this.closed(c, id, 'unavailable');
    if (s.ready) this.ctx.sendTo(c, { t: 'live.frame', workerId: id, data: s.snapshot(), cols: s.term.cols, rows: s.term.rows, full: true });
    if (s.away) this.ctx.sendTo(c, { t: 'live.scrolled', workerId: id, away: s.away });
  }

  close(c: Client) {
    const v = this.viewers.get(c);
    const id = v?.active;
    if (v) v.active = undefined;
    if (id) this.putBack(id);
    this.reconcile();
  }

  watch(c: Client, ids: string[]) {
    this.viewer(c).previews = new Set(ids.slice(0, 8).filter(id => this.host.allowed(c, id)));
    this.reconcile();
    for (const id of this.viewer(c).previews) {
      const s = this.streams.get(id);
      if (s?.ready) this.screen(c, id, s);
    }
  }

  leave(c: Client) {
    const id = this.viewers.get(c)?.active;
    this.viewers.delete(c);
    if (id) this.putBack(id);
    this.reconcile();
  }

  /** After arrival, retain only a terminal that is still authorized on the new floor. */
  changedFloor(c: Client) {
    const v = this.viewers.get(c);
    if (!v) return;
    v.previews.clear();
    const id = v.active;
    if (id && !this.host.allowed(c, id)) {
      this.closed(c, id, 'unavailable');
      this.putBack(id);
    }
    this.reconcile();
  }

  /** Text (`data`, as xterm types and pastes it) or keys by herdr name (`keys`, see input.ts). */
  input(c: Client, id: string, data: string | string[]) {
    const s = this.streams.get(id);
    const authorized = () => this.viewers.get(c)?.active === id && this.host.allowed(c, id) && this.host.pane(id) === s?.pane && this.streams.get(id) === s;
    if (!s?.ready || !authorized()) return;
    let commands: string[][];
    try { commands = typeof data === 'string' ? inputCommands(s.pane, data) : keyCommands(s.pane, data); } catch { return this.closed(c, id, 'input'); }
    const size = typeof data === 'string' ? data.length : data.join('').length;
    if (s.pending + size > 65_536 || commands.length > 256) return this.closed(c, id, 'input');
    s.pending += size;
    s.queue = s.queue.then(async () => {
      try {
        // Typing brings a scrolled-up pane back to its bottom first, as it does in herdr itself.
        if (s.away && authorized()) await this.toBottom(id, s);
        for (const args of commands) {
          if (!authorized()) return;
          if (!(await this.host.act(args)).ok) { this.closed(c, id, 'input'); return; }
        }
      } catch { this.closed(c, id, 'input'); }
      finally { s.pending -= size; }
    });
  }

  /** The wheel (`lines`, up when negative) or 回到最新 (`bottom`) on the open terminal. Same rights as input. */
  scroll(c: Client, id: string, msg: { lines?: unknown; bottom?: unknown }) {
    const s = this.streams.get(id);
    const authorized = () => this.viewers.get(c)?.active === id && this.host.allowed(c, id) && this.host.pane(id) === s?.pane && this.streams.get(id) === s;
    const lines = msg.lines;
    if (!s?.ready || !authorized() || !s.size) return;
    if (msg.bottom !== true && !(Number.isInteger(lines) && lines !== 0 && Math.abs(lines as number) <= 200)) return;
    s.queue = s.queue.then(async () => {
      if (!authorized()) return;
      if (msg.bottom === true) return this.toBottom(id, s);
      const ctl = await this.controller(s);
      ctl?.send({ type: 'terminal.scroll', direction: (lines as number) < 0 ? 'up' : 'down', lines: Math.abs(lines as number) });
      this.measureSoon(id, s);
    }).catch(() => {});
  }

  /** An image pasted or dropped on the open terminal, in pieces; once whole it is saved and its path pasted into the pane. Same rights as input. */
  image(c: Client, msg: Extract<LiveTerminalClientMsg, { t: 'live.image' }>) {
    const id = msg.workerId, v = this.viewers.get(c), s = this.streams.get(id);
    const fail = (reason: 'type' | 'size' | 'failed') => { if (v) v.upload = undefined; this.ctx.sendTo(c, { t: 'live.imaged', workerId: id, ok: false, reason }); };
    if (!v || !s?.ready || v.active !== id || !this.host.allowed(c, id) || this.host.pane(id) !== s.pane) return;
    if (!Number.isInteger(msg.seq) || typeof msg.mime !== 'string' || typeof msg.data !== 'string') return fail('failed');
    if (msg.seq === 0) v.upload = { id, mime: msg.mime, seq: 0, chunks: [], bytes: 0 };
    const up = v.upload;
    if (!up || up.id !== id || up.seq !== msg.seq) return fail('failed');
    const chunk = Buffer.from(msg.data, 'base64');
    up.seq++; up.bytes += chunk.length; up.chunks.push(chunk);
    if (up.bytes > MAX_IMAGE) return fail('size');
    if (!msg.last) return;
    v.upload = undefined;
    const bytes = Buffer.concat(up.chunks), ext = imageExt(up.mime, bytes);
    if (!ext) return fail('type');
    let file: string;
    try { file = saveImage(path.join(this.ctx.cfg.dataDir, 'herdr', 'pasted-images'), ext, bytes); } catch { return fail('failed'); }
    s.queue = s.queue.then(async () => {
      const ok = this.viewers.get(c)?.active === id && this.streams.get(id) === s && (await this.host.act(pasteFileCommand(s.pane, file))).ok;
      this.ctx.sendTo(c, { t: 'live.imaged', workerId: id, ok, ...(ok ? {} : { reason: 'failed' as const }) });
    }).catch(() => this.ctx.sendTo(c, { t: 'live.imaged', workerId: id, ok: false, reason: 'failed' }));
  }

  stop() {
    clearInterval(this.timer);
    for (const id of this.streams.keys()) this.drop(id);
    this.viewers.clear(); running.delete(this.ctx);
  }

  /** Called after employee discovery too, so a removed or moved pane cannot keep taking input. */
  reconcile() {
    const wanted = new Set<string>();
    for (const [c, v] of this.viewers) {
      if (v.active && !this.host.allowed(c, v.active)) this.closed(c, v.active, 'unavailable');
      if (v.active) wanted.add(v.active);
      for (const id of v.previews) {
        if (this.host.allowed(c, id)) wanted.add(id);
        else v.previews.delete(id);
      }
    }
    for (const [id, s] of this.streams) {
      if (!wanted.has(id) || this.host.pane(id) !== s.pane) this.drop(id);
    }
    for (const id of wanted) {
      if (this.streams.has(id) || this.streams.size >= 32 || (this.retryAt.get(id) ?? 0) > Date.now()) continue;
      const pane = this.host.pane(id);
      if (!pane) continue;
      const term = new headless.Terminal({ cols: 80, rows: 24, scrollback: 5000, allowProposedApi: true });
      const ser = new serialize.SerializeAddon();
      term.loadAddon(ser as any);
      let settle = () => {};
      const firstFrame = new Promise<void>(resolve => { settle = resolve; });
      const s: Stream = { pane, term, snapshot: screenSnapshot(term, ser), stop: () => {}, ready: false, firstFrame, settle, dirty: false, pending: 0, queue: Promise.resolve(), sizedAt: Date.now(), away: 0 };
      this.streams.set(id, s);
      let stopped = false;
      s.stop = () => { stopped = true; };
      void this.size(pane).catch(() => undefined).then(size => {
        if (stopped || this.streams.get(id) !== s) return;
        s.size = size;
        this.watchPane(id, s);
      });
    }
  }

  /** Starts (or, at a new size, restarts) the herdr observer that paints the stream. */
  private watchPane(id: string, s: Stream) {
    let stopWatching = (this.host.observe ?? observe)(s.pane, f => this.frame(id, s, f), () => {
      if (this.streams.get(id) !== s) return;
      this.retryAt.set(id, Date.now() + 5000);
      for (const [c, v] of this.viewers) if (v.active === id) this.closed(c, id, 'unavailable');
      this.drop(id);
    }, s.size);
    s.stop = () => {
      stopWatching(); stopWatching = () => {};
      if (s.idle) clearTimeout(s.idle);
      if (s.measuring) clearTimeout(s.measuring);
      s.control?.stop(); s.control = undefined;
    };
  }

  /** An open pane resized in Ghostty (or its split changed) is observed again at its new size, and its controller follows. */
  private async resized(id: string, s: Stream) {
    s.sizedAt = Date.now() + 60_000;
    const size = await this.size(s.pane).catch(() => undefined);
    s.sizedAt = Date.now();
    if (!size || this.streams.get(id) !== s || (s.size?.cols === size.cols && s.size?.rows === size.rows)) return;
    s.size = size;
    // The controller goes too (it would hold the old size); the next wheel turn starts one at the new size.
    s.stop();
    this.watchPane(id, s);
  }

  /** The pane's exact terminal size, through the office's own herdr runner. */
  private size(pane: string) {
    return this.host.size ? this.host.size(pane) : ptySize(pane, this.host.read);
  }

  /** The pane's controller, started at its exact size, letting go a while after the last use. */
  private async controller(s: Stream): Promise<Controller | undefined> {
    if (!s.control) {
      // Read again, not the size the stream was opened at: herdr resizes a pane's terminal by a column as its scrollbar comes and goes.
      const size = s.size && await this.size(s.pane).catch(() => undefined);
      if (!size) return undefined;
      if (s.from === undefined) s.from = offsetOf(await this.host.read(['pane', 'get', s.pane])) ?? 0;
      s.control ??= (this.host.control ?? control)(s.pane, size);
    }
    if (s.idle) clearTimeout(s.idle);
    s.idle = setTimeout(() => { s.control?.stop(); s.control = undefined; }, CONTROL_IDLE_MS);
    s.idle.unref?.();
    return s.control;
  }

  /** Reads how far up the pane is once a run of wheel turns has stopped, off the queue, so typing never waits behind it. */
  private measureSoon(id: string, s: Stream) {
    if (s.measuring) clearTimeout(s.measuring);
    s.measuring = setTimeout(() => { s.measuring = undefined; void this.measure(id, s).catch(() => {}); }, 60);
    s.measuring.unref?.();
  }

  /** Reads how far up the pane is and tells the open pages. */
  private async measure(id: string, s: Stream) {
    const away = offsetOf(await this.host.read(['pane', 'get', s.pane]));
    if (away === undefined || this.streams.get(id) !== s) return;
    s.away = away;
    for (const [c, v] of this.viewers) if (v.active === id) this.ctx.sendTo(c, { t: 'live.scrolled', workerId: id, away });
  }

  /** Down exactly as far as the pane is up: a wheel line too many would reach a program that takes the mouse. */
  private async toBottom(id: string, s: Stream) {
    const away = offsetOf(await this.host.read(['pane', 'get', s.pane])) ?? 0;
    if (away > 0) (await this.controller(s))?.send({ type: 'terminal.scroll', direction: 'down', lines: Math.min(away, 65_535) });
    // A scroll still being measured would report the pane as up; this one is the answer.
    if (s.measuring) { clearTimeout(s.measuring); s.measuring = undefined; }
    await new Promise(r => setTimeout(r, 40));
    await this.measure(id, s);
  }

  /**
   * The last page with the terminal open has closed it: if the office scrolled the pane up (and it is
   * still further up than it was), it goes back down to where it was, so Ghostty isn't left scrolled.
   */
  private putBack(id: string) {
    const s = this.streams.get(id);
    if (!s || s.from === undefined || [...this.viewers.values()].some(v => v.active === id)) return;
    const from = s.from;
    let ctl = s.control;
    s.from = undefined; s.control = undefined; s.away = 0;
    if (s.idle) clearTimeout(s.idle);
    s.queue = s.queue.then(async () => {
      const away = offsetOf(await this.host.read(['pane', 'get', s.pane])) ?? 0;
      const size = away > from && !ctl ? await this.size(s.pane).catch(() => undefined) : undefined;
      if (away > from && (ctl || size)) {
        ctl ??= (this.host.control ?? control)(s.pane, size!);
        ctl.send({ type: 'terminal.scroll', direction: 'down', lines: Math.min(away - from, 65_535) });
      }
    }).catch(() => {}).finally(() => ctl?.stop());
  }

  private viewer(c: Client) {
    let v = this.viewers.get(c);
    if (!v) { v = { previews: new Set() }; this.viewers.set(c, v); }
    return v;
  }

  private frame(id: string, s: Stream, f: LiveFrame) {
    if (this.streams.get(id) !== s) return;
    if (f.full) s.term.reset();
    if (s.term.cols !== f.cols || s.term.rows !== f.rows) s.term.resize(f.cols, f.rows);
    s.term.write(f.data, () => {
      if (this.streams.get(id) !== s) return;
      s.ready = true; s.dirty = true; s.settle();
      for (const [c, v] of this.viewers) if (v.active === id) {
        if (c.ws.bufferedAmount > SLOW_CLIENT_BYTES) this.closed(c, id, 'slow');
        else this.ctx.sendTo(c, { t: 'live.frame', workerId: id, ...f });
      }
    });
  }

  private screen(c: Client, id: string, s: Stream) {
    const frame = snapshotScreen(s.term, []);
    if (frame && c.ws.bufferedAmount < SLOW_CLIENT_BYTES) this.ctx.sendTo(c, { t: 'screen', workerId: id, ...frame, full: true });
  }

  private flush() {
    this.reconcile();
    for (const [id, s] of this.streams) {
      if (s.ready && Date.now() - s.sizedAt > SIZE_MS && [...this.viewers.values()].some(v => v.active === id)) void this.resized(id, s);
    }
    for (const [id, s] of this.streams) if (s.ready && s.dirty) {
      s.dirty = false;
      for (const [c, v] of this.viewers) if (v.previews.has(id)) this.screen(c, id, s);
    }
    for (const [id, at] of this.retryAt) if (at < Date.now() && !this.host.pane(id)) this.retryAt.delete(id);
  }

  private closed(c: Client, id: string, reason: 'unavailable' | 'input' | 'slow') {
    const v = this.viewers.get(c);
    if (v?.active === id) v.active = undefined;
    this.ctx.sendTo(c, { t: 'live.closed', workerId: id, reason });
  }

  private drop(id: string) {
    const s = this.streams.get(id);
    if (!s) return;
    this.streams.delete(id); s.stop(); s.settle(); s.term.dispose();
  }
}
