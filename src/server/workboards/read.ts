// Where the work boards' cards come from (see index.ts), each read only and none of them written to:
//
//  in progress  <root>/<project>/任务/<task>/交回.md whose first line is 状态：进行中, the folders the
//               managers keep (herdr-manager status reads the same). The card is the task folder's name.
//  the asks     <root>/老板回来要问.md, the main conversation's list of what to ask the boss: its numbered items.
//  live         the commit in the deploy record and the ones before it on the repository's main line.
//
// A folder or file that is a link is passed over, as herdr/deliverables.ts and boss-queue/decisions.ts do.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readFileSafe, realish } from '../herdr/deliverables.js';

export const expandRoot = (root: string) => realish(root.startsWith('~/') ? path.join(os.homedir(), root.slice(2)) : root);

export const HANDOFF = '交回.md';
export const BRIEF = '任务书.md';
export const ASKS_FILE = '老板回来要问.md';
const DOING = '进行中';

/** The folders in `dir`, when `dir` is a real folder and not a link to one. */
export async function folders(dir: string): Promise<string[]> {
  try {
    if (!(await lstat(dir)).isDirectory() || (await realpath(dir)) !== dir) return [];
    return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
  } catch {
    return [];
  }
}

/** When a task was started: its brief's birth, else its folder's. */
export async function startOf(dir: string): Promise<number> {
  for (const p of [path.join(dir, BRIEF), dir]) {
    try {
      const st = await lstat(p);
      return st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs;
    } catch {
      // try the folder
    }
  }
  return 0;
}

export interface Task {
  project: string;
  /** The task folder's name. */
  name: string;
  /** When it was started (ms since the epoch). */
  at: number;
}

/** The managers' tasks whose handoff says 进行中, in every root. */
export async function tasksInProgress(roots: readonly string[]): Promise<Task[]> {
  const out: Task[] = [];
  for (const root of roots) {
    for (const project of await folders(root)) {
      const tasks = path.join(root, project, '任务');
      for (const name of await folders(tasks)) {
        const dir = path.join(tasks, name);
        const head = await readFileSafe(path.join(dir, HANDOFF), 1024);
        if (typeof head === 'string') continue;
        const first = head.text.split(/\r?\n/).find((l) => l.trim()) ?? '';
        if (/^﻿?\s*状态\s*[：:]\s*(\S+)/.exec(first)?.[1] !== DOING) continue;
        out.push({ project: project.normalize('NFC'), name: name.normalize('NFC'), at: await startOf(dir) });
      }
    }
  }
  return out;
}

/** What an item of the boss's list asks, in a line: without what it says in brackets (a time there has a colon of its own), up to its first colon or full stop. */
export function askTitle(item: string): string {
  const bare = item.replace(/[*`_]/g, '').replace(/（[^）]*）|\([^)]*\)/g, '');
  return bare.split(/[：:。]/)[0].replace(/\s+/g, ' ').trim();
}

/** The numbered items of the boss's list that are still to ask: the first numbered run, less any struck through or marked asked. */
export function parseAsks(text: string): string[] {
  const out: string[] = [];
  let started = false;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*\d+[.、)）]\s*(.+)$/.exec(line);
    if (m) {
      started = true;
      if (/~~|已问/.test(m[1])) continue;
      const title = askTitle(m[1]);
      if (title) out.push(title);
    } else if (started && line.trim() && !/^\s/.test(line)) break;
  }
  return out;
}

export interface Asks {
  items: string[];
  /** When the list was last written. */
  at: number;
}

/** The boss's list in the first root that has one. */
export async function readAsks(roots: readonly string[]): Promise<Asks> {
  for (const root of roots) {
    const file = path.join(root, ASKS_FILE);
    const got = await readFileSafe(file, 64 * 1024);
    if (typeof got === 'string') continue;
    const at = await lstat(file).then((s) => s.mtimeMs).catch(() => 0);
    return { items: parseAsks(got.text), at };
  }
  return { items: [], at: 0 };
}

export interface Deploy {
  sha: string;
  subject: string;
  /** When it went live: the record's time for the deployed commit, the commit's own for those before it. */
  at: number;
}

export function git(repo: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', ['-C', repo, ...args], { timeout: 5000, maxBuffer: 1 << 20, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (err, out) => resolve(err ? '' : out));
  });
}

/** The deployed commit and the `n - 1` before it on the main line, newest first. Nothing when there is no record or it names no commit. */
export async function readDeploys(record: string, repo: string, n: number): Promise<Deploy[]> {
  const got = await readFileSafe(record, 256);
  if (typeof got === 'string') return [];
  const sha = got.text.trim();
  if (!/^[0-9a-f]{7,40}$/.test(sha)) return [];
  const at = await lstat(record).then((s) => s.mtimeMs).catch(() => 0);
  const out = await git(repo, ['log', '--first-parent', `-n${n}`, '--format=%H%x1f%ct%x1f%s', sha, '--']);
  return out.split('\n').flatMap((line, i) => {
    const [h, ct, subject] = line.split('\x1f');
    if (!h || subject === undefined) return [];
    return [{ sha: h, subject, at: i === 0 && at ? Math.max(at, Number(ct) * 1000) : Number(ct) * 1000 }];
  });
}

/** A short, stable key for a line of text. */
export const keyOf = (prefix: string, text: string) => `${prefix}-${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;
