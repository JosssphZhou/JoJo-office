import { tr } from '../i18n';
/** What a worker is called over its head and on its cards, the same everywhere. No three.js here: the staff card, the name tag and the task card all use it. */
import type { WorkerInfo, WorkerTask } from '../../shared/protocol';
import { isDecisionId } from '../../shared/castle';

/**
 * What a worker is called: the main conversation always 主对话 (whatever its pane happens to be labelled);
 * anyone else the Chinese line about what it is on (the dispatcher's label, else a made-up name, else its
 * pane title), else its herdr name.
 */
export const titleOf = (w: Pick<WorkerInfo, 'name' | 'topic' | 'headLabel' | 'mainPane'> & Partial<Pick<WorkerInfo, 'id'>>): string =>
  w.mainPane ? tr('Main chat') : w.id && isDecisionId(w.id) ? tr('Pending decisions') : w.headLabel?.name || (w.topic === '临时窗格' ? tr('Temporary pane') : w.topic || w.name);

/** The short form of a title for the tag over his head: about `room` Chinese characters wide (Latin letters count for half), cut with an ellipsis. Six, read at a glance; the whole title is on the task card that opens when the pointer is on him. */
export function shortTitle(title: string, room = 6): string {
  const width = (ch: string) => (/[⺀-鿿가-힯＀-￯]/.test(ch) ? 1 : 0.55);
  const chars = [...title];
  if (chars.reduce((n, ch) => n + width(ch), 0) <= room) return title;
  // The ellipsis takes a place of its own, so the tag stays within `room`.
  let used = 1;
  let out = '';
  for (const ch of chars) {
    used += width(ch);
    if (used > room) break;
    out += ch;
  }
  return `${out.trimEnd()}…`;
}

/**
 * The task card over a worker's head. A herdr employee's card is titled with the same name as its
 * tag and staff card, with its workspace under it: the program and model are on the staff card, not
 * here. An office worker's card keeps `engine` in front of its task.
 */
export function taskCardOf(w: Pick<WorkerInfo, 'name' | 'topic' | 'task' | 'createdBy' | 'kind'>, engine: string): WorkerTask | undefined {
  if (!w.task) return undefined;
  if (w.createdBy === 'herdr') {
    const name = titleOf(w);
    return { name, summary: w.task.summary === name ? '' : w.task.summary };
  }
  return w.kind === 'agent' ? { ...w.task, name: `${engine}\u2003${w.task.name}` } : w.task;
}
