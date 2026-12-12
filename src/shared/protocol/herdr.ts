import type { DispatchJudgement, DispatchJudgementSummary } from '../dispatch-judgement.js';
// The herdr source (server/herdr.ts): what it tells the office beyond the workers themselves.
// The contract is written up in docs/herdr-接入约定.md.

/** The name reserved for the recognized main herdr pane. The page shows it in its own language (client/shared/main-pane.ts). */
export const MAIN_PANE_NAME = '主对话';

/**
 * A task was just sent to an agent: the dispatcher machine spins. It comes from a `dispatch` line in the
 * events log (AGENT_OFFICE_DISPATCH_EVENTS) or from a new entry in the dispatch book
 * (AGENT_OFFICE_DISPATCH_BOOK); one task seen in both spins once.
 */
export interface TaskDispatch {
  /** The agent it went to, by its herdr name. */
  target: string;
  /** The model it runs on, e.g. "gpt-6.1-sol"; the CLI's name ("claude") when no model is known yet. */
  model: string;
  /** What the task is about: the task's name when the book has it, else a line of the dispatch log. */
  task: string;
  /** When it was sent (ms since the epoch). */
  ts: number;
  /** Which CLI runs it ("codex-cli", "claude"…), when known. */
  executor?: string;
  /** The project it belongs to, by the name of its floor, when known. */
  project?: string;
  /** The dispatch's run id, when the log or the book has one. */
  runId?: string;
  /** What a later `task.stage` names it by. */
  key?: string;
}

/**
 * Where a registered task stands, from its handoff file's first line (`状态：已交回`). A task that
 * has no handoff yet is 'working', whatever its pane says: a finished turn is not a delivered task.
 */
export type TaskStage = 'working' | 'blocked' | 'returned' | 'merged';

/** The files a staff card can open: the task brief, and the handoff the executor wrote back. */
export type StaffDoc = 'task' | 'handoff';

/**
 * What the staff card knows about an employee beyond his pane. Every field is optional: one that
 * can't be read is left out and the card says 未上报, never a guess from his name or agent.
 */
export interface StaffDetails {
  /** The decision explicitly associated with this registration and ten recent building decisions. */
  dispatchJudgement?: DispatchJudgement;
  recentDispatchJudgements?: DispatchJudgementSummary[];
  /** The model his own session says it runs on (read from the session's log), and its reasoning effort. */
  actualModel?: string;
  actualEffort?: string;
  /** The model and effort the task was dispatched with (azir's dispatch log). Not proof of what runs now. */
  requestedModel?: string;
  requestedEffort?: string;
  /** Which CLI runs it, as the dispatch says ("codex-cli", "claude"). */
  executor?: string;
  stage?: TaskStage;
  /** The registered task: its folder's name, a token that names the registration for `GET /staff/doc`, whether a handoff file is there yet, and when it was registered (ms since the epoch, when the dispatcher said). */
  task?: { name: string; token: string; handoff: boolean; startedAt?: number };
}

/** What `GET /staff/doc` answers: the file's text (cut to a limit), or why not. */
export type StaffDocReply = { text: string; truncated?: boolean } | { error: 'missing' | 'unavailable' | 'stale' };

/** What a staff card (the card a click on an employee opens) shows: filled in by the server on 'desk.card'. */
export interface StaffCard {
  workerId: string;
  /** The English agent name as herdr has it (empty for the unnamed main conversation). */
  origName: string;
  /** The original task workspace, independently of its project floor. */
  workspace: string;
  /** The tab label from herdr, when available. */
  tab?: string;
  /** The last lines of its pane, oldest first, blank lines left out. */
  lines: string[];
}

/** The staff card's three requests. The office writes to herdr in just these two ways: focus a pane, and type what the boss wrote into it. */
export type HerdrClientMsg =
  | { t: 'desk.card'; workerId: string }
  | { t: 'desk.jump'; workerId: string }
  | { t: 'desk.reply'; workerId: string; text: string };

export type HerdrServerMsg =
  | ({ t: 'task.dispatch' } & TaskDispatch)
  /** A registered task was handed back or merged (the stages of `TaskStage`): the dispatcher machine pays out. */
  | { t: 'task.stage'; key: string; target: string; task: string; stage: 'returned' | 'merged' }
  /** Whether the dispatcher machine has anything to read (a log or a book); sent when it changes and now and then, so a page that opens late hears it. */
  | { t: 'dispatcher.state'; connected: boolean }
  | ({ t: 'desk.card' } & StaffCard)
  /** What the boss just typed into `workerId`'s pane: shown over its head for a few seconds. */
  | { t: 'desk.said'; workerId: string; text: string }
  /** How a jump or a reply went; `ok: false` carries the reason in Chinese for a toast. */
  | { t: 'desk.result'; what: 'jump' | 'reply'; workerId: string; ok: boolean; error?: string };
