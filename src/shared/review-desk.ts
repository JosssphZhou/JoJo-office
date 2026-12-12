// The review desk (client/world/office/review-desk.ts, client/features/meeting/room.ts): where a project
// floor's reviewer sits while its review is on, out of the meeting room, which is the grilling panes'
// (see shared/grill-room.ts). It stands in the info band in front of the gap between the task queue and
// the PR board, its reviewers facing the wall and a low screen on its far edge, which shows the review at
// the desk (rounds, verdict, what blocks it) to whoever walks up behind them. Desk and screen stay below
// the boards' bottom edge and the screen in front of the bare wall between them, so it hides no board.
// Every floor keeps its place clear; the lobby, which has no reviews, doesn't show it.

import type { DeskDef } from './layout.js';

/** The desk's middle, its size (`width` along x) and its top. */
export const REVIEW_DESK = { x: 0.95, z: -9.85, width: 2, depth: 0.8, height: 0.78 } as const;
const D = REVIEW_DESK;

/** The screen on a short stand on the desk's north edge, facing south (+z): `y` is its middle, the same 3:1 as the verdict board it shows, its top 1.25 m up. */
export const REVIEW_SCREEN = { x: D.x, y: 1.075, z: D.z - D.depth / 2 + 0.12, width: 1.05, height: 0.35 } as const;

/**
 * The reviewers' two chairs, on the desk's south side facing north (rotY 0), the first to the west. (x, z) is
 * where a reviewer's place is on the desk, a meeting chair's distance in from its edge; the chair is out from it.
 */
export const REVIEW_SEATS: DeskDef[] = [-0.55, 0.55].map((dx, i) => ({ id: `review-${i + 1}`, x: D.x + dx, z: D.z + D.depth / 2 - 0.45, rotY: 0, room: true, open: true, label: `Review chair ${i + 1}` }));

/** What the desk and its chairs take up on the floor: the walking grid keeps round it on every floor. */
export function reviewDeskBox(): { minX: number; maxX: number; minZ: number; maxZ: number } {
  return { minX: D.x - D.width / 2, maxX: D.x + D.width / 2, minZ: D.z - D.depth / 2, maxZ: D.z + D.depth / 2 + 0.7 };
}

/** Where you stand to read the screen and press E: behind the chairs, facing it. */
export const REVIEW_STAND: [x: number, z: number] = [D.x, D.z + D.depth / 2 + 1.3];
