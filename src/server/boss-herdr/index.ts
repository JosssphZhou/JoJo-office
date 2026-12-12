import { BossImages } from './images.js';
import type { LiveTerminalClientMsg } from '../../shared/protocol/live-terminal.js';
import headless from '@xterm/headless';
import serialize from '@xterm/addon-serialize';
import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import { SLOW_CLIENT_BYTES } from '../office/client.js';
import { PtyHost, type Pty, type SpawnOpts } from '../ptys.js';
import { screenSnapshot } from '../screen.js';
import { BOSS_HERDR } from '../../shared/protocol/boss-herdr.js';
import { bossHerdrClient } from './access.js';
import { attachment, primarySize } from './primary.js';
import { terminalKeys } from './input.js';
import type { Size } from '../live-terminal/size.js';

export interface BossHerdrOptions {
  env?: NodeJS.ProcessEnv;
  /** External process/TTY boundaries for integration fixtures. */
  spawn?: (opts: SpawnOpts) => Pty;
  primarySize?: () => Promise<Size | undefined>;
}
const active = new WeakMap<Ctx, BossHerdr>();
export const bossHerdr = (ctx: Ctx) => active.get(ctx);

/** One PTY per office; hidden pages receive no frames and cannot type, but the client stays alive. */
class BossHerdr {
  private images: BossImages;
  private proc?: Pty;
  private term?: InstanceType<typeof headless.Terminal>;
  private snapshot?: () => string;
  private viewers = new Map<Client, boolean>();
  private dirty = false;
  private ready = false;
  private starting?: Promise<void>;
  private stopped = false;
  private sizing = false;
  private timer: ReturnType<typeof setInterval>;
  private sizeTimer: ReturnType<typeof setInterval>;
  private readSize: () => Promise<Size | undefined>;
  private source: ReturnType<typeof attachment>;
  private spawn: (opts: SpawnOpts) => Pty;

  constructor(private ctx: Ctx, options: BossHerdrOptions) {
    this.images = new BossImages(ctx.cfg.dataDir);
    const env = options.env ?? process.env;
    this.source = attachment(env);
    this.readSize = options.primarySize ?? primarySize(this.source, env);
    // Reuse the project's in-process PtyHost fallback. This client restarts on demand with the office.
    const host = new PtyHost(ctx.cfg.dataDir, () => {});
    this.spawn = options.spawn ?? (opts => host.spawn(opts));
    this.timer = setInterval(() => this.flush(), 200); this.timer.unref();
    this.sizeTimer = setInterval(() => { if (this.proc) void this.syncSize(); }, 1000); this.sizeTimer.unref();
  }
  running() { return !!this.proc; }
  private reject(c: Client, reason: 'unavailable' | 'input' | 'slow' = 'unavailable') {
    this.viewers.delete(c); this.images.clear(c);
    this.ctx.sendTo(c, { t: 'live.closed', workerId: BOSS_HERDR, reason });
  }
  private visible(c: Client): boolean {
    if (!bossHerdrClient(this.ctx, c)) { this.viewers.delete(c); this.images.clear(c); return false; }
    return this.viewers.get(c) === true;
  }
  open(c: Client) {
    if (!bossHerdrClient(this.ctx, c)) return this.reject(c);
    this.viewers.set(c, true);
    if (this.proc) return this.frame(c);
    this.starting ??= this.start().finally(() => { this.starting = undefined; });
    void this.starting.then(() => {
      if (!this.visible(c)) return;
      if (this.proc) this.frame(c); else this.reject(c);
    });
  }
  close(c: Client) { this.viewers.delete(c); this.images.clear(c); }
  show(c: Client, visible: boolean) {
    if (!bossHerdrClient(this.ctx, c) || !this.viewers.has(c)) return;
    this.viewers.set(c, visible);
    if (!visible) this.images.clear(c);
    if (visible) this.open(c);
  }
  resize(c: Client, cols: number, rows: number) {
    if (!this.visible(c) || !Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cols > 1000 || rows > 500) return;
    // Browser dimensions are display-only; refresh the source size and tell the page its actual cells.
    void this.syncSize().then(() => { if (this.visible(c)) this.frame(c); });
  }
  input(c: Client, data?: string, keys?: string[]) {
    if (!this.visible(c) || !this.proc || !this.ready) return;
    try {
      const raw = data ?? terminalKeys(keys ?? []);
      if (!raw || raw.length > 16_384) throw new Error('input');
      this.proc.write(raw);
    } catch { this.reject(c, 'input'); }
  }
  image(c: Client, msg: Extract<LiveTerminalClientMsg, { t: 'live.image' }>) {
    if (!this.visible(c) || !this.proc || !this.ready) return;
    const result = this.images.receive(c, msg, data => this.proc!.write(data));
    if (result !== undefined) this.ctx.sendTo(c, { t: 'live.imaged', workerId: BOSS_HERDR, ok: result === true, ...(result === true ? {} : { reason: result }) });
  }
  scroll(c: Client, lines?: number, bottom?: boolean) {
    if (!this.visible(c) || !this.proc || !this.term || !this.ready) return;
    if (bottom === true) return this.proc.write('\x1b[F');
    if (!Number.isInteger(lines) || !lines || Math.abs(lines) > 200) return;
    // Herdr itself routes mouse wheel input into the pane/program or its scrollback.
    const sequence = `\x1b[<${lines < 0 ? 64 : 65};${Math.max(1, this.term.cols - 2)};${Math.max(1, this.term.rows - 2)}M`;
    this.proc.write(sequence.repeat(Math.abs(lines)));
  }
  private async start() {
    try {
      const size = await this.readSize();
      if (this.stopped || !size) { console.warn('agent-office: boss herdr primary terminal unavailable'); return; }
      const term = new headless.Terminal({ ...size, scrollback: 3000, allowProposedApi: true });
      const addon = new serialize.SerializeAddon(); term.loadAddon(addon as any);
      this.ready = false; this.term = term; this.snapshot = screenSnapshot(term, addon);
      const proc = this.spawn({ ...this.source, ...size, cwd: this.ctx.cfg.dir });
      this.proc = proc;
      term.onData(data => { if (this.proc === proc) proc.write(data); });
      proc.onData(data => { if (this.term === term) term.write(data, () => {
        if (this.term !== term) return;
        // Herdr enables raw input before entering its alternate-screen UI. An empty startup
        // snapshot would let the browser type into the client before that initialization.
        this.ready ||= term.buffer.active.type === 'alternate';
        this.dirty = true;
      }); });
      proc.onExit(() => {
        if (this.proc !== proc) return;
        this.ready = false; this.proc = undefined; this.term = undefined; this.snapshot = undefined; term.dispose();
        for (const c of this.viewers.keys()) this.reject(c);
      });
    } catch (error) {
      console.warn('agent-office: boss herdr startup failed', error instanceof Error ? error.name : 'unknown');
      this.proc = undefined; this.term?.dispose(); this.term = undefined; this.snapshot = undefined;
    }
  }
  private async syncSize() {
    if (this.sizing || !this.proc || !this.term || this.stopped) return;
    this.sizing = true;
    const proc = this.proc, term = this.term;
    try {
      const size = await this.readSize();
      if (this.proc !== proc || this.stopped) return;
      // Lost primary: detach our client rather than leave stale geometry controlling the user's panes.
      if (!size) { this.proc = undefined; this.term = undefined; this.snapshot = undefined; term.dispose(); proc.kill(); for (const c of this.viewers.keys()) this.reject(c); return; }
      if (term.cols !== size.cols || term.rows !== size.rows) {
        proc.resize(size.cols, size.rows); term.resize(size.cols, size.rows); this.dirty = true;
      }
    } catch {
      // A failed source-size probe cannot escape the event loop or change shared geometry.
      if (this.proc === proc) { this.proc = undefined; this.term = undefined; this.snapshot = undefined; term.dispose(); proc.kill(); for (const c of this.viewers.keys()) this.reject(c); }
    } finally { this.sizing = false; }
  }
  private frame(c: Client, data?: string) {
    if (!this.visible(c) || !this.term || !this.snapshot || !this.ready) return;
    if (c.ws.bufferedAmount > SLOW_CLIENT_BYTES) { this.dirty = true; return; }
    this.ctx.sendTo(c, { t: 'live.frame', workerId: BOSS_HERDR, cols: this.term.cols, rows: this.term.rows, full: true, data: data ?? this.snapshot() });
  }
  private flush() {
    if (!this.dirty || !this.term || !this.snapshot || !this.ready) return;
    const viewers = [...this.viewers.keys()].filter(c => this.visible(c));
    if (!viewers.length) return; // No serialization or socket output while hidden.
    this.dirty = false;
    const data = this.snapshot(); for (const c of viewers) this.frame(c, data);
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true; this.ready = false; clearInterval(this.timer); clearInterval(this.sizeTimer);
    const proc = this.proc; this.proc = undefined; proc?.kill();
    this.term?.dispose(); this.term = undefined; this.snapshot = undefined; this.viewers.clear();
  }
}
export function startBossHerdr(ctx: Ctx, options: BossHerdrOptions = {}): () => void {
  if (!ctx.features.bossHerdr) return () => {};
  const source = new BossHerdr(ctx, options); active.set(ctx, source);
  return () => { source.stop(); active.delete(ctx); };
}
