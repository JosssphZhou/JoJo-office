import { BALL, launch, simulate, type BallState } from '../shared/hoop.js';
import { FLOOR } from '../shared/layout.js';
import { walkable, type Pt } from '../shared/nav.js';
import type { FloorShape } from '../shared/long-table.js';

const ground = [{ ...FLOOR, bottom: -.3, top: 0 }];

/** A low loose ball can be chased; held balls always belong to the person. */
export function packBallAt(state: BallState): Pt | undefined {
  if (state.holder) return;
  if (!state.shot) return [BALL.home.x, BALL.home.z];
  const sim = launch(state.shot);
  simulate(sim, state.shot.elapsed / 1000, ground);
  if (sim.lost || sim.y > .5) return;
  return [sim.x, sim.z];
}

/** A short, clear stretch of floor, so the nudge never needs a furniture collision estimate. */
export function packNudge(at: Pt, wing: FloorShape) {
  for (const [vx, vz] of [[1.8, -.9], [-1.8, .9], [0, 1.8], [0, -1.8]]) {
    let clear = true;
    for (let t = 0; t <= 1.5; t += .1) if (!walkable(at[0] + vx*t, at[1] + vz*t, wing)) clear = false;
    if (clear) return { x: at[0], y: BALL.r+.03, z: at[1], vx, vy: .6, vz };
  }
}
