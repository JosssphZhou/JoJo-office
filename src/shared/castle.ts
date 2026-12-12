// The castle under the building (B1): the elevator goes one floor down past the garage to a castle hall,
// whatever map the floors above are on. Nobody works there on a project: it's where the boss sits on the
// throne, the main conversation stands at his left as the Hand of the King, the engineering managers sit
// round the small council's table, the other machines' employees work at the long tables, what waits
// on the boss lines up before the throne, and the panes closed today rot in the dungeon. Only the
// herdr office has it (everyone in it comes from herdr), and only the boss goes down: a visitor's
// elevator has no such floor.

import { planMap, type MapPlan } from './maps/index.js';
import { CASTLE } from './maps/castle.js';

/** The castle's floor id (a herdr floor, kept off the building's floor list). */
export const CASTLE_FLOOR = 'herdr-castle';
export const CASTLE_NAME = '地下 城堡';
let castle: MapPlan | undefined;
/**
 * The castle's map, whatever the building's is: the built-in castle, under a name of its own (so it's a hall of
 * its own, not the one the floors above are on when the building's a castle too), with the main conversation
 * for its Hand of the King.
 */
export const castlePlan = (): MapPlan => {
  if (!castle) {
    castle = planMap({ ...CASTLE, id: 'castle-b1', name: CASTLE_NAME });
    // The map parser supplies a default for empty subtitles; B1 explicitly has none.
    castle.herald!.says = '';
  }
  return castle;
};

/** Where everything is on the floor `floorId`: the castle's map on the castle, the building's anywhere else. */
export const planOn = (maps: { plan(): MapPlan }, floorId: string | null | undefined): MapPlan => (floorId === CASTLE_FLOOR ? castlePlan() : maps.plan());

/** Another machine's employees, at the long tables on one side of the hall (west is -x), and whether its herdr answered last time. */
export interface CastleMachine {
  /** The name on the flag at the head of its tables. */
  flag: string;
  side: 'east' | 'west';
  online: boolean;
}

/** One of today's three things for the boss, on the castle's board of the day (on any floor of a castle, and down in this one). */
export interface TodayItem {
  text: string;
  done: boolean;
}

/** The boss's three things for today; `items` is null when there's no list for today. */
export interface TodayList {
  date: string;
  items: TodayItem[] | null;
}

/** Something waiting on the boss's decision, standing in line before the throne. */
export interface CastleDecision {
  /** An opaque id (never a path). */
  id: string;
  title: string;
  /** Where it came from: a manager's hand-back, or the boss's question list. */
  from: 'handback' | 'ask';
  since: number;
}

/** What the castle shows beyond its people: the machines' tables and the line's decisions. */
export interface CastleView {
  machines: CastleMachine[];
  decisions: CastleDecision[];
}

export interface DecisionOption { id: string; text: string; recommended: boolean }
export const MAX_DECISION_TEXT = 1000;

export type CastleClientMsg = { t: 'castle.today.toggle'; index: number } | { t: 'castle.decision.open'; id: string } | { t: 'castle.decision.resolve'; id: string; text?: string; choice?: string };

export type CastleServerMsg =
  | { t: 'castle.state'; state: CastleView }
  /** Today's three things changed (never sent to a visitor). */
  | { t: 'castle.today'; today: TodayList | null }
  | { t: 'castle.decision.doc'; id: string; title: string; body: string; waiting: string; options: DecisionOption[]; canDecide: boolean }
  | { t: 'castle.decision.saved'; id: string; ok: boolean };

/** Worker ids of the castle's decisions in line: never a real worker's. */
export const DECISION_PREFIX = 'decision:';
export const isDecisionId = (id: string) => id.startsWith(DECISION_PREFIX);
/** Worker ids of the other machines' employees at the long tables: to look at only, no terminal to open. */
export const REMOTE_PREFIX = 'remote-';
export const isRemoteId = (id: string) => id.startsWith(REMOTE_PREFIX);
