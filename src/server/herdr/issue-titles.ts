// Panes a pipeline or an engineering manager opens for one issue are named after it: `s1239-dev-codex`,
// `s1266-review1-codex`, `s900-t729-verdict-sol`. Their head label is the issue's Chinese title, shortened by the
// namer, with its task role retained for the focused card. This module never changes seats.
//
// A title is read once: from the pipeline's own state file (`herdr-pipeline-<key>.json` in the pipeline's state
// folder, for issues the pipeline holds), else `gh issue view` on the floor's GitHub repository. Lookups never
// hold up a poll: the first sighting starts one and a later poll picks the result up from the cache.

import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { WorkerDuty } from '../../shared/protocol.js';
import { chineseLabel } from './head-name.js';

export interface PipelinePane {
  issue: number;
  /** What the pane does on the issue; none when the name doesn't say. */
  duty?: WorkerDuty;
}

/** The issue and duty in a pipeline-style agent name, or undefined for any other name. */
export function pipelinePane(name: string | undefined): PipelinePane | undefined {
  const m = /^s(\d+)(?:-t(\d+))?-([a-z0-9-]+)$/.exec(name ?? '');
  if (!m) return;
  const issue = Number(m[2] ?? m[1]);
  const [first = '', ...rest] = m[3].split('-');
  const role = first.replace(/\d+$/, '');
  const duty: WorkerDuty | undefined =
    role === 'rework' || role === 'rw' || /^r\d+$/.test(first) ? 'rework'
      : ['review', 'qa', 'compare', 'verdict', 'risk', 'final'].includes(role) ? 'review'
        : role === 'dev' || role === 'build' || rest.includes('build') ? 'dev'
          : undefined;
  return { issue, duty };
}

/** The kind of change ahead of a title ("修复：", "P1：") is not what the issue is about. */
export const issueTopic = (title: string): string => title.replace(/^(?:(?:P\d|修复|新增|整理|重构|规格|功能|缺陷)\s*[：:]\s*)+/u, '').trim();

/** Reads one issue's title from GitHub: empty when it can't. */
export type ReadIssue = (repo: string, issue: number) => Promise<string>;

export const ghIssueTitle: ReadIssue = (repo, issue) =>
  new Promise(resolve => {
    execFile(process.env.AGENT_OFFICE_GH || 'gh', ['issue', 'view', String(issue), '--repo', repo, '--json', 'title', '-q', '.title'],
      { timeout: 20_000, maxBuffer: 1 << 16, env: { ...process.env, GH_PROMPT_DISABLED: '1' } },
      (err, out) => resolve(err ? '' : out.trim()));
  });

/** An issue's title in a pipeline state file: a spec's own, or one of its tasks'. */
export function pipelineTitle(stateDir: string, key: string, issue: number): string | undefined {
  if (!/^[\w.-]+$/.test(key)) return;
  try {
    const specs = JSON.parse(readFileSync(path.join(stateDir, `herdr-pipeline-${key}.json`), 'utf8'))?.specs ?? {};
    for (const s of Object.values<any>(specs)) {
      if (s?.spec_issue === issue && typeof s.title === 'string') return s.title;
      for (const t of s?.tasks ?? []) if (t?.issue === issue && typeof t.title === 'string') return t.title;
    }
  } catch { /* no state file for this repository */ }
}

const RETRY_MS = 10 * 60_000;

export interface IssueTitlesOptions {
  /** Where titles are kept between runs. */
  file?: string;
  /** The pipeline's state folder; none goes straight to GitHub. */
  stateDir?: string;
  read?: ReadIssue;
  now?: () => number;
}

export class IssueTitles {
  private readonly titles = new Map<string, string>();
  private readonly busy = new Set<string>();
  private readonly retryAt = new Map<string, number>();
  private readonly read: ReadIssue;
  private readonly now: () => number;

  constructor(private readonly o: IssueTitlesOptions = {}) {
    this.read = o.read ?? ghIssueTitle;
    this.now = o.now ?? Date.now;
    try {
      for (const [k, v] of Object.entries(JSON.parse(readFileSync(o.file ?? '', 'utf8')))) if (typeof v === 'string' && v) this.titles.set(k, v);
    } catch { /* none yet */ }
  }

  /** The issue's title; undefined while it is being read, null when it couldn't be (it is tried again later). */
  title(repo: string | undefined, pipelineKey: string | undefined, issue: number): string | null | undefined {
    if (!repo) return null;
    const key = `${repo}#${issue}`;
    const known = this.titles.get(key);
    if (known) return known;
    if (this.busy.has(key)) return undefined;
    if (this.now() < (this.retryAt.get(key) ?? 0)) return null;
    const local = this.o.stateDir && pipelineKey ? pipelineTitle(this.o.stateDir, pipelineKey, issue) : undefined;
    if (local) return this.keep(key, local);
    this.busy.add(key);
    void this.read(repo, issue).catch(() => '').then(title => {
      this.busy.delete(key);
      if (title) this.keep(key, title);
      else this.retryAt.set(key, this.now() + RETRY_MS);
    });
    return undefined;
  }

  /** Waits until every read set going so far is done (for tests). */
  async idle(): Promise<void> {
    while (this.busy.size) await new Promise(r => setTimeout(r, 5));
  }

  private keep(key: string, title: string): string {
    this.titles.set(key, title);
    this.retryAt.delete(key);
    if (this.o.file) {
      try {
        mkdirSync(path.dirname(this.o.file), { recursive: true });
        writeFileSync(this.o.file, JSON.stringify(Object.fromEntries(this.titles)), { mode: 0o600 });
      } catch { /* the cache is only a convenience */ }
    }
    return title;
  }
}

/** What a pane's name says about the issue it is on, for its head label and focused role. */
export interface IssueSight {
  duty?: WorkerDuty;
  /** Panes of one issue share this grouping key; seating is unchanged. */
  group?: string;
  /** The issue's Chinese title, for the namer to shorten. */
  label?: string;
  /** The namer's key: one name per issue, whichever of its panes asks. */
  key?: string;
  /** Its title is being read: no name is made from the pane meanwhile, so it doesn't change once the title is in. */
  pending: boolean;
}

export function issueSight(titles: IssueTitles, name: string | undefined, floor: { github?: string; pipeline?: string } | undefined): IssueSight {
  const pane = pipelinePane(name);
  if (!pane) return { pending: false };
  const title = titles.title(floor?.github, floor?.pipeline, pane.issue);
  const label = title ? chineseLabel(issueTopic(title)) : undefined;
  return { duty: pane.duty, group: String(pane.issue), label, key: label ? `issue:${floor?.github}#${pane.issue}` : undefined, pending: title === undefined };
}
