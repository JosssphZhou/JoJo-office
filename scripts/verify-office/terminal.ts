// Verification-only pane streams and input receipts. Nothing calls the real herdr executable.
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import type { LiveFrame } from '../../src/shared/protocol/live-terminal.js';

/** `screen` draws a pane's whole screen with what was typed into it so far (undefined: nothing yet). */
export function verificationTerminals(home: string, screen: (typed?: string) => string, size: { cols: number; rows: number }, exists: (pane: string) => boolean, replied?: (pane: string) => void) {
  const input = new Map<string, string>();
  const watchers = new Map<string, Set<(frame: LiveFrame) => void>>();
  const frame = (pane: string): LiveFrame => ({ ...size, full: true, data: screen(input.get(pane)) });
  const record = (args: unknown) => appendFileSync(path.join(home, 'terminal-actions.jsonl'), JSON.stringify({ at: new Date().toISOString(), args }) + '\n');
  return {
    act: async (args: string[]) => {
      const [kind, command, pane, ...text] = args;
      if (kind !== 'pane' || !exists(pane)) return { ok: false, out: '' };
      record(args);
      if (command === 'send-text') input.set(pane, (input.get(pane) ?? '') + text.join(''));
      if (command === 'send-keys' && text.includes('enter')) { input.set(pane, (input.get(pane) ?? '') + ' [Enter]'); replied?.(pane); }
      for (const send of watchers.get(pane) ?? []) send(frame(pane));
      return { ok: true, out: 'simulated input received' };
    },
    read: (args: string[]) => args[0] === 'pane' && args[1] === 'get' ? JSON.stringify({ result: { pane: { scroll: { offset_from_bottom: 0, max_offset_from_bottom: 0, viewport_rows: size.rows } } } }) : undefined,
    observe: (pane: string, send: (frame: LiveFrame) => void) => {
      const listeners = watchers.get(pane) ?? new Set();
      watchers.set(pane, listeners);
      listeners.add(send);
      const timer = setTimeout(() => send(frame(pane)), 100);
      return () => { clearTimeout(timer); listeners.delete(send); if (!listeners.size) watchers.delete(pane); };
    },
    control: (pane: string) => ({ send: (cmd: unknown) => record({ pane, cmd }), stop() {} }),
  };
}
