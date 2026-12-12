// The counselor in the lobby (shared/counselor.ts): a Claude pane in herdr the boss talks with through a
// dialog box. What he says goes in as a prompt to the pane whose agent is AGENT_OFFICE_COUNSELOR_AGENT;
// what she says comes back from her session's transcript in AGENT_OFFICE_COUNSELOR_TRANSCRIPTS, never
// from her screen. The boss opening her pane in herdr sees the same conversation.
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { cleanCounselorText, counselorLength, COUNSELOR_WAIT_MS, MAX_COUNSELOR_TEXT, type CounselorSaid, type CounselorSent } from '../../shared/counselor.js';
import { herdrBin } from '../herdr/bin.js';
import { enterCommand, promptCommand, stateCommand, tailCommand } from '../herdr/commands.js';
import type { DeskHost } from '../herdr/desk.js';
import type { Ctx } from '../office/context.js';
import { expandHome, lastTurn, tailLines, transcriptFile, type LastTurn } from './transcript.js';

export interface CounselorOptions {
  /** Her pane's agent name in herdr. */
  agent?: string;
  /** The folder her Claude session writes its transcripts to. */
  transcripts?: string;
  host?: DeskHost;
  /** How often the transcript is looked at while a request waits (ms). */
  pollMs?: number;
  /** How long a request waits for something new (ms). */
  waitMs?: number;
}

/** How long the pane's session id from `herdr agent list` is kept (ms). */
const SESSION_MS = 10_000;
/** How many requests may wait at once; more are answered straight away. */
const MAX_WAITING = 8;
/** How many more times Return is pressed when the prompt is still sitting in her input box, and how long to wait before looking. */
const SETTLE_TRIES = 2;
const SETTLE_MS = 900;

type Agent = { name?: unknown; pane_id?: unknown; agent_status?: unknown; agent_session?: { value?: unknown } };

const defaultHost: DeskHost = {
  read: (args) => new Promise((resolve) => execFile(herdrBin(), args, { timeout: 5000, maxBuffer: 8 << 20 }, (err, stdout) => resolve(err ? '' : stdout))),
  act: (args) => new Promise((resolve) => execFile(herdrBin(), args, { timeout: 8000, maxBuffer: 1 << 20 }, (err, stdout) => resolve({ ok: !err, out: stdout }))),
};

const sleepFor = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** What the page passes back as `after`: changes whenever her words, the last prompt or her thinking do. */
const keyOf = (t: LastTurn | null) => (t ? `${t.id}:${t.thinking ? 1 : 0}:${counselorLength(t.asked)}:${t.asked.slice(0, 16)}` : '');

export class Counselor {
  private readonly agent: string;
  private readonly dir: string;
  private readonly host: DeskHost;
  private readonly pollMs: number;
  private readonly waitMs: number;
  private sending = false;
  private waiting = 0;
  private session = { id: undefined as string | undefined, at: -Infinity };
  private read = { stamp: '', turn: null as LastTurn | null };

  constructor(options: CounselorOptions) {
    this.agent = options.agent?.trim() ?? '';
    this.dir = options.transcripts?.trim() ? expandHome(options.transcripts.trim()) : '';
    this.host = options.host ?? defaultHost;
    this.pollMs = options.pollMs ?? 500;
    this.waitMs = options.waitMs ?? COUNSELOR_WAIT_MS;
  }

  /** Whether she can be talked to at all: her agent and her transcripts are both named. */
  get configured(): boolean {
    return !!this.agent && !!this.dir;
  }

  private async agents(): Promise<Agent[] | null> {
    try {
      const list: unknown = JSON.parse(await this.host.read(['agent', 'list']))?.result?.agents;
      return Array.isArray(list) ? (list as Agent[]) : null;
    } catch {
      return null;
    }
  }

  private async mine(): Promise<Agent | undefined> {
    const found = (await this.agents())?.find((a) => a?.name === this.agent && typeof a.pane_id === 'string');
    const id = found?.agent_session?.value;
    this.session = { id: typeof id === 'string' ? id : undefined, at: Date.now() };
    return found;
  }

  /** Her state as one string that changes when anything about it does, or '' when it can't be read. */
  private async stateOf(pane: string): Promise<string> {
    try {
      const a = JSON.parse(await this.host.read(stateCommand(pane)))?.result?.agent;
      return a ? `${a.agent_status}/${a.state_change_seq}` : '';
    } catch {
      return '';
    }
  }

  /**
   * Gives her what the boss said: `herdr agent prompt` into her pane. Should it be left sitting in her
   * input box (her state hasn't moved, and the words are still on her screen), Return is pressed, twice
   * more at most, as a staff card's reply does (herdr/desk.ts).
   */
  async say(raw: unknown): Promise<CounselorSent> {
    const text = cleanCounselorText(raw);
    if (!text) return { ok: false, error: 'empty' };
    if (counselorLength(text) > MAX_COUNSELOR_TEXT) return { ok: false, error: 'long' };
    if (!this.configured) return { ok: false, error: 'unavailable' };
    if (this.sending) return { ok: false, error: 'busy' };
    this.sending = true;
    try {
      const me = await this.mine();
      if (!me) return { ok: false, error: 'away' };
      if (me.agent_status === 'blocked') return { ok: false, error: 'busy' };
      const pane = me.pane_id as string;
      const before = await this.stateOf(pane);
      if (!(await this.host.act(promptCommand(pane, text))).ok) return { ok: false, error: 'failed' };
      const sleep = this.host.sleep ?? sleepFor;
      for (let i = 0; i < SETTLE_TRIES; i++) {
        await sleep(SETTLE_MS);
        const now = await this.stateOf(pane);
        if (!before || !now || now !== before) break;
        if (!(await this.host.read(tailCommand(pane, 8))).includes(text.slice(0, 24))) break;
        if (!(await this.host.act(enterCommand(pane))).ok) break;
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'failed' };
    } finally {
      this.sending = false;
    }
  }

  /** Her last turn now, the transcript read again only when it has changed. */
  private async now(): Promise<LastTurn | null> {
    if (Date.now() - this.session.at >= SESSION_MS) await this.mine();
    const file = await transcriptFile(this.dir, this.session.id);
    if (!file) return (this.read = { stamp: '', turn: null }).turn;
    const st = await stat(file);
    const stamp = `${file}:${st.size}:${st.mtimeMs}`;
    if (stamp !== this.read.stamp) this.read = { stamp, turn: lastTurn(await tailLines(file)) };
    return this.read.turn;
  }

  /**
   * Her last turn, once it is different from `after` (the `key` the page saw last), or after waitMs
   * with it the same. Without `after`, straight away: what the dialog opens on.
   */
  async said(after: string | undefined, gone: AbortSignal): Promise<CounselorSaid> {
    if (!this.configured) return { ok: false, error: 'unavailable' };
    const answer = (t: LastTurn | null): CounselorSaid => ({ ok: true, key: keyOf(t), text: t?.text ?? '', asked: t?.asked ?? '', thinking: t?.thinking ?? false });
    try {
      let turn = await this.now();
      if (after === undefined || keyOf(turn) !== after || this.waiting >= MAX_WAITING) return answer(turn);
      this.waiting++;
      try {
        const until = Date.now() + this.waitMs;
        while (!gone.aborted && Date.now() < until && keyOf(turn) === after) {
          await sleepFor(this.pollMs);
          turn = await this.now();
        }
      } finally {
        this.waiting--;
      }
      return answer(turn);
    } catch {
      return { ok: false, error: 'failed' };
    }
  }
}

const counselors = new WeakMap<Ctx, Counselor>();

/** The office's counselor, made once from startup options or, by default, its environment. */
export function counselorOf(ctx: Ctx, options?: CounselorOptions): Counselor {
  let c = counselors.get(ctx);
  if (!c) counselors.set(ctx, (c = new Counselor(options ?? { agent: process.env.AGENT_OFFICE_COUNSELOR_AGENT, transcripts: process.env.AGENT_OFFICE_COUNSELOR_TRANSCRIPTS })));
  return c;
}
