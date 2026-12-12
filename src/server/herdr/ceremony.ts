// Merges and red tests, for the office to celebrate or frown at (see shared/protocol/celebrations.ts).
//
// Merges: every minute `gh pr list --state merged` is asked of each repo that has agents working in it (the
// `github` lines of the project table AGENT_OFFICE_PROJECTS_TOML names). The first answer from a repo is only
// remembered, so starting the office doesn't replay old merges; a pull request that shows up after that is
// announced to every browser, with the agent whose folder or name fits its branch, if exactly one does.
//
// Tests: each time an agent's pane is read, its last lines are checked for a test summary (testresult.ts). A
// change is sent at once, and a red one is sent again every few seconds, so a page opened later sees it too.

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { ServerMsg } from '../../shared/protocol.js';
import { bannerTitle, freshMerges, githubRepos, matchWorker, parseMergedPrs, type MatchWorker, type MergedPr } from './mergematch.js';
import { testVerdict } from './testresult.js';

const MERGE_POLL_MS = 60_000;
const RESEND_MS = 10_000;

export interface Ceremony {
  /** An agent is in the office (called on every poll; the latest name and folder win). */
  track(id: string, who: { name: string; cwd?: string }): void;
  /** Its pane is gone. */
  forget(id: string): void;
  /** Its pane was just read. */
  screen(id: string, text: string): void;
  /** The latest answer about a repo's merged pull requests, and when it was read (ms since the epoch); undefined before the first one. Employees' desks use it (herdr/pr-desk.ts). */
  merged(repo: string): { list: MergedPr[]; readAt: number } | undefined;
  /** The agents in the office, as merges are matched to them by branch. The honor wall uses it too (herdr/honor-wall.ts). */
  workers(): MatchWorker[];
  stop(): void;
}

export interface CeremonyOptions {
  /** Runs `gh` with these arguments and returns what it printed ('' for any failure). */
  gh?: (args: string[]) => Promise<string>;
  repos?: string[];
  mergePollMs?: number;
  resendMs?: number;
}

/**
 * The repos to watch: `AGENT_OFFICE_MERGE_REPOS` (comma-separated `owner/name`), plus the `github` lines of the project
 * table `AGENT_OFFICE_PROJECTS_TOML` names. With neither set nothing is watched and no merge is announced.
 */
export function watchedRepos(env = process.env): string[] {
  const listed = (env.AGENT_OFFICE_MERGE_REPOS ?? '').split(',').map((r) => r.trim()).filter(Boolean);
  let toml = '';
  if (env.AGENT_OFFICE_PROJECTS_TOML) {
    try {
      toml = readFileSync(env.AGENT_OFFICE_PROJECTS_TOML, 'utf8');
    } catch {
      // no project table there
    }
  }
  return [...new Set([...listed, ...githubRepos(toml)])];
}

/** Runs `gh` (AGENT_OFFICE_GH, if set) with these arguments: what it printed, or '' for any failure. */
export function runGh(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(process.env.AGENT_OFFICE_GH || 'gh', args, { timeout: 30_000, maxBuffer: 4 << 20 }, (err, stdout) => resolve(err ? '' : stdout));
  });
}

export function startCeremony(ctx: { broadcast(msg: ServerMsg): void }, options: CeremonyOptions = {}): Ceremony {
  const gh = options.gh ?? runGh;
  const repos = options.repos ?? watchedRepos();
  const who = new Map<string, MatchWorker>();
  const tests = new Map<string, { state: 'failed' | 'passed'; summary: string; sentAt: number }>();
  const seen = new Map<string, Set<number>>();
  const lastMerged = new Map<string, { list: MergedPr[]; readAt: number }>();
  let stopped = false;

  const sendTests = (workerId: string) => {
    const t = tests.get(workerId);
    if (!t) return;
    t.sentAt = Date.now();
    ctx.broadcast({ t: 'tests.state', workerId, state: t.state, summary: t.summary });
  };

  async function pollMerges() {
    for (const repo of repos) {
      const out = await gh(['pr', 'list', '-R', repo, '--state', 'merged', '--limit', '10', '--json', 'number,title,headRefName,mergedAt,url']);
      // A failed run prints nothing, and is not an answer: "no merges" is `[]`.
      const list = parseMergedPrs(out);
      if (stopped || !list) continue;
      lastMerged.set(repo, { list, readAt: Date.now() });
      const known = seen.get(repo);
      if (!known) {
        // The first answer is history.
        seen.set(repo, new Set(list.map((p) => p.number)));
        continue;
      }
      for (const pr of freshMerges(known, list)) {
        known.add(pr.number);
        ctx.broadcast({
          t: 'merge.celebrate',
          repo,
          number: pr.number,
          title: bannerTitle(pr.title),
          branch: pr.headRefName,
          url: pr.url,
          workerId: matchWorker(pr.headRefName, repo, [...who.values()]),
          mergedAt: Date.parse(pr.mergedAt) || Date.now(),
        });
      }
    }
  }

  let polling = false;
  const poll = () => {
    if (polling || stopped) return;
    polling = true;
    pollMerges().catch(() => {}).finally(() => (polling = false));
  };
  const mergeTimer = setInterval(poll, options.mergePollMs ?? (Number(process.env.AGENT_OFFICE_MERGE_POLL_MS) || MERGE_POLL_MS));
  const resendTimer = setInterval(() => {
    for (const [id, t] of tests) if (t.state === 'failed' && Date.now() - t.sentAt >= (options.resendMs ?? RESEND_MS) - 500) sendTests(id);
  }, 2000);
  mergeTimer.unref();
  resendTimer.unref();
  poll();

  return {
    track: (id, w) => void who.set(id, { id, name: w.name, cwd: w.cwd }),
    merged: (repo) => lastMerged.get(repo),
    workers: () => [...who.values()],
    forget(id) {
      who.delete(id);
      tests.delete(id);
    },
    screen(id, text) {
      const v = testVerdict(text);
      if (!v) return;
      const had = tests.get(id);
      if (had && had.state === v.state && had.summary === v.summary) return;
      // Passing again after passing says nothing new; the first pass after a red one is what clears the smoke.
      if (!had && v.state === 'passed') {
        tests.set(id, { ...v, sentAt: Date.now() });
        return;
      }
      tests.set(id, { ...v, sentAt: 0 });
      sendTests(id);
    },
    stop() {
      stopped = true;
      clearInterval(mergeTimer);
      clearInterval(resendTimer);
    },
  };
}
