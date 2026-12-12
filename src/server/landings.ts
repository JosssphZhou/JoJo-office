// One reader of the deployment log for the jar, the celebration and the honor wall.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Ctx } from './office/context.js';

const EVERY_MS = 5000;
export const wholeLines = (text: string): string[] => text.split('\n').slice(0, -1);
export const landingLog = (ctx: Ctx) => process.env.AGENT_OFFICE_LANDINGS || path.join(path.dirname(ctx.cfg.dataDir), 'landed.jsonl');

export function startLandings(ctx: Ctx, added: (lines: readonly string[], all: readonly string[]) => void) {
  const file = landingLog(ctx);
  let size = -1;
  let lines: string[] = [];
  let first = true;
  const look = () => {
    let now = 0;
    try { now = statSync(file).size; } catch { /* No deployment log yet. */ }
    if (now === size) return;
    size = now;
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch { /* An absent log has no lines. */ }
    const next = wholeLines(text);
    // A replaced or truncated log starts at its first line; a first read is history, never a celebration.
    const fresh = first ? [] : next.slice(next.length < lines.length ? 0 : lines.length);
    first = false;
    lines = next;
    if (fresh.length) added(fresh, lines);
  };
  look();
  const timer = setInterval(look, Number(process.env.AGENT_OFFICE_LANDINGS_POLL_MS) || EVERY_MS);
  timer.unref();
  return { lines: () => lines as readonly string[], stop: () => clearInterval(timer) };
}
export type Landings = ReturnType<typeof startLandings>;
