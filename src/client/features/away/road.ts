import { LOOP, STREET_END, STREET_Z } from '../../../shared/scenic';
import { FLOOR } from '../../../shared/layout';
import { BIKE_SPOT, type Pt, type Step } from './beats';

/** The aisle stays between the parked cars; the road merge is a quarter circle, tangent at both ends. */
const AISLE = 6.2;
export const ROAD_JOIN = { x: AISLE + 3, z: STREET_Z };
const RETURN_X = AISLE - 3;
const arc = (cx: number, cz: number, radius: number, street: number, start: number, end: number): Step[] =>
  Array.from({ length: 17 }, (_, i) => {
    const a = start + (end - start) * i / 16;
    return { x: cx + Math.cos(a) * radius, y: street, z: cz + Math.sin(a) * radius, ride: true };
  });

/** Through the garage's open south side, past the parked cars and smoothly onto the road center. */
export function garageRide(from: Pt, street: number): Step[] {
  return [
    from,
    { x: BIKE_SPOT.x - 0.1, y: street, z: BIKE_SPOT.z + 0.55 },
    { ...BIKE_SPOT, y: street, ride: true },
    ...arc(BIKE_SPOT.x, BIKE_SPOT.z + 1.2, 1.2, street, -Math.PI / 2, 0).slice(1),
    { x: AISLE, y: street, z: FLOOR.maxZ + 4, ride: true },
    ...arc(ROAD_JOIN.x, STREET_Z - 3, 3, street, Math.PI, Math.PI / 2),
  ];
}

/** A closed lap of the actual asphalt, including the town street between the scenic loop's ends. */
export function roadLap(street: number): Step[] {
  const at = (x: number, z: number): Step => ({ x, y: street, z, ride: true });
  return [at(ROAD_JOIN.x, STREET_Z), ...LOOP.map(p => at(p.x, p.z)), at(-STREET_END + 40, STREET_Z), at(ROAD_JOIN.x, STREET_Z)];
}

/** Approaching eastbound, a separate right turn comes off the center onto the driveway facing north. */
export function garageEntry(to: Pt, street: number): Step[] {
  const out = garageRide(to, street);
  const aisleEnd = out.findIndex(p => p.z === FLOOR.maxZ + 4);
  return [
    ...arc(RETURN_X, STREET_Z - 3, 3, street, Math.PI / 2, 0),
    ...out.slice(0, aisleEnd + 1).reverse(),
  ];
}

/** Finish the current lap to the driveway, then retrace it into the garage without cutting across scenery. */
export function garageReturn(to: Pt, street: number, from: Pt, heading: number): Step[] {
  const exit = garageRide(to, street);
  // Returning before the merge: reverse the traversed driveway, not a diagonal across the parked cars.
  if (from.z < STREET_Z - 0.05 && Math.abs(from.x) < 30) {
    let closest = 0, distance = Infinity;
    exit.forEach((p, i) => { const d = Math.hypot(p.x - from.x, p.z - from.z); if (d < distance) { distance = d; closest = i; } });
    return [{ ...from, ride: true }, ...exit.slice(0, closest + 1).reverse()];
  }
  const lap = roadLap(street);
  let nearest = 0, distance = Infinity;
  for (let i = 1; i < lap.length; i++) {
    const a = lap[i - 1], b = lap[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    const k = Math.max(0, Math.min(1, ((from.x - a.x) * dx + (from.z - a.z) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(from.x - a.x - k * dx, from.z - a.z - k * dz);
    if (d < distance) { distance = d; nearest = i; }
  }
  // The final street segment also spans the merge. Going east of it must finish the lap first.
  const rest = nearest === lap.length - 1 && from.x > RETURN_X && Math.sin(heading) > 0
    ? lap.slice(1) : lap.slice(nearest);
  // Leave at the entrance tangent, three metres before the aisle, rather than reversing at the exit.
  rest[rest.length - 1] = { x: RETURN_X, y: street, z: STREET_Z, ride: true };
  return [{ ...from, ride: true }, ...rest, ...garageEntry(to, street).slice(1)];
}
