import type { DungeonPlan } from '../../../shared/maps';
import type { Collider } from '../../world/types';

/** A cage's width across its front, depth from the wall, and height. */
const BIG = { w: 1.15, d: 1.8, h: 1.25 };
const SMALL = { w: 0.85, d: 1.35, h: 1.0 };
const GAP = 0.18;
const FROM_CELLS = 0.4;

export interface Cage {
  who: 'dajiao' | 'boluo' | 'floor';
  size: typeof BIG;
  cushion: string;
  x: number;
  z: number;
  collider: Collider;
}

/** The floor dog's cage stays in the same spot with the pack off. Drawing and navigation share these bodies. */
export function kennelPlan(d: DungeonPlan, pack: boolean): Cage[] {
  const row = [
    { who: 'boluo', size: SMALL, cushion: '#2f5d8a' },
    { who: 'dajiao', size: BIG, cushion: '#8e2b2b' },
    { who: 'floor', size: SMALL, cushion: '#5d7a3a' },
  ] as const;
  const front = d.cells.filter((c) => c.rotY === 0).reduce((z, c) => Math.max(z, c.z), d.bounds.minZ);
  let z = front + FROM_CELLS;
  const cages: Cage[] = [];
  for (const c of row) {
    const { w, d: depth, h } = c.size;
    if (pack || c.who === 'floor') cages.push({
      ...c, x: d.bounds.minX + depth / 2 + 0.05, z: z + w / 2,
      collider: { minX: d.bounds.minX, maxX: d.bounds.minX + depth + 0.08, minZ: z, maxZ: z + w, top: d.floor + h, bottom: d.floor },
    });
    z += w + GAP;
  }
  return cages;
}
