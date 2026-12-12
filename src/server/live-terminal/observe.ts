import { execFile, spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import type { LiveFrame } from '../../shared/protocol/live-terminal.js';
import { herdrBin } from '../herdr/bin.js';
import { paneSize, type Size } from './size.js';

export type Observe = (pane: string, frame: (f: LiveFrame) => void, closed: () => void, size?: Size) => () => void;

/**
 * Herdr's NDJSON observe API emits base64 ANSI frames, including the cursor and alternate screen.
 * Without a size it draws a 120×40 crop of the pane's top left, which hides the bottom rows (the
 * input box) of a taller pane and the right side of a wider one, so it is asked for the pane's own size:
 * `size` when the caller read it off the pane's terminal, or else the pane's rectangle in the layout.
 */
export const observe: Observe = (pane, frame, closed, size) => {
  if (size) return watch(pane, ['--cols', String(size.cols), '--rows', String(size.rows)], frame, closed);
  let stopWatching: (() => void) | undefined, stopRequested = false;
  const layout = execFile(herdrBin(), ['pane', 'layout', '--pane', pane], { timeout: 3000, maxBuffer: 1 << 20 }, (err, out) => {
    if (stopRequested) return;
    const rect = err ? undefined : paneSize(out, pane);
    stopWatching = watch(pane, rect ? ['--cols', String(rect.cols), '--rows', String(rect.rows)] : [], frame, closed);
  });
  return () => { stopRequested = true; layout.kill(); stopWatching?.(); };
};

function watch(pane: string, size: string[], frame: (f: LiveFrame) => void, closed: () => void): () => void {
  const child = spawn(herdrBin(), ['terminal', 'session', 'observe', pane, ...size], { stdio: ['ignore', 'pipe', 'pipe'] });
  const decoder = new StringDecoder('utf8');
  let pending = '', ended = false, stopRequested = false;
  const timeout = setTimeout(fail, 8000);
  function fail() {
    if (ended) return;
    ended = true; clearTimeout(timeout); child.kill();
    if (!stopRequested) closed();
  }
  child.stdout.on('data', chunk => {
    pending += decoder.write(chunk);
    if (pending.length > 8 * 1024 * 1024) return fail();
    let newline: number;
    while ((newline = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, newline); pending = pending.slice(newline + 1);
      try {
        const f = JSON.parse(line);
        if (f.type === 'terminal.closed') return fail();
        if (f.type !== 'terminal.frame') continue;
        if (f.encoding !== 'ansi' || typeof f.bytes !== 'string' || !Number.isInteger(f.width) || !Number.isInteger(f.height)
          || f.width < 1 || f.width > 1000 || f.height < 1 || f.height > 500 || typeof f.full !== 'boolean') return fail();
        clearTimeout(timeout);
        frame({ data: Buffer.from(f.bytes, 'base64').toString('utf8'), cols: f.width, rows: f.height, full: f.full });
      } catch { return fail(); }
    }
  });
  // Do not log terminal output or command arguments on failure.
  child.stderr.resume();
  child.on('error', fail); child.on('close', fail);
  return () => { stopRequested = true; fail(); };
}
