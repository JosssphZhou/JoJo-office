import { SEATING } from '../shared/layout.js';
import type { Pt } from '../shared/nav.js';

/** Keep the pack around the existing lounge, including when the room's couch moves. */
export function packCenter(): Pt {
  const couch = SEATING.find(seat => seat.id === 'couch')!;
  return [couch.x + 3, couch.z + 1];
}

/** Body spacing changes the slots, never the lounge or the centre of daily play. */
export function packRestSpot(center: Pt, companion: number): Pt {
  return [center[0] + (companion ? 1.4 : -1.8), center[1] + .7];
}
