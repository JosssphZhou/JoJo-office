// What the three board robots show in a herdr floor (server/boardbots/, client/features/boardbots/):
// the project's open pull requests, its open work items, and the tasks being dispatched to its employees.
// Read-only. Pure types and code both sides use.
import type { TaskStage } from './protocol.js';

export type BotKind = 'pulls' | 'issues' | 'queue';
export const BOT_KINDS: readonly BotKind[] = ['pulls', 'issues', 'queue'];
export const isBotKind = (v: unknown): v is BotKind => BOT_KINDS.includes(v as BotKind);

/** Why a robot is not connected to anything: the page says it in words. */
export type NotConnected = 'no-repo' | 'no-gh' | 'gh-signed-out' | 'no-dispatch' | 'no-herdr';

/** Whether the last attempt at the source failed, and how. */
export type ReadError = 'rate-limit' | 'failed';

export type BotChecks = 'pass' | 'fail' | 'pending' | 'none';

export interface BotPull {
  number: number;
  title: string;
  author: string;
  branch: string;
  draft: boolean;
  /** Whether the checks on the pull request's last commit pass. */
  checks: BotChecks;
  /** ISO time. */
  updatedAt: string;
  url: string;
}

export interface BotIssue {
  /** `#12` on GitHub, `JOS-34` in Linear. */
  id: string;
  title: string;
  url: string;
  updatedAt: string;
  /** Linear: the issue is in progress. */
  doing?: boolean;
  /** Linear: it has the today label. */
  today?: boolean;
  /** GitHub: who opened it. */
  author?: string;
  /** GitHub: the first few label names. */
  labels?: string[];
}

export interface BotTask {
  /** The employee it was dispatched to, for opening his staff card. */
  workerId: string;
  worker: string;
  /** The task's folder name. */
  name: string;
  stage: TaskStage;
  /** When the task was registered (ms since the epoch); 0 when the dispatcher did not say. */
  startedAt: number;
}

/** What a robot's list is made of: where it came from, how fresh it is, and the rows. */
export interface BotBoard<Row> {
  /** `ok` has rows (maybe none), `unconnected` has no source to read, `failed` could not be read and has nothing older to show. */
  state: 'ok' | 'unconnected' | 'failed';
  why?: NotConnected;
  source?: 'github' | 'linear' | 'dispatch';
  /** `owner/name` on GitHub, the project's name in Linear. */
  from?: string;
  /** The web page of the whole list. */
  page?: string;
  rows: Row[];
  /** When the rows were read from the source (ms since the epoch); 0 when they never were. */
  readAt: number;
  /** The last attempt failed: the rows are from `readAt`. */
  stale?: boolean;
  error?: ReadError;
}

export type BotAnswer = BotBoard<BotPull> | BotBoard<BotIssue> | BotBoard<BotTask>;

export const unconnected = (why: NotConnected): BotBoard<never> => ({ state: 'unconnected', why, rows: [], readAt: 0 });

/** `owner/name` in a GitHub remote's address, or undefined for anything else. */
export function githubRepoOf(remote: string): string | undefined {
  const m = remote.trim().match(/^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https?:\/\/(?:[^/@\s]+@)?github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

/** A GitHub page the page may open: nothing else is ever passed on to `window.open`. */
export const githubUrl = (repo: string, path: string) => `https://github.com/${repo}/${path}`;

const STAGE_ORDER: Record<TaskStage, number> = { working: 0, blocked: 1, returned: 2, merged: 3 };

/** Tasks in the order a person wants them: what is still being worked on first, then the newest. */
export function sortTasks(tasks: readonly BotTask[]): BotTask[] {
  return [...tasks].sort((a, b) => STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] || b.startedAt - a.startedAt || a.name.localeCompare(b.name));
}
