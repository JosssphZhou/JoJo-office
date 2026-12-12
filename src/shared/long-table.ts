// A project floor's long table: one table down the middle of the room, people facing each other along
// its two sides, the manager at the head. The table is as long as the team: `TableLayout` says how many
// people sit along the sides and whether the head seat is used, and everything else follows from it.
// Past what one table seats (TABLE.perTable) the next table is set right beside it.
//
// The table grows from its west end toward the main aisle, and the head is its east end, the one the
// boss walks up to from the elevator: the manager sits there, back to the aisle, facing down the table at
// both rows. So the head moves with the end of the first table, a seat for each length it can
// have (headSeat), and the first table gives up its last slot for it, which keeps the head's end and
// chair out of the way to the main aisle.
//
// The seats are fixed places (TABLE_SEATS, in DESK_BY_ID like the desks'), numbered from the west end;
// a floor only builds as much of the table as its layout needs. This file has no imports at run time
// (layout.ts reads it), so the table's numbers are its own.

import type { DeskDef } from './layout.js';

export const TABLE = {
  /** How far apart seats are along the table, and the table's width across: the two sides share it. */
  pitch: 1.5,
  width: 2,
  height: 0.78,
  /** How deep the head's end of the table is, past its last seat's slot. */
  headDepth: 1,
  /** Where slot 0 is, along x: the west end, which the table grows from. East of the side tables the office props put by the west wall (office-props/layout.ts). */
  startX: -10.5,
  /**
   * Each table's middle line, along z: the first, then the ones set beside it, with an aisle between the
   * rows of chairs. The first is on the line the room's lamps hang over (DESK_CLUSTERS). The third goes
   * south of the second, since north of the first is the info band (shared/flow.ts).
   */
  axes: [-3, 1.6, 6.2],
  /** Seats along both sides of one table. */
  perTable: 20,
} as const;

/** The most people a floor's tables seat: three tables full along their sides. With a head, one fewer: the head's end takes the first table's last slot. */
export const TABLE_CAPACITY = TABLE.axes.length * TABLE.perTable;
/** How many sit along the first table's sides when its head is in use. */
const HEADED_FIRST = TABLE.perTable - 2;

/** How big a floor's table is: the people along its sides (across every table), and whether its head seat is in use. */
export interface TableLayout {
  sides: number;
  head: boolean;
  /** Private lobby counselor furniture is present on this floor only. */
  counselor?: boolean;
  /** The lobby's dressing room stands on this floor (see shared/wardrobe-room.ts). */
  wardrobe?: boolean;
  /** The lobby's dice table and its chairs stand on this floor (see shared/dice.ts). */
  dice?: boolean;
  /** The real office's lobby: the capsule machine and the coin jar stand against the west wall (see shared/gacha.ts). */
  gacha?: boolean;
  /** The lobby's photo booth and its wall of photos stand on this floor (see shared/photo-booth.ts). */
  photo?: boolean;
  /** The lobby's boss's corner stands on this floor: its armchair, chess table and stools, and floor lamp (see shared/boss-corner.ts). */
  bossCorner?: boolean;
}

/** What a floor is built as, for finding its way round it: a back office `n` rows deep, or a long table. */
export type FloorShape = number | TableLayout;

/** The table in a shape, if it's one. */
export function tableOf(shape: FloorShape | undefined): TableLayout | undefined {
  return typeof shape === 'object' ? shape : undefined;
}

/** The layout for `people` of whom one is the head's (if there is one): the rest take the sides. */
export function layoutFor(people: number, manager: boolean): TableLayout {
  const head = manager && people > 0;
  return { sides: Math.min(Math.max(0, people - (head ? 1 : 0)), TABLE_CAPACITY - (head ? TABLE.perTable - HEADED_FIRST : 0)), head };
}

/** How many sit along each table's sides: the first fills up before the next starts. A table for nobody is none (the lobby's); the head seat alone is the first table's end. */
export function tableSides(layout: TableLayout): number[] {
  const out: number[] = [];
  for (let left = layout.sides; left > 0 && out.length < TABLE.axes.length; ) {
    const room = out.length === 0 && layout.head ? HEADED_FIRST : TABLE.perTable;
    out.push(Math.min(left, room));
    left -= room;
  }
  return out.length || !layout.head ? out : [0];
}

/** How many slots (a seat each side) a table with `sides` people along it is long: always at least one. */
export const slotsFor = (sides: number) => Math.max(1, Math.ceil(sides / 2));

const sideId = (table: number, south: boolean, slot: number) => `table-${table}-${south ? 's' : 'n'}-${slot}`;

/**
 * The seats along the sides of table `table` (1 first) with `sides` people, middle first: both seats of
 * the middle slot, then the slots either side of it. The seat that goes spare when `sides` is odd is the
 * last in line, the north one of an end slot.
 */
function tableOrder(table: number, sides: number): string[] {
  const slots = slotsFor(sides);
  const middle = (slots - 1) / 2;
  const order = Array.from({ length: slots }, (_, k) => k).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || a - b);
  return order.flatMap((k) => [sideId(table, true, k), sideId(table, false, k)]).slice(0, sides);
}

/** Every side seat of a layout, from the middle of the first table outward, then the next table's. */
export function seatOrder(layout: TableLayout): string[] {
  return tableSides(layout).flatMap((sides, i) => tableOrder(i + 1, sides));
}

const headId = (slots: number) => `table-1-head-${slots}`;

/** The head's seat for a layout (when it's in use): at the east end of the first table, as long as it is. */
export function headSeat(layout: TableLayout): string | undefined {
  return layout.head ? headId(slotsFor(tableSides(layout)[0] ?? 0)) : undefined;
}

/** Every seat a layout has: the head's (when it's in use), then the sides'. */
export function seatsOf(layout: TableLayout): string[] {
  const head = headSeat(layout);
  return [...(head ? [head] : []), ...seatOrder(layout)];
}

/** Where table `table` (1 first) stands for a layout: the box of its top, which includes the head's end on the first. */
export function tableBox(layout: TableLayout, table: number): { minX: number; maxX: number; minZ: number; maxZ: number; axis: number } {
  const sides = tableSides(layout)[table - 1] ?? 0;
  const axis = TABLE.axes[table - 1];
  const west = TABLE.startX - TABLE.pitch / 2;
  return {
    minX: west,
    maxX: west + slotsFor(sides) * TABLE.pitch + (table === 1 && layout.head ? TABLE.headDepth : 0),
    minZ: axis - TABLE.width / 2,
    maxZ: axis + TABLE.width / 2,
    axis,
  };
}

/** The tables a layout has, as boxes. */
export function tableBoxes(layout: TableLayout) {
  return tableSides(layout).map((_, i) => tableBox(layout, i + 1));
}

/** Every seat there can be, as places for DESK_BY_ID. The head faces west, down the table, a seat for each length of the first table; the sides face each other. */
export const TABLE_SEATS: DeskDef[] = [
  ...Array.from({ length: HEADED_FIRST / 2 }, (_, k): DeskDef => ({
    id: headId(k + 1),
    x: TABLE.startX - TABLE.pitch / 2 + (k + 1) * TABLE.pitch + TABLE.headDepth / 2,
    z: TABLE.axes[0],
    rotY: Math.PI / 2,
    label: 'Head of the table',
    table: { n: 1, head: true },
  })),
  ...TABLE.axes.flatMap((axis, t) =>
    Array.from({ length: TABLE.perTable / 2 }, (_, k) => [true, false].map((south): DeskDef => ({
      id: sideId(t + 1, south, k),
      x: TABLE.startX + k * TABLE.pitch,
      // Each side's seat is half a table-width in from the middle line, and sits out from there.
      z: axis + (south ? 1 : -1) * TABLE.width / 4,
      rotY: south ? 0 : Math.PI,
      label: `Table ${t + 1} seat`,
      table: { n: t + 1 },
    }))).flat(),
  ),
];

const HEADS = new Set(TABLE_SEATS.filter((d) => d.table?.head).map((d) => d.id));
/** Whether `id` is the head's seat, at whatever length of table. */
export const isHeadSeat = (id: string | undefined) => !!id && HEADS.has(id);

/** Whether something standing at (x, z) is in the way of the table's seats (or its chairs): a plant has to go. */
export function inTableWay(layout: TableLayout | undefined, x: number, z: number): boolean {
  return !!layout && tableBoxes(layout).some((t) => x > t.minX - 0.8 && x < t.maxX + 0.8 && z > t.minZ - 2 && z < t.maxZ + 2);
}
