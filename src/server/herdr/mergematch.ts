// Which agent merged a pull request? The pull request knows its branch; an agent knows its name and the folder
// it works in. A herdr worktree is usually named for its branch (`…/herdr-worktrees/agent-office/feat-herdr-server`),
// and a task's agent for the issue (`fix-1249-dev-codex`). Pure functions, no GitHub or herdr in here.

export interface MatchWorker {
  id: string;
  /** The agent's herdr name, if it has one. */
  name: string;
  /** Where its pane is working. */
  cwd?: string;
}

/** Branch words that say what kind of change it is, not which one. */
const GENERIC = new Set(['feat', 'fix', 'chore', 'docs', 'doc', 'refactor', 'test', 'tests', 'hotfix', 'the', 'and', 'for', 'new']);

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9一-鿿]+/).filter(Boolean);

/** The words of a branch that tell it apart: `feat/fireworks-timelapse` is fireworks and timelapse. */
export function branchWords(branch: string): string[] {
  return [...new Set(words(branch).filter((w) => !GENERIC.has(w) && (w.length >= 3 || /[一-鿿]/.test(w))))];
}

/** How well `worker` fits `branch`: 0 for not at all. The whole branch spelled out in its folder or name is the surest sign. */
export function matchScore(branch: string, repo: string, worker: MatchWorker): number {
  const slug = branch.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, '-').replace(/^-|-$/g, '');
  if (slug.length < 6) return 0;
  const folder = (worker.cwd ?? '').toLowerCase().replace(/[^a-z0-9一-鿿/]+/g, '-');
  const name = worker.name.toLowerCase();
  let score = 0;
  if (folder.split('/').includes(slug) || name.includes(slug)) score += 10;
  const mine = branchWords(branch);
  const theirs = new Set([...words(name), ...words(folder)]);
  const shared = mine.filter((w) => theirs.has(w));
  // An issue number (or two words) in common is a match; one ordinary word alone only if the branch has no more than that.
  const number = shared.find((w) => /^\d{3,}$/.test(w));
  if (number) score += 6;
  const ordinary = shared.filter((w) => !/^\d+$/.test(w));
  if (ordinary.length >= 2 || (ordinary.length === 1 && mine.filter((w) => !/^\d+$/.test(w)).length === 1 && ordinary[0].length >= 4)) score += 2 * ordinary.length;
  if (score && folder.includes((repo.split('/')[1] ?? '').toLowerCase())) score += 1;
  return score;
}

/** The one agent that fits the branch best, or undefined when none fits or two fit equally (then only the banner flies). */
export function matchWorker(branch: string, repo: string, workers: readonly MatchWorker[]): string | undefined {
  const scored = workers.map((w) => ({ id: w.id, score: matchScore(branch, repo, w) })).filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return undefined;
  return scored[0].id;
}

/** What the banner says after「合并：」: a pull request's title without its「新增：」kind and its `(#12)` number. */
export function bannerTitle(title: string): string {
  return title
    .replace(/\s*\(#\d+\)\s*$/, '')
    .replace(/^(?:新增|修复|整理|重构|合并|中文化|格式化|测试|文档|feat|fix|chore|docs|refactor)\s*[：:]\s*/i, '')
    .trim();
}

export interface MergedPr {
  number: number;
  title: string;
  headRefName: string;
  mergedAt: string;
  url: string;
}

/** The pull requests in a `gh pr list --json …` answer (`[]` when there are none), or undefined when it isn't such an answer. */
export function parseMergedPrs(out: string): MergedPr[] | undefined {
  try {
    const list = JSON.parse(out);
    if (!Array.isArray(list)) return undefined;
    return list.filter((p): p is MergedPr => p && typeof p.number === 'number' && typeof p.title === 'string' && typeof p.headRefName === 'string');
  } catch {
    return undefined;
  }
}

/** The pull requests in `list` that `seen` hasn't got, oldest first. */
export function freshMerges(seen: ReadonlySet<number>, list: readonly MergedPr[]): MergedPr[] {
  return list.filter((p) => !seen.has(p.number)).sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt) || a.number - b.number);
}

/** The `github = "owner/name"` lines of the project table that AGENT_OFFICE_PROJECTS_TOML names. */
export function githubRepos(toml: string): string[] {
  return [...toml.matchAll(/^\s*github\s*=\s*"([^"]+\/[^"]+)"/gm)].map((m) => m[1]);
}
