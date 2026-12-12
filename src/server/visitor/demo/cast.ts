// Who works in the demo office, and on which floor. Nothing here comes from a real machine: the
// projects, the employees and their tasks (demo/tasks.ts) are written for the demo.
import type { AgentProvider } from '../../../shared/providers.js';
import { MAIN_PANE_NAME } from '../../../shared/protocol/herdr.js';

/** A floor of the demo building. The page shows it as it shows a herdr project's floor (see client/shared/project-floors.ts). */
export interface DemoFloor {
  /** The lobby's id is the one the page knows the lobby by. */
  id: string;
  name: string;
  /** Which of FLOOR_PALETTES it's painted in. */
  palette: number;
  /** The letters its work items start with: AUR-312. */
  key: string;
  /** Where its pull request numbers start. */
  firstPr: number;
  /** Its tasks take this much longer than a project floor's (the lobby's are plans and reviews). */
  slow: number;
}

export const LOBBY_ID = 'herdr-all';

export const DEMO_FLOORS: readonly DemoFloor[] = [
  { id: LOBBY_ID, name: '大厅', palette: 0, key: 'OPS', firstPr: 0, slow: 2.2 },
  { id: 'herdr-project-aurora-notes', name: 'aurora-notes', palette: 2, key: 'AUR', firstPr: 412, slow: 1 },
  { id: 'herdr-project-sample-shop', name: 'sample-shop', palette: 4, key: 'PIX', firstPr: 238, slow: 1 },
  { id: 'herdr-project-trail-api', name: 'trail-api', palette: 1, key: 'TRL', firstPr: 157, slow: 1 },
];

/** How an employee's terminal looks: the two agent CLIs print their work differently (demo/script.ts). */
export type TermStyle = 'claude' | 'codex';

export interface CastMember {
  id: string;
  /** Its agent name, as a herdr pane would have one. */
  name: string;
  floor: string;
  provider: AgentProvider;
  model: string;
  effort: string;
  /** Which CLI runs it, as a dispatch record names it. */
  executor: string;
  style: TermStyle;
  color: string;
  /** A reviewer takes no tasks of its own: it reads what its floor hands back (demo/reviews.ts). */
  role?: 'review';
}

const CLAUDE = { provider: 'claude', model: 'claude-opus-5-5', effort: 'high', executor: 'claude', style: 'claude', color: '#e8875f' } as const;
const CODEX = { provider: 'codex', model: 'gpt-6.1-sol', effort: 'high', executor: 'codex-cli', style: 'codex', color: '#3fc28f' } as const;
const PI = { provider: 'pi', model: 'gpt-6-sol', effort: 'medium', executor: 'pi', style: 'codex', color: '#9b7cff' } as const;
const GROK = { provider: 'grok', model: 'grok-4.7', effort: 'medium', executor: 'grok', style: 'codex', color: '#adb5bd' } as const;
const REVIEWER = { ...CODEX, role: 'review' } as const;

const on = (floor: string, ...members: [name: string, kind: Omit<CastMember, 'id' | 'name' | 'floor'>][]): CastMember[] =>
  members.map(([name, kind], i) => ({ id: `demo-${floor.replace(/^herdr-(project-)?/, '')}-${i + 1}`, name, floor, ...kind }));

/**
 * Nineteen employees: three in the lobby, the rest on the three project floors, each of which has a
 * reviewer (the last of its list). Short names that read the same in Chinese and in English.
 */
export const CAST: readonly CastMember[] = [
  ...on(LOBBY_ID, [MAIN_PANE_NAME, CLAUDE], ['Iris', CLAUDE], ['Hugo', CODEX]),
  ...on('herdr-project-aurora-notes', ['Ada', CLAUDE], ['Kai', CODEX], ['Mia', CODEX], ['Leo', CLAUDE], ['Nova', PI], ['Vera', REVIEWER]),
  ...on('herdr-project-sample-shop', ['Otto', CODEX], ['Ruby', CLAUDE], ['Zoe', CODEX], ['Finn', GROK], ['Remy', REVIEWER]),
  ...on('herdr-project-trail-api', ['Ivy', CODEX], ['Max', CLAUDE], ['Luna', CODEX], ['Theo', PI], ['Quinn', REVIEWER]),
];
