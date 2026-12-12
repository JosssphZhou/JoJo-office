/**
 * Private lobby furniture: her corner by the west windows, between the ladder and the exit door. She sits
 * turned out toward the room (and the elevator across it), with an empty armchair facing her for whoever
 * comes to talk. Everything below is worked out from `x`, `z`, `rotY` and `apart`: the furniture, what you
 * bump into, the walking grid, where you stand to press E, and the visitor's seat. No personal identity
 * belongs here.
 */
const CORNER = { x: -16.65, z: 3.05, rotY: (3 * Math.PI) / 4, apart: 2 } as const;

/** A point in her own frame (+z ahead of her, +x to her left), in the room. */
export function counselorPoint(lx: number, lz: number): [x: number, z: number] {
  const c = Math.cos(CORNER.rotY);
  const s = Math.sin(CORNER.rotY);
  return [CORNER.x + c * lx + s * lz, CORNER.z - s * lx + c * lz];
}

/** Her frame's pieces: where each stands in it, and what it takes up on the floor round that. */
export const COUNSELOR_PIECES = {
  /** Her armchair, with her in it. */
  chair: { at: [0, 0], w: 1.0, d: 0.9, rot: 0, top: 1.7 },
  /** The visitor's armchair, the same chair, facing hers. */
  visitor: { at: [0, CORNER.apart], w: 1.0, d: 0.9, rot: Math.PI, top: 1.15 },
  /** The little round table beside the two of them, on the room's side. */
  table: { at: [-0.95, CORNER.apart / 2], w: 0.72, d: 0.72, rot: 0, top: 0.8 },
  /** One plant, by the window on her other side. */
  plant: { at: [1.0, -0.2], w: 0.46, d: 0.46, rot: 0, top: 1.2 },
} as const;

/** The world box a piece takes up: its footprint turned with her frame. */
function boxOf(p: (typeof COUNSELOR_PIECES)[keyof typeof COUNSELOR_PIECES]) {
  const a = CORNER.rotY + p.rot;
  const hx = (Math.abs(Math.cos(a)) * p.w + Math.abs(Math.sin(a)) * p.d) / 2;
  const hz = (Math.abs(Math.sin(a)) * p.w + Math.abs(Math.cos(a)) * p.d) / 2;
  const [x, z] = counselorPoint(p.at[0], p.at[1]);
  const r = (n: number) => Math.round(n * 100) / 100;
  return { minX: r(x - hx), maxX: r(x + hx), minZ: r(z - hz), maxZ: r(z + hz), top: p.top };
}

/** Behind the visitor's chair, toward the room: where you walk up to talk, and where you get up to. */
const BEHIND = 1.45;
const [standX, standZ] = counselorPoint(0, CORNER.apart + BEHIND);
const [midX, midZ] = counselorPoint(0, CORNER.apart / 2);

export const COUNSELOR_PLACE = {
  x: CORNER.x, z: CORNER.z, rotY: CORNER.rotY, floor: 'herdr-all',
  /** Between the two chairs: what E is about, and what the view pulls in on. */
  middle: [midX, midZ] as [number, number],
  stand: [Math.round(standX * 100) / 100, Math.round(standZ * 100) / 100] as [number, number],
  /** How far E reaches looking at her (first person): from where you stand up to her, and a little more. */
  reach: Math.hypot(standX - CORNER.x, standZ - CORNER.z) + 0.3,
} as const;

/** The visitor's seat (on its cushion, back against the backrest), as the office's seats are (see SeatPlace in layout.ts): the king sits here while you talk. */
export const COUNSELOR_SEAT = (() => {
  const [x, z] = counselorPoint(0, CORNER.apart + 0.12);
  return { key: 'counselor:0', seatId: 'counselor', x, y: 0, z, rotY: CORNER.rotY + Math.PI, hips: 0.5, out: -(BEHIND - 0.12) };
})();

/** The same world boxes feed the player colliders and the walking grid, only when enabled. */
export const COUNSELOR_BOXES = Object.values(COUNSELOR_PIECES).map(boxOf);
