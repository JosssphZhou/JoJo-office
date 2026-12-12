import { tr } from '../i18n';
// The sign over each board on the north wall. While the office shows our own work there (features.workBoards,
// see features/workboards) the issues, the task queue and the PR board say what they hold now.
import type { BoardKey } from '../../shared/maps';
import { features } from '../core/features';
import { BOARDS } from '../../shared/layout';

const NORTH_LABELS = { issues: BOARDS.issues.label, queue: BOARDS.queue.label, pulls: BOARDS.pulls.label };

const WORK: Partial<Record<BoardKey, string>> = { issues: 'Pending decisions', queue: 'In progress', pulls: 'Shipped' };

/** The words on board `key`'s sign, `label` being the one its map gives it. */
export function boardLabel(key: BoardKey, label: string): string {
  const work = features.workBoards ? WORK[key] : undefined;
  return work ? tr(work) : tr(label);
}

/** What the four titles on the north wall say, the whiteboard's first: they are drawn at one size (see board-title.ts). */
export function northTitles(): string[] {
  return [tr('Whiteboard'), ...(['issues', 'queue', 'pulls'] as const).map((k) => boardLabel(k, NORTH_LABELS[k]))];
}
