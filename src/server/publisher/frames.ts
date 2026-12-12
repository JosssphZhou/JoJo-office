import headless from '@xterm/headless';
import serialize from '@xterm/addon-serialize';
import { dimensions } from './security.js';

export const MAX_SCREEN_BYTES = 64 * 1024;
export interface PublishedScreen { snapshot: string; cols: number; rows: number }
/** Keeps a rendered screen, not an ever-growing raw ANSI history. OSC hyperlinks/clipboard are not serialized. */
export class Screen {
  private term: InstanceType<typeof headless.Terminal>;
  private serial: InstanceType<typeof serialize.SerializeAddon>;
  private pending = 0;
  private stopped = false;
  constructor(cols: number, rows: number) {
    this.term = new headless.Terminal({ ...dimensions({ cols, rows }), scrollback: 0, allowProposedApi: true });
    this.serial = new serialize.SerializeAddon();
    this.term.loadAddon(this.serial);
  }
  write(value: Record<string, unknown>, replace: boolean): void {
    if (this.stopped || typeof value.data !== 'string') return;
    const data = value.data;
    if (Buffer.byteLength(data) > 256 * 1024 || this.pending > 512 * 1024) return;
    if (value.cols !== undefined && value.rows !== undefined) {
      const { cols, rows } = dimensions(value);
      this.term.resize(cols, rows);
    }
    const prefix = replace ? '\x1b[0m\x1b[H\x1b[2J\x1b[3J' : '';
    this.pending += data.length;
    this.term.write(prefix + data, () => { this.pending -= data.length; });
  }
  snapshot(): PublishedScreen | undefined {
    if (this.stopped || this.pending) return;
    const snapshot = '\x1b[0m\x1b[H\x1b[2J\x1b[3J' + this.serial.serialize({ scrollback: 0 });
    // A too-large screen is omitted instead of truncating through an ANSI escape sequence.
    if (Buffer.byteLength(snapshot) > MAX_SCREEN_BYTES) return;
    return { snapshot, cols: this.term.cols, rows: this.term.rows };
  }
  dispose(): void { this.stopped = true; this.term.dispose(); }
}
