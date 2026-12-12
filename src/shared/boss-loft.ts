// Upstairs geometry and the meeting room share one footprint.
export const LOFT = { minX: 9, maxX: 18, minZ: 2, maxZ: 13, y: 3, height: 3.6 } as const;
// Posts align with the expanded meeting room's north glass wall.
export const LOFT_SUPPORTS = { xs: [9.15, 13.5], z: LOFT.minZ + 0.15, radius: 0.14 } as const;
export const STAIRS = { fromX: 3, toX: LOFT.minX, minZ: 11.2, maxZ: 13, steps: 15 } as const;
/** Shared with the rendered treads and open-side handrail. */
export const STAIR_DETAIL = { treadNose: 0.04, railInset: 0.06, railWidth: 0.07 } as const;
export const STAIR_ENTRY = {
  frontX: STAIRS.fromX - STAIR_DETAIL.treadNose,
  minZ: STAIRS.minZ + STAIR_DETAIL.railInset + STAIR_DETAIL.railWidth / 2,
  maxZ: STAIRS.maxZ,
} as const;
export const BOSS_ENTRY = { x: STAIRS.toX, z: (STAIRS.minZ + STAIRS.maxZ) / 2 } as const;
export const BOSS_DESK = { x: 13, z: 11, y: LOFT.y, width: 3.2, depth: 1.6, rotY: Math.atan2(13 - BOSS_ENTRY.x, 11 - BOSS_ENTRY.z) } as const;
/** A desk-local position, used by the chair, computer and owl so rotation cannot leave them behind. */
export function bossPoint(x: number, z: number) {
  const s = Math.sin(BOSS_DESK.rotY), c = Math.cos(BOSS_DESK.rotY);
  return { x: BOSS_DESK.x + c * x + s * z, z: BOSS_DESK.z - s * x + c * z };
}
export const BOSS_CHAIR = { ...bossPoint(0, 1.45), y: LOFT.y, rotY: BOSS_DESK.rotY + Math.PI } as const;
export const BOSS_COMPUTER = { ...bossPoint(0, 0.55), y: LOFT.y } as const;
export const BOSS_PERCH = { x: 16.75, z: 8.8, bar: 1.12 } as const;
export const BOSS_LOUNGE = { x: 10.15, z: 5.8, rotY: Math.PI / 2, tableX: 13, chairsX: 15.3, chairsZ: [4.5, 7.1] } as const;
