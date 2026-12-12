// The boss's corner in the lobby (client/world/office/boss-corner.ts): by the south wall west of the foot of the stairs,
// where the boss comes down from the boss's office. An armchair against the wall turned out to the room, a chess table
// on a round rug with a chair either side of it, and a floor lamp by the window. Sitting is the office's own (SEATING,
// client/features/seating). Pure numbers both sides use: where each piece stands, what you bump into and walk round,
// the seats, and the places you go to sit down.
import type { SeatDef } from './layout.js';
import type { TableLayout } from './long-table.js';

/** The floor it stands on: the herdr office's lobby. */
export const BOSS_CORNER_FLOOR = 'herdr-all';

/**
 * The armchair (the counselor's, client/features/counselor/place.ts), against the south wall: its middle, and the way it
 * faces (`rotY`, 0 = +z), out to the room to the north-east, at the chess table and the elevator. In its own frame it
 * reaches `halfWidth` either side across its arms, its backrest `back` behind its middle and its arms `front` ahead, and
 * the top of its backrest is `top` up. Turned to the room, the back corner of its backrest comes nearest the wall, 4 cm
 * off it. `id` is its seat's (in SEATING), and `reach` how near its middle you stand for E to sit you down in it.
 */
export const BOSS_ARMCHAIR = { id: 'corner-armchair', x: -1.81, z: 12.2, rotY: (3 * Math.PI) / 4, halfWidth: 0.56, back: 0.515, front: 0.43, top: 1.13, reach: 1.9 } as const;

/** The chess table: the middle of its square top, how wide the top is, and how high (the board lies on it). */
export const CHESS_TABLE = { x: 0.1, z: 11.95, size: 0.9, height: 0.75 } as const;

/**
 * A chair at the chess table (upstream's, client/world/office/chess.ts): how wide and deep it stands, how high its seat
 * is, and how near its middle you stand for E to sit you down on it.
 */
export const CHESS_CHAIR = { size: 0.6, seat: 0.49, reach: 0.8 } as const;

/** The two chairs, west and east of the table, each turned to face it (`rotY`, 0 = +z). */
export const CHESS_CHAIRS: readonly { id: string; x: number; z: number; rotY: number }[] = [
  { id: 'chess-chair-1', x: CHESS_TABLE.x - 0.9, z: CHESS_TABLE.z, rotY: Math.PI / 2 },
  { id: 'chess-chair-2', x: CHESS_TABLE.x + 0.9, z: CHESS_TABLE.z, rotY: -Math.PI / 2 },
];

/** The floor lamp (Kenney's lampRoundFloor) by the window east of the table: its foot `size` across, `height` tall. */
export const FLOOR_LAMP = { x: 1.25, z: 12.65, size: 0.3, height: 1.7 } as const;

/**
 * The round rug (Kenney's rugRound) under the chess table, its chairs and the front of the armchair. Its edge comes up
 * to the south wall, and no further: past it would show on the balcony floor.
 */
export const BOSS_RUG = { x: -0.3, z: 11.48, radius: 1.5 } as const;

/** A point `u` to the armchair's left and `v` ahead of its middle, on the floor. */
function chairPoint(u: number, v: number): [x: number, z: number] {
  const { x, z, rotY } = BOSS_ARMCHAIR;
  return [x + Math.cos(rotY) * u + Math.sin(rotY) * v, z - Math.sin(rotY) * u + Math.cos(rotY) * v];
}

/** The box round some points on the floor, to the centimeter outward. */
function around(points: [number, number][]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const xs = points.map(([x]) => x);
  const zs = points.map(([, z]) => z);
  const down = (n: number) => Math.floor(n * 100) / 100;
  const up = (n: number) => Math.ceil(n * 100) / 100;
  return { minX: down(Math.min(...xs)), maxX: up(Math.max(...xs)), minZ: down(Math.min(...zs)), maxZ: up(Math.max(...zs)) };
}

/** What stands on the floor there, as boxes, and how high each goes: the armchair turned to the room, the table, its chairs and the lamp's foot. */
export const BOSS_CORNER_BOXES: readonly { name: string; minX: number; maxX: number; minZ: number; maxZ: number; top: number }[] = (() => {
  const { halfWidth: w, back, front, top } = BOSS_ARMCHAIR;
  const half = (s: number, x: number, z: number) => ({ minX: x - s / 2, maxX: x + s / 2, minZ: z - s / 2, maxZ: z + s / 2 });
  return [
    { name: 'armchair', ...around([chairPoint(-w, -back), chairPoint(w, -back), chairPoint(-w, front), chairPoint(w, front)]), top },
    { name: 'chess table', ...half(CHESS_TABLE.size, CHESS_TABLE.x, CHESS_TABLE.z), top: CHESS_TABLE.height },
    ...CHESS_CHAIRS.map((c) => ({ name: 'chess chair', ...half(CHESS_CHAIR.size, c.x, c.z), top: CHESS_CHAIR.seat })),
    { name: 'floor lamp', ...half(FLOOR_LAMP.size, FLOOR_LAMP.x, FLOOR_LAMP.z), top: FLOOR_LAMP.height },
  ];
})();

/**
 * Getting up from the armchair: this far out in front of where you sit, clear of the armchair and the chess chair
 * beside it, and far enough from that chair that E where you stand is the armchair's again (it is nearer, within reach).
 */
const ARMCHAIR_OUT = 1.8;
/** Sitting in the armchair, back against the backrest. */
const ARMCHAIR_DEPTH = -0.12;

/**
 * The seats (in SEATING): the armchair, and a chair either side of the chess table. You get up out in front of the
 * armchair, and behind your chair, away from the table. Anyone may sit in any of them, a LAN visitor too, and everyone
 * on the floor sees who sits there: so no id starts with `boss` or `loft`, which the office keeps visitors off
 * (server/visitor-rules/policy.ts).
 */
export const BOSS_CORNER_SEATS: SeatDef[] = [
  { id: BOSS_ARMCHAIR.id, label: '🪑 Armchair', x: BOSS_ARMCHAIR.x, y: 0, z: BOSS_ARMCHAIR.z, rotY: BOSS_ARMCHAIR.rotY, places: [0], hips: 0.5, depth: ARMCHAIR_DEPTH, out: ARMCHAIR_OUT },
  ...CHESS_CHAIRS.map((c) => ({ id: c.id, label: '🪑 Chair', x: c.x, y: 0, z: c.z, rotY: c.rotY, places: [0], hips: CHESS_CHAIR.seat, depth: 0, out: -0.7 })),
];

/**
 * Where you go to sit down (the press-E spots): out in front of the armchair, and behind the east chair at the chess
 * table, the side you come to it from the stairs. Each is where getting up from that seat puts you.
 */
export const BOSS_CORNER_STOPS: readonly { name: string; at: [x: number, z: number] }[] = [
  { name: 'corner armchair', at: chairPoint(0, ARMCHAIR_DEPTH + ARMCHAIR_OUT).map((n) => Math.round(n * 100) / 100) as [number, number] },
  { name: 'chess table', at: [CHESS_CHAIRS[1].x + 0.7, CHESS_CHAIRS[1].z] },
];

/** Floor `floor`'s table as the office lays it out: the herdr office's lobby has the boss's corner (as diceTable has the dice table). */
export const bossCornerTable = (floor: string, table: TableLayout): TableLayout => (floor === BOSS_CORNER_FLOOR ? { ...table, bossCorner: true } : table);
