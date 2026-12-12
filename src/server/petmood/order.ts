import type { FloorShape } from '../../shared/long-table.js';
import type { PetFeeling } from '../../shared/petmood.js';
import type { Pt } from '../../shared/nav.js';
import { walkable } from '../../shared/nav.js';

/** Where a pet is sent: a spot on the floor, a worker's desk, or the sofa. Without one it stays where it is. */
export type PetTarget = { at: Pt; face?: number } | { desk: string; workerId?: string } | { sofa: true };

/** What the office's JEV told a pet to do (see PetMoods): go there, do that for a while, then its own day goes on. */
export interface PetOrder<Act extends string> {
  to?: PetTarget;
  act: Act;
  /** Gets there at a run. */
  hurry: boolean;
  /** How long it keeps at it once it's there, in ms. */
  holdMs: number;
  /** None: it shows no feeling. */
  feeling?: PetFeeling;
  /** Someone called it by name (buli-voice): until it has come and sat out holdMs, other orders wait. */
  call?: boolean;
}

/** A few laps round `center`, on open floor: the points to run through. */
export function lapPoints(center: Pt, wing: FloorShape, laps = 2, radius = 1.6): Pt[] {
  const ring: Pt[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const p: Pt = [center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius];
    if (walkable(p[0], p[1], wing)) ring.push(p);
  }
  if (ring.length < 3) return [];
  const out: Pt[] = [];
  for (let l = 0; l < laps; l++) out.push(...ring);
  out.push(ring[0], center);
  return out;
}
