// The simulated main conversation's herdr status in a verify office (instance.ts reads it on every poll):
// `npm run verify -- main-pane working`, then `done`, is the main conversation finishing a turn, which
// sends the owl to you with the reply. Only an office this script started; nothing real is touched.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The file in the office's home folder that holds the status. */
export const MAIN_STATUS = 'main-pane-status';
/** herdr's statuses (server/herdr/mapping.ts turns them into the office's). */
export const MAIN_STATUSES = ['idle', 'working', 'blocked', 'done'];

/** Sets the main conversation's status in the office whose registry entry is `entry`. */
export function setMainPane(entry, status) {
  if (!MAIN_STATUSES.includes(status)) throw new Error(`main-pane 只认 ${MAIN_STATUSES.join('、')}`);
  if (entry.mode !== 'herdr') throw new Error('访客模式没有主对话窗格');
  writeFileSync(path.join(entry.home, MAIN_STATUS), status);
}

/** The file in the office's home folder that holds the pull requests the simulated gh says merged (fake-gh.sh reads it). */
export const MERGED_PRS = 'merged-prs.json';

/**
 * A pull request merges in the office whose registry entry is `entry`: the next look of its merge watch
 * (every 2 seconds) sees it, and the office celebrates. `spec` is its number, or `number:branch`.
 */
export function mergePr(entry, spec) {
  if (entry.mode !== 'herdr') throw new Error('访客模式没有合并');
  const [n, branch] = String(spec ?? '').split(':');
  const number = Number(n);
  if (!Number.isInteger(number) || number < 1) throw new Error('merge 后面跟 PR 编号，例如 merge 101 或 merge 101:fix/install-docs');
  const file = path.join(entry.home, MERGED_PRS);
  let list = [];
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    // the first merge
  }
  list.unshift({ number, title: "新增：验证用的合并", headRefName: branch || `verify/merge-${number}`, mergedAt: new Date().toISOString(), url: '' });
  writeFileSync(file, JSON.stringify(list));
}

/** The file in the office's home folder that lists the simulated panes closed so far, one name a line. */
export const CLOSED_PANES = 'closed-panes';

/** Closes the simulated pane called `name` in the office whose registry entry is `entry`: herdr stops listing it. */
export function closePane(entry, name) {
  if (entry.mode !== 'herdr') throw new Error('访客模式没有 herdr 窗格');
  if (!name) throw new Error('close-pane 后面跟窗格名，例如 mgr-1、a03，或「主对话」');
  appendFileSync(path.join(entry.home, CLOSED_PANES), `${name}\n`);
}
