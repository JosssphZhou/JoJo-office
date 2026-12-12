// The staff card's side of the server: what its card shows, bringing his pane to the front, and
// typing the boss's reply into it. All of it goes through herdr's own commands (see commands.ts).

import type { StaffCard } from '../../shared/protocol.js';
import { enterCommand, focusCommand, stateCommand, tailCommand, typeCommand } from './commands.js';

/** How the desk talks to herdr. */
export interface DeskHost {
  /** Runs a herdr command and returns what it printed ('' when it fails): for reading. */
  read(args: string[]): Promise<string>;
  /** Runs a herdr command that changes something, and says whether it worked. */
  act(args: string[]): Promise<{ ok: boolean; out: string }>;
  sleep?(ms: number): Promise<void>;
}

const CARD_LINES = 14;
const LINE_CHARS = 240;
/** The longest reply that is sent. */
export const MAX_REPLY = 500;
/** How many more times Return is pressed when the agent's state hasn't moved, and how long to wait before looking. */
const SETTLE_TRIES = 2;
const SETTLE_MS = 900;

/** A reply as it is typed: on one line, without control characters, cut to `max` characters. Empty when there's nothing to send. */
export function cleanReply(text: unknown, max = MAX_REPLY): string {
  if (typeof text !== 'string') return '';
  return [...text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('');
}

/** The last lines of a pane, blank ones dropped. */
export function cardLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim())
    .slice(-CARD_LINES)
    .map((l) => (l.length > LINE_CHARS ? `${l.slice(0, LINE_CHARS)}…` : l));
}

export async function readCard(host: DeskHost, who: { workerId: string; paneId: string; origName: string; workspace: string }): Promise<StaffCard> {
  const text = await host.read(tailCommand(who.paneId, 60));
  return { workerId: who.workerId, origName: who.origName, workspace: who.workspace, lines: cardLines(text) };
}

export async function jump(host: DeskHost, paneId: string): Promise<{ ok: boolean; error?: string }> {
  const r = await host.act(focusCommand(paneId));
  return r.ok ? { ok: true } : { ok: false, error: '没能切到这个窗格，它可能已经关了。' };
}

const sleepFor = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The agent's state as one string that changes when anything about it does, or '' when it can't be read. */
async function stateOf(host: DeskHost, paneId: string): Promise<string> {
  const out = await host.read(stateCommand(paneId));
  try {
    const a = JSON.parse(out)?.result?.agent;
    return a ? `${a.agent_status}/${a.state_change_seq}` : '';
  } catch {
    return '';
  }
}

/**
 * Types `text` (cut to `max` characters) into the pane and presses Return. A terminal agent sometimes leaves what was typed
 * sitting in its input box when Return comes right after, so it then looks at the agent's state: if
 * it hasn't moved, Return is pressed again (twice more at most).
 */
export async function reply(host: DeskHost, paneId: string, text: string, max = MAX_REPLY): Promise<{ ok: boolean; error?: string; pressed: number; confirmed: boolean }> {
  const clean = cleanReply(text, max);
  if (!clean) return { ok: false, error: '没有内容可发。', pressed: 0, confirmed: false };
  const sleep = host.sleep ?? sleepFor;
  const before = await stateOf(host, paneId);
  if ((await host.act(typeCommand(paneId, clean))).ok === false) return { ok: false, error: '没能把话发进这个窗格，它可能已经关了。', pressed: 0, confirmed: false };
  // Typed text is taken a moment before the key that follows it, or it is only pasted in.
  await sleep(150);
  let pressed = 0;
  for (let i = 0; i <= SETTLE_TRIES; i++) {
    if (!(await host.act(enterCommand(paneId))).ok) return { ok: false, error: '话已发进窗格，但回车没按成。', pressed, confirmed: false };
    pressed++;
    await sleep(SETTLE_MS);
    const now = await stateOf(host, paneId);
    // Stop on unreadable state: delivery is unconfirmed and another Return could answer something else.
    if (!before || !now) return { ok: true, pressed, confirmed: false };
    if (now !== before) return { ok: true, pressed, confirmed: true };
    // Return goes again only if what was typed is still sitting in the pane: an agent that has taken
    // it (a menu that acted on it, say) must not get a Return it didn't ask for.
    if (!(await host.read(tailCommand(paneId, 8))).includes(clean.slice(0, 24))) return { ok: true, pressed, confirmed: false };
  }
  return { ok: true, pressed, confirmed: false };
}
