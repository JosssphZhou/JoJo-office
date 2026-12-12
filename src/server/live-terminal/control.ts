import { spawn } from 'node:child_process';
import { herdrBin } from '../herdr/bin.js';
import type { Size } from './size.js';

/** What the office tells a controller (herdr's `terminal session control` commands). */
export type ControlCommand =
  | { type: 'terminal.scroll'; direction: 'up' | 'down'; lines: number };
export interface Controller { send(cmd: ControlCommand): void; stop(): void }
export type Control = (pane: string, size: Size) => Controller;

/**
 * A writable herdr stream on the pane, for what `pane send-keys` can't do: the wheel. herdr routes
 * `terminal.scroll` the way it routes Ghostty's wheel: to the program when it asked for the mouse
 * (Claude Code), as arrow keys when it asked for that (Codex), and otherwise up the pane's history.
 * While it runs the pane's terminal is held at the controller's size, so it is always started at the
 * pane's own size and kept there; its frames are not used (the shared observer draws the screen).
 */
export const control: Control = (pane, size) => {
  const child = spawn(herdrBin(), ['terminal', 'session', 'control', pane, '--cols', String(size.cols), '--rows', String(size.rows)], { stdio: ['pipe', 'pipe', 'pipe'] });
  let ended = false;
  child.stdout.resume(); child.stderr.resume();
  child.on('error', () => { ended = true; });
  child.on('close', () => { ended = true; });
  child.stdin.on('error', () => { ended = true; });
  const write = (cmd: object) => { if (!ended) child.stdin.write(JSON.stringify(cmd) + '\n'); };
  return {
    send: write,
    stop() {
      if (ended) return;
      write({ type: 'terminal.release' }); child.stdin.end();
      const kill = setTimeout(() => child.kill(), 1000);
      kill.unref(); child.once('close', () => clearTimeout(kill));
    },
  };
};
