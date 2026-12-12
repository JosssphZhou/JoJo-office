// The meeting room while the office watches herdr: the grilling panes' room, as `GET /meetings/grills` says
// it (server/herdr/grill-room.ts makes it, client/features/meeting/grill.ts shows it).
//
// When a question needs talking through, the main conversation opens a grilling pane beside it
// (`herdr-dispatch -n <name>-grill-opus …`, see the grilling skill) and the boss answers in it until
// it writes a spec. The pane is seated at its project floor's meeting table (the lobby's, when it isn't
// on a project) the moment it appears, and leaves when it closes. The room's board shows each one's
// topic, and once its spec is written, that it is final.

/** A grilling pane, by its herdr agent name: `<name>-grill-opus`, or another `-grill-` one. */
export const isGrillName = (name: string | undefined): boolean => !!name && name.includes('-grill-');

/** What can go over a grilling pane's head when its label is too long for there: its Chinese words alone, then without 追问 at the end (`kar-plain 本地化追问`: 本地化追问, 本地化). */
export const grillHeadLabels = (label: string | undefined): string[] => {
  const zh = (label ?? '').replace(/[\x00-\x7f]+/g, '');
  return [zh, zh.replace(/追问$/, '')];
};

/** The meeting chairs grilling panes take, in order: the first on the north side, the second facing it diagonally on the south side, then the rest. */
export const GRILL_CHAIRS = ['meeting-2', 'meeting-5', 'meeting-1', 'meeting-4', 'meeting-3'] as const;

/** The chair across the table from a grilling pane's, where the boss sits while answering it. Only the first two have one. */
export const BOSS_CHAIRS: Readonly<Record<string, string>> = { 'meeting-2': 'meeting-3', 'meeting-5': 'meeting-4' };

/** The file a grilling pane writes into its task folder once the questions are done. */
export const SPEC_FILE = '规格.md';

/** One grilling pane that is open. */
export interface Grill {
  /** The employee (WorkerInfo.id) and the floor it is on: its project's, or the lobby. */
  workerId: string;
  floor: string;
  /** What is being talked through: the pane's Chinese label, else its name over its head. */
  topic: string;
  /** Its chair at the meeting table (its desk, WorkerInfo.deskId). */
  chair?: string;
  /** Its spec is written (SPEC_FILE in its task folder). */
  done: boolean;
  /** The boss's keyboard is in this pane in herdr right now (herdr says it's focused): the boss is answering. */
  boss: boolean;
  /** When it appeared (ms since the epoch). */
  since: number;
}

/** What the page asks for every few seconds. `v` changes when anything in it does. */
export interface GrillState {
  v: string;
  /** Oldest first. */
  grills: Grill[];
}

/** The page already has this version. */
export type GrillReply = GrillState | { same: true };

/** The grilling panes on `floor`, in their chairs' order. */
export function grillsOn(state: GrillState | undefined, floor: string | null): Grill[] {
  if (!state || !floor) return [];
  const rank = (g: Grill) => (g.chair ? GRILL_CHAIRS.indexOf(g.chair as (typeof GRILL_CHAIRS)[number]) : 99);
  return state.grills.filter((g) => g.floor === floor).sort((a, b) => rank(a) - rank(b) || a.since - b.since);
}
