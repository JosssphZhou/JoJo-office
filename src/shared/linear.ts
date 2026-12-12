// The Linear whiteboard's data: what the server reads from Linear, and the three columns the board
// is drawn from. Pure code both sides use (the server shapes it, the tests check it).

/** One issue as Linear returns it, cut down to what the board needs. */
export interface LinearNode {
  identifier: string;
  title: string;
  url: string;
  /** Linear's workflow state type: triage, backlog, unstarted, started, completed or canceled. */
  stateType: string;
  /** 0 is "no priority"; 1 is urgent down to 4, low. */
  priority: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface LinearCard {
  identifier: string;
  title: string;
  url: string;
}

export type ColumnKey = 'todo' | 'doing' | 'done';

export interface LinearColumn {
  key: ColumnKey;
  /** The column's heading on the board. */
  label: string;
  /** At most `limit` cards. */
  cards: LinearCard[];
  /** How many there are in all, so the board can say "还有 3 张". */
  total: number;
}

/** What the page draws on a floor's whiteboard. */
export interface LinearBoard {
  /** `today` is floor one's three things, `project` a floor with a Linear project, `none` a floor with neither. */
  kind: 'today' | 'project' | 'none';
  /** Heading on the board. */
  title: string;
  /** Where a click goes: the project or the today view, on linear.app. Empty when there is nowhere to go. */
  url: string;
  columns: LinearColumn[];
  /** Why the board has no live data: it's showing sample cards, or the last read failed. */
  note?: string;
  /** When the server last read Linear, in ms since the epoch (0 when it hasn't). */
  readAt: number;
  /** This machine has no Linear key, so the cards are made up. The page leaves the whiteboard to drawing instead of showing them. */
  sample?: true;
}

export const COLUMN_LABELS: Record<ColumnKey, string> = { todo: '待办', doing: '进行中', done: '完成' };
export const COLUMN_KEYS: readonly ColumnKey[] = ['todo', 'doing', 'done'];
/** How many cards a column shows. */
export const COLUMN_LIMIT = 5;

/** Which column a Linear state type belongs in; canceled issues belong in none. */
export function columnOf(stateType: string): ColumnKey | null {
  switch (stateType) {
    case 'triage':
    case 'backlog':
    case 'unstarted':
      return 'todo';
    case 'started':
      return 'doing';
    case 'completed':
      return 'done';
    default:
      return null;
  }
}

const time = (iso: string | null | undefined) => Date.parse(iso ?? '') || 0;
/** Urgent first, "no priority" last. */
const rank = (p: number) => (p >= 1 && p <= 4 ? p : 5);

export interface ShapeOptions {
  limit?: number;
  /** Completed issues older than this (ms since the epoch) are left off the done column. */
  doneSince?: number;
}

/**
 * Sorts issues into the board's three columns. To do: by priority, then oldest first. In progress:
 * the one touched last on top. Done: the one closed last on top, and only those closed since `doneSince`.
 */
export function shapeColumns(nodes: readonly LinearNode[], opts: ShapeOptions = {}): LinearColumn[] {
  const limit = opts.limit ?? COLUMN_LIMIT;
  const doneSince = opts.doneSince ?? 0;
  const by: Record<ColumnKey, LinearNode[]> = { todo: [], doing: [], done: [] };
  for (const n of nodes) {
    const col = columnOf(n.stateType);
    if (!col) continue;
    if (col === 'done' && time(n.completedAt ?? n.updatedAt) < doneSince) continue;
    by[col].push(n);
  }
  by.todo.sort((a, b) => rank(a.priority) - rank(b.priority) || time(a.createdAt) - time(b.createdAt));
  by.doing.sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
  by.done.sort((a, b) => time(b.completedAt ?? b.updatedAt) - time(a.completedAt ?? a.updatedAt));
  return COLUMN_KEYS.map((key) => ({
    key,
    label: COLUMN_LABELS[key],
    total: by[key].length,
    cards: by[key].slice(0, limit).map(({ identifier, title, url }) => ({ identifier, title, url })),
  }));
}

/** The start of the local day containing `now`, in ms since the epoch. */
export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** A board with three empty columns. */
export function emptyColumns(): LinearColumn[] {
  return shapeColumns([]);
}
