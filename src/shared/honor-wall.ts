// The lobby's honor wall (client/features/honor-wall/, server/herdr/honor-wall.ts): a trophy for whoever merged the
// most pull requests each week, under the task name the office shows over their head, and a plaque for each
// milestone the whole building's merges pass. The merges are the ones the merge ceremony reads (herdr/ceremony.ts).
// Where the wall hangs, what it counts, and what the office tells the page about it.
import { FLOOR } from './layout.js';
import { LOBBY_STATUS_BOARDS } from './lobby-boards.js';

/** The floor it hangs on: the real office's lobby (not the visitor office's). */
export const HONOR_FLOOR = 'herdr-all';

/**
 * On the east wall's north end, where the services board hangs on every other floor (layout.ts BOARDS.services),
 * facing into the room (-x): `x` is its face's distance east, `z` its middle along the wall, `width` how far along
 * the wall it runs, `bottom` and `top` how high it reaches. `stand` is how far out from it you stand to read it
 * and press E there, and `reach` how far from that spot E still reaches it.
 */
export const HONOR_WALL = { x: FLOOR.maxX - 0.08, z: -10.1, width: 3.4, bottom: 0.95, top: 3.35, stand: 1.32, reach: 2.4 } as const;

/** Where you stand to read the wall and press E: out in front of its middle. */
export const HONOR_STAND: [x: number, z: number] = [HONOR_WALL.x - HONOR_WALL.stand, HONOR_WALL.z];

/** Whether the wall hangs on `floor`: in the lobby, where the services board was, for as long as the lobby leaves that board off (shared/lobby-boards.ts). */
export const honorWallHangs = (floor: string | null | undefined): boolean => floor === HONOR_FLOOR && !LOBBY_STATUS_BOARDS;

/** The merges, counted over the whole building, that each light a plaque. */
export const HONOR_MILESTONES = [100, 200, 500] as const;

/** How many weeks the wall keeps a trophy for: this week's and the ones before it. */
export const HONOR_WEEKS = 4;

/** How many of this week's employees the wall's window lists. */
export const HONOR_RANKING = 8;

/** The longest task name kept under a trophy (characters). */
export const MAX_HONOR_NAME = 24;

/** Who merged the most in a week: the task name the office showed over them, and how many merged. */
export interface HonorTop {
  name: string;
  count: number;
}

/**
 * A week on the wall: the Monday it starts on, by the office's clock (`2026-10-05`), how many merged in the whole
 * building that week, and its top employee, if any of those merges were known to be someone's.
 */
export interface HonorWeek {
  week: string;
  merged: number;
  top?: HonorTop;
}

/** A plaque: the number of merges it is for, and the day the building got there (`2026-09-27`), missing while it hasn't. */
export interface HonorMilestone {
  goal: number;
  reached?: string;
}

/**
 * What the wall shows, and what its window lists. Names and numbers only: no repository, branch, link or title
 * of a pull request is in it, so the office can hand it to a visitor as it is.
 */
export interface HonorWall {
  /** Every merge the office has counted, in all the repositories it watches. */
  total: number;
  /** HONOR_WEEKS weeks, this week's first: each with its top employee, this week's so far. */
  weeks: HonorWeek[];
  /** This week's employees by merges, the most first, at most HONOR_RANKING of them. */
  ranking: HonorTop[];
  milestones: HonorMilestone[];
}

declare module './protocol/floors.js' {
  interface FloorView {
    /** The honor wall, for whoever arrives in the lobby; missing on every other floor and outside the herdr office. */
    honor?: HonorWall;
  }
}

/** Control characters, bidirectional overrides and zero-width characters: they never go into a name on the wall. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g;

/** A task name as the wall keeps it: on one line, no hidden characters or angle brackets, at most MAX_HONOR_NAME characters; '' for none. */
export function honorName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.replace(HIDDEN, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...clean].slice(0, MAX_HONOR_NAME).join('').trim();
}
