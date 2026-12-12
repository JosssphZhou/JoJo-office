/** Downstairs lounge north of the mezzanine. Rendering, seats and walking obstacles share these numbers. */
export const LOUNGE = {
  couch: { x: 10.5, z: -3.2 },
  table: { x: 13, z: -3.2 },
  rug: { x: 13.4, z: -3.2, width: 7, depth: 7 },
  // Leave the southwest exit open for the pack, even while the golden rests beside the table.
  // Keep the overflow beanbag's dismount route clear on expanded floors too.
  poufs: [{ x: 13.8, z: 0.35, color: '#06d6a0' }, { x: 14.5, z: -6.6, color: '#ffd166' }],
} as const;
export const LOUNGE_BOXES = {
  couch: { minX: 10, maxX: 11, minZ: LOUNGE.couch.z - 2.2, maxZ: LOUNGE.couch.z + 2.2 },
  table: { minX: 12.2, maxX: 13.8, minZ: LOUNGE.table.z - 0.8, maxZ: LOUNGE.table.z + 0.8 },
} as const;
