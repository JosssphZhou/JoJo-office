// A live commit that names only a branch, as the one scripts/land.sh makes ("上线前合并最新 main：feat/boss-herdr-api"),
// goes on the board by the task the branch was for, never by the branch:
//
//  1. the managers' task folder that names the branch (<root>/<project>/任务/<task>, as on the in-progress board):
//     one whose brief names it before one whose handoff does, and of those the one started first (a later
//     report about the work names it too);
//  2. else the Chinese name of the worktree the branch is checked out in (~/projects/<repo>-worktrees/<中文短名>);
//  3. else the newest commit on the branch with Chinese in its subject, said as a live card says it.
//
// Read only, like the rest of the boards.
import path from 'node:path';
import { shippedTitle } from '../../shared/workboards.js';
import { readFileSafe } from '../herdr/deliverables.js';
import { BRIEF, folders, git, HANDOFF, startOf } from './read.js';

const CJK = /[㐀-鿿]/u;
/** How much of a brief or handoff is read for the branch's name. */
const READ_BYTES = 256 * 1024;

/** Whether a live card's title is a branch's name and nothing else ("feat/boss-herdr-api"). */
export const isBranch = (title: string): boolean => /^[A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+$/.test(title);

/** Whether `text` names `branch` on its own (not as the start of a longer one, feat/x in feat/x-api). */
function names(text: string, branch: string): boolean {
  const escaped = branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w./-])${escaped}(?![\\w/-])`).test(text);
}

/** The managers' task folder for `branch` in `roots` (see 1. above), by its name. */
export async function taskOfBranch(roots: readonly string[], branch: string): Promise<string | undefined> {
  const hits: { name: string; rank: number; at: number }[] = [];
  for (const root of roots) {
    for (const project of await folders(root)) {
      const tasks = path.join(root, project, '任务');
      for (const name of await folders(tasks)) {
        const dir = path.join(tasks, name);
        for (const [rank, file] of [BRIEF, HANDOFF].entries()) {
          const got = await readFileSafe(path.join(dir, file), READ_BYTES);
          if (typeof got === 'string' || !names(got.text, branch)) continue;
          hits.push({ name: name.normalize('NFC'), rank, at: await startOf(dir) });
          break;
        }
      }
    }
  }
  return hits.sort((a, b) => a.rank - b.rank || a.at - b.at)[0]?.name;
}

/** The Chinese name of the worktree `branch` is checked out in, in `repo`'s list (see 2. above). */
export async function worktreeOfBranch(repo: string, branch: string): Promise<string | undefined> {
  const out = await git(repo, ['worktree', 'list', '--porcelain']);
  for (const entry of out.split(/\n\n+/)) {
    const lines = entry.split('\n');
    const dir = lines.find((l) => l.startsWith('worktree '))?.slice('worktree '.length);
    if (!dir || !lines.includes(`branch refs/heads/${branch}`)) continue;
    const name = path.basename(dir).normalize('NFC');
    return CJK.test(name) ? name : undefined;
  }
  return undefined;
}

/** What a live card naming only `branch` says instead (see the top of this file), or the branch when nothing does. */
export async function branchTitle(roots: readonly string[], repo: string, sha: string, branch: string): Promise<string> {
  const task = (await taskOfBranch(roots, branch)) ?? (await worktreeOfBranch(repo, branch));
  if (task) return task;
  // The branch's own commits: on the merge's first side, not on what it merged in.
  const subjects = (await git(repo, ['log', '--no-merges', '-n20', '--format=%s', `${sha}^1`, `^${sha}^2`, '--'])).split('\n');
  const said = subjects.map((s) => shippedTitle(s)).find((t) => CJK.test(t));
  return said ?? branch;
}
