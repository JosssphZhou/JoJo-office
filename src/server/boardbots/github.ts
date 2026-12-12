// A project's open pull requests and issues, read from GitHub's REST API with `gh api` (read only: every
// call is a GET). Each list is kept for five minutes (cache.ts); when GitHub limits the office, the last
// list is shown with its age.
import { execFile } from 'node:child_process';
import { githubUrl, type BotChecks, type BotIssue, type BotPull } from '../../shared/boardbots.js';
import { SourceError } from './cache.js';

/** Runs `gh` with these arguments and resolves with what it printed; rejects with what it said. */
export type Gh = (args: string[]) => Promise<string>;

const MAX_PULLS = 30;
const MAX_ISSUES = 50;
const CHECK_BATCH = 6;

export const runGh: Gh = (args) =>
  new Promise((resolve, reject) => {
    execFile(process.env.AGENT_OFFICE_GH || 'gh', args, { timeout: 30_000, maxBuffer: 16 << 20, env: { ...process.env, GH_PROMPT_DISABLED: '1' } }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const e = err as NodeJS.ErrnoException;
      reject(Object.assign(new Error((stderr || e.message || '').slice(0, 300)), { code: e.code }));
    });
  });

/** What kind of failure `gh` reported. */
export function classify(err: unknown): SourceError {
  if (err instanceof SourceError) return err;
  const e = err as { code?: string; message?: string };
  const said = e?.message ?? '';
  if (e?.code === 'ENOENT') return new SourceError('no-gh');
  if (/rate limit|secondary|HTTP 429|abuse/i.test(said)) return new SourceError('rate-limit');
  if (/auth login|not logged in|authentication|bad credentials|HTTP 401/i.test(said)) return new SourceError('signed-out');
  return new SourceError('failed');
}

const REPO = /^[\w.-]+\/[\w.-]+$/;
const SHA = /^[0-9a-f]{40}$/;

async function json(gh: Gh, path: string): Promise<any> {
  try {
    return JSON.parse(await gh(['api', path]));
  } catch (err) {
    throw classify(err);
  }
}

const BAD = new Set(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure', 'stale']);

/** Whether the checks of one commit pass, from its check runs and its older-style statuses. */
export function rollup(runs: { status?: string; conclusion?: string | null }[], status: { state?: string; total_count?: number } | undefined): BotChecks {
  const old = (status?.total_count ?? 0) > 0 ? status?.state : undefined;
  if (runs.some((r) => r.status === 'completed' && r.conclusion && BAD.has(r.conclusion)) || old === 'failure' || old === 'error') return 'fail';
  if (runs.some((r) => r.status !== 'completed') || old === 'pending') return 'pending';
  return runs.length || old ? 'pass' : 'none';
}

async function checksOf(gh: Gh, repo: string, sha: string): Promise<BotChecks> {
  if (!SHA.test(sha)) return 'none';
  try {
    const [runs, status] = await Promise.all([json(gh, `repos/${repo}/commits/${sha}/check-runs?per_page=100`), json(gh, `repos/${repo}/commits/${sha}/status`)]);
    return rollup(Array.isArray(runs?.check_runs) ? runs.check_runs : [], status);
  } catch (err) {
    // Being limited stops the whole read (the list is then shown as it was); one commit it can't read has no checks.
    if (err instanceof SourceError && err.kind === 'rate-limit') throw err;
    return 'none';
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');

export async function loadPulls(gh: Gh, repo: string): Promise<BotPull[]> {
  if (!REPO.test(repo)) throw new SourceError('failed');
  const list = await json(gh, `repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=${MAX_PULLS}`);
  if (!Array.isArray(list)) throw new SourceError('failed');
  const rows: BotPull[] = list.map((p: any) => ({
    number: Number(p?.number) || 0,
    title: text(p?.title),
    author: text(p?.user?.login),
    branch: text(p?.head?.ref),
    draft: p?.draft === true,
    checks: 'none' as BotChecks,
    updatedAt: text(p?.updated_at),
    url: githubUrl(repo, `pull/${Number(p?.number) || 0}`),
  }));
  for (let i = 0; i < rows.length; i += CHECK_BATCH) {
    const batch = rows.slice(i, i + CHECK_BATCH);
    const sums = await Promise.all(batch.map((_, j) => checksOf(gh, repo, text(list[i + j]?.head?.sha))));
    batch.forEach((r, j) => (r.checks = sums[j]));
  }
  return rows.filter((r) => r.number > 0);
}

export async function loadIssues(gh: Gh, repo: string): Promise<BotIssue[]> {
  if (!REPO.test(repo)) throw new SourceError('failed');
  const list = await json(gh, `repos/${repo}/issues?state=open&sort=updated&direction=desc&per_page=${MAX_ISSUES}`);
  if (!Array.isArray(list)) throw new SourceError('failed');
  return list
    .filter((i: any) => i && !i.pull_request && Number(i.number) > 0)
    .map((i: any) => ({
      id: `#${Number(i.number)}`,
      title: text(i.title),
      url: githubUrl(repo, `issues/${Number(i.number)}`),
      updatedAt: text(i.updated_at),
      author: text(i.user?.login),
      labels: Array.isArray(i.labels) ? i.labels.slice(0, 3).map((l: any) => text(l?.name)).filter(Boolean) : [],
    }));
}
