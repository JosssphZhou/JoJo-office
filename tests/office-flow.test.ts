import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AISLES, ELEVATOR_DOOR, FREESTANDING, freestanding, STOPS, stopsFor, ZONES, type FloorBox } from '../src/shared/flow.js';
import { COUNSELOR_BOXES, COUNSELOR_PLACE } from '../src/shared/counselor-place.js';
import { DICE_CHAIRS, DICE_FLOOR, DICE_TABLE, ISLAND_RUG, diceTable } from '../src/shared/dice.js';
import { COIN_JAR, GACHA_FLOOR, GACHA_MACHINE, GACHA_STAND, gachaTable } from '../src/shared/gacha.js';
import { PHOTO_BOOTH, PHOTO_FLOOR, PHOTO_INSIDE, PHOTO_STAND, PHOTO_WALL_STAND, inBooth, photoTable } from '../src/shared/photo-booth.js';
import { BOSS_ARMCHAIR, BOSS_CORNER_FLOOR, BOSS_CORNER_STOPS, BOSS_RUG, bossCornerTable } from '../src/shared/boss-corner.js';
import { OVERVIEW_SPOTS } from '../src/shared/pets.js';
import { WARDROBE_BOOTH, WARDROBE_BOXES, WARDROBE_DOORSTEP, WARDROBE_FLOOR, WARDROBE_STAND, wardrobeShape, wardrobeStands } from '../src/shared/wardrobe-room.js';
import { DORAEMON_AREA } from '../src/shared/doraemon.js';
import { BEANBAGS, BOOKSHELF, CABINET, FLOOR, JUKEBOX, SEATING_BY_ID, WHITEBOARD, KIOSK, WING, seatPlace } from '../src/shared/layout.js';
import { PLACED_STATIONS } from '../src/shared/board-kiosks.js';
import { ROBOT } from '../src/shared/robot.js';
import { serverRoomBox } from '../src/shared/serverroom.js';
import { deskPoint, officeNav, pathLength } from '../src/shared/nav.js';
import { PROP_SPOTS } from '../src/client/world/office-props/layout.js';
import { TABLE, TABLE_CAPACITY, layoutFor, seatsOf, tableBoxes, type FloorShape, type TableLayout } from '../src/shared/long-table.js';
import { doraemonLobbyFrame, projectFrame } from '../src/client/features/overview/framing.js';
import { stepTo } from '../src/client/player/collide.js';

// The office floor's plan for getting about (docs/office-flow.md): the aisles from the elevator stay
// clear, what stands on the floor is something the walkers keep round, nothing stands on anything else,
// and every place you go to use something is in reach from the elevator without a long way round.

/** The middles of the walking grid's half-meter cells inside a box. */
function cells(b: FloorBox): [number, number][] {
  const out: [number, number][] = [];
  for (let x = Math.ceil((b.minX - 0.25) / 0.5) * 0.5 + 0.25; x < b.maxX; x += 0.5) for (let z = Math.ceil((b.minZ - 0.25) / 0.5) * 0.5 + 0.25; z < b.maxZ; z += 0.5) if (x > b.minX && z > b.minZ) out.push([x, z]);
  return out;
}

const overlap = (a: FloorBox, b: FloorBox) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
/** Every way a floor is built: the desks with the back office built out 0 to WING.rows rows, a long table for this many people, or the lobby's table for nobody (with the counselor's corner too, and as the office lays it out, with its dressing room, dice table, capsule machine and coin jar, photo booth and boss's corner). */
const SHAPES: FloorShape[] = [...Array.from({ length: WING.rows + 1 }, (_, w) => w), ...[1, 6, 22, 41, TABLE_CAPACITY].map((n) => layoutFor(n, true)), layoutFor(0, false), { ...layoutFor(0, false), counselor: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true }, { ...layoutFor(0, false), wardrobe: true, dice: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true, dice: true }, { ...layoutFor(0, false), wardrobe: true, dice: true, gacha: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true, dice: true, gacha: true }, { ...layoutFor(0, false), wardrobe: true, dice: true, gacha: true, photo: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true, dice: true, gacha: true, photo: true }, { ...layoutFor(0, false), wardrobe: true, dice: true, gacha: true, photo: true, bossCorner: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true, dice: true, gacha: true, photo: true, bossCorner: true }];
const level = (s: FloorShape) => (typeof s === 'number' ? `built out ${s} rows` : `a long table for ${s.sides + (s.head ? 1 : 0)}`);
/** The long tables of the biggest layout, with their chairs either side. */
const TABLES = tableBoxes(layoutFor(TABLE_CAPACITY, true)).map((t, i) => ({ name: `long table ${i + 1}`, box: { minX: t.minX, maxX: t.maxX, minZ: t.axis - 1.7, maxZ: t.axis + 1.7 } }));

test('the main aisle and the ways off it are clear all the way, the main one at least 3.5 m wide', () => {
  const main = AISLES[0].box;
  assert.ok(main.maxX - main.minX >= 3.5, 'the main aisle is too narrow');
  for (const w of SHAPES) {
    const nav = officeNav(w);
    for (const { name, box } of AISLES) {
      const blocked = cells(box).filter(([x, z]) => !nav.walkable(x, z));
      assert.deepEqual(blocked, [], `${name} (${level(w)}): something stands in it at ${blocked.map((p) => `(${p})`).join(' ')}`);
    }
  }
});

test('the walking grid keeps round everything standing free on the floor', () => {
  const solid = [...FREESTANDING, { name: 'jukebox', box: { minX: JUKEBOX.x - JUKEBOX.depth / 2, maxX: JUKEBOX.x + JUKEBOX.depth / 2, minZ: JUKEBOX.z - JUKEBOX.width / 2, maxZ: JUKEBOX.z + JUKEBOX.width / 2 } }, { name: 'docs shelf', box: { minX: BOOKSHELF.x - BOOKSHELF.width / 2, maxX: BOOKSHELF.x + BOOKSHELF.width / 2, minZ: BOOKSHELF.z - BOOKSHELF.depth / 2, maxZ: BOOKSHELF.z + BOOKSHELF.depth / 2 } }];
  const nav = officeNav(0);
  for (const { name, box } of solid) {
    const open = cells(box).filter(([x, z]) => nav.walkable(x, z));
    assert.deepEqual(open, [], `${name}: the grid walks through it at ${open.map((p) => `(${p})`).join(' ')}`);
  }
});

test('nothing standing free is on top of anything else, an aisle or a spare bean bag', () => {
  const things = [
    ...FREESTANDING,
    ...PLACED_STATIONS.map((k) => ({ name: `${k.station} kiosk`, box: { minX: k.x - KIOSK.width / 2, maxX: k.x + KIOSK.width / 2, minZ: k.z - KIOSK.depth / 2 - KIOSK.stand - 0.35, maxZ: k.z + KIOSK.depth / 2 } })),
    // The spare bean bags and their lap desks, where they come out once every desk is taken.
    ...BEANBAGS.map((b) => {
      const pts = [deskPoint(b, -0.62, -1.1), deskPoint(b, 0.62, 0.64)];
      return { name: b.id, box: { minX: Math.min(pts[0][0], pts[1][0]), maxX: Math.max(pts[0][0], pts[1][0]), minZ: Math.min(pts[0][1], pts[1][1]), maxZ: Math.max(pts[0][1], pts[1][1]) } };
    }),
    ...AISLES,
    ...TABLES,
  ];
  const apart = (a: { name: string }, b: { name: string }) => (AISLES.includes(a as never) && AISLES.includes(b as never)) || (a.name.startsWith('long table') && b.name.startsWith('long table'));
  for (const [i, a] of things.entries()) for (const b of things.slice(i + 1)) if (!apart(a, b)) assert.ok(!overlap(a.box, b.box), `${a.name} and ${b.name} overlap`);
});

test('what stands free is in its zone: the reception desk (and the dispatcher machine, while it is up) in the info band, the racks by the west wall', () => {
  const zoneOf = { dispatcher: ZONES.info, 'machine room': ZONES.equipment, 'reception desk': ZONES.info, 'review desk': ZONES.info } as const;
  for (const { name, box } of FREESTANDING) {
    const z = zoneOf[name as keyof typeof zoneOf];
    assert.ok(z, `${name} has no zone`);
    const [cx, cz] = [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2];
    assert.ok(cx >= z.minX && cx <= z.maxX && cz >= z.minZ && cz <= z.maxZ, `${name} stands at (${cx.toFixed(1)}, ${cz.toFixed(1)}), outside its zone`);
  }
});

test("the equipment zone by the west wall holds the machine room out to its rope and the robot's desk along the wall, each used from open floor", () => {
  const zone = ZONES.equipment;
  const room = serverRoomBox();
  const desk = { minX: ROBOT.x - ROBOT.width / 2, maxX: ROBOT.x + ROBOT.width / 2, minZ: ROBOT.z - ROBOT.depth / 2, maxZ: ROBOT.z + ROBOT.depth / 2 };
  for (const [name, b] of [['the machine room', room], ["the robot's desk", desk]] as const) assert.ok(b.minX >= zone.minX && b.maxX <= zone.maxX && b.minZ >= zone.minZ && b.maxZ <= zone.maxZ, `${name} sticks out of the equipment zone`);
  assert.ok(!overlap(room, desk), "the robot's desk is on the machine room's floor");
  assert.ok(desk.maxZ - desk.minZ > desk.maxX - desk.minX, "the robot's desk stands out from the wall instead of along it");
  // Where you stand to use either is a body's width off both.
  for (const name of ['machine room', 'robot corner']) {
    const [x, z] = STOPS.find((s) => s.name === name)!.at;
    for (const [what, b] of [['the machine room', room], ["the robot's desk", desk]] as const) assert.ok(x < b.minX - 0.3 || x > b.maxX + 0.3 || z < b.minZ - 0.3 || z > b.maxZ + 0.3, `${name}: its spot (${x}, ${z}) is on ${what}`);
  }
});

test('every place you use something is in reach from the elevator, with no long way round', () => {
  for (const w of SHAPES) {
    const nav = officeNav(w);
    for (const { name, at } of stopsFor()) {
      const pts = nav.route(ELEVATOR_DOOR, at);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end[0] - at[0], end[1] - at[1]) < 0.75, `${name} (${level(w)}): nowhere to stand near (${at})`);
      for (let i = 1; i < pts.length; i++) assert.ok(nav.clearLine(pts[i - 1], pts[i]), `${name} (${level(w)}): no way through`);
      const straight = Math.hypot(at[0] - ELEVATOR_DOOR[0], at[1] - ELEVATOR_DOOR[1]);
      assert.ok(pathLength(pts) <= straight * 1.3 + 1.5, `${name} (${level(w)}): ${pathLength(pts).toFixed(1)} m to walk for ${straight.toFixed(1)} m as the crow flies`);
    }
  }
});

test("哆啦A梦's patch, with his body round it, is open floor on every kind of floor, off the aisles, the tables and what stands free, and in the lobby's overview", () => {
  const a = DORAEMON_AREA;
  const body = { minX: a.minX - 0.35, maxX: a.maxX + 0.35, minZ: a.minZ - 0.35, maxZ: a.maxZ + 0.35 };
  for (const w of SHAPES) {
    const nav = officeNav(w);
    const blocked = cells(body).filter(([x, z]) => !nav.walkable(x, z));
    assert.deepEqual(blocked, [], `${level(w)}: something stands in his patch at ${blocked.map((p) => `(${p})`).join(' ')}`);
  }
  for (const { name, box } of [...AISLES, ...FREESTANDING, ...TABLES]) assert.ok(!overlap(body, box), `his patch is on ${name}`);
  // In the lobby's frame with him on, with the room the perspective takes at the near (south) edge: the
  // frame's half width there is about 0.8 of its span's (measured in the browser for the overview's camera).
  const f = doraemonLobbyFrame;
  assert.ok(a.maxX + 0.35 - f.target[0] <= (f.span.x / 2) * 0.8 && a.maxZ <= f.target[2] + f.span.z / 2, "out of the lobby's overview");
});

test("the furniture props that stand on the floor keep off the aisles, what stands free and 哆啦A梦's patch", () => {
  const a = DORAEMON_AREA;
  const patch = { name: "哆啦A梦's patch", box: { minX: a.minX - 0.35, maxX: a.maxX + 0.35, minZ: a.minZ - 0.35, maxZ: a.maxZ + 0.35 } };
  for (const p of PROP_SPOTS.filter((p) => p.solid)) {
    const box = { minX: p.x - 0.45, maxX: p.x + 0.45, minZ: p.z - 0.45, maxZ: p.z + 0.45 };
    for (const { name, box: b } of [...AISLES, ...FREESTANDING, ...TABLES, patch]) assert.ok(!overlap(box, b), `${p.model} at (${p.x}, ${p.z}) is on ${name}`);
  }
});

test("a small team's overview takes in the info band north of its table too", () => {
  const workers = seatsOf(layoutFor(6, true)).map((deskId) => ({ deskId }) as never);
  const f = projectFrame(workers)!;
  for (const [name, x, z] of [['Linear whiteboard', WHITEBOARD.x, WHITEBOARD.z], ['dispatcher', CABINET.x, CABINET.z]] as const) {
    assert.ok(Math.abs(x - f.x) <= f.span.x / 2 && Math.abs(z - f.z) <= f.span.z / 2, `${name} is out of the picture`);
  }
});


test('the former slide location is continuous walkable floor on every office layout', () => {
  for (const shape of SHAPES) {
    const nav = officeNav(shape);
    assert.ok(nav.walkable(11.6, -8.6), `${level(shape)}: old slide location is blocked`);
    assert.ok(nav.clearLine([11.6, -10.1], [11.6, -7.1]), `${level(shape)}: old slide corridor is blocked`);
  }
});

test("the lobby's dressing corner stands against the west wall clear of everything, solid in the walking grid, its booth open to walk into and in reach", () => {
  // The lobby seats nobody, so the corner stands there (shared/wardrobe-room.ts).
  const lobby = wardrobeShape(layoutFor(0, false), WARDROBE_FLOOR);
  assert.ok(typeof lobby === 'object' && lobby.wardrobe, 'the corner stands in a lobby that seats nobody');
  const nav = officeNav(lobby);
  const zone = ZONES.dressing;
  const pieces = freestanding(true).filter((f) => f.name.startsWith('dressing room'));
  assert.deepEqual(pieces.map((p) => p.name).sort(), ['dressing room booth north panel', 'dressing room booth south panel', 'dressing room coat rack', 'dressing room wardrobe']);
  for (const { name, box } of pieces) {
    assert.ok(box.minX >= zone.minX && box.maxX <= zone.maxX && box.minZ >= zone.minZ && box.maxZ <= zone.maxZ, `${name} sticks out of the corner`);
    const open = cells(box).filter(([x, z]) => nav.walkable(x, z));
    assert.deepEqual(open, [], `${name}: the grid walks through it at ${open.map((p) => `(${p})`).join(' ')}`);
  }
  // The booth in front of the mirror, between its posts, and its doorstep are open floor.
  const [sx, sz] = WARDROBE_STAND;
  for (const [x, z] of [[sx, sz], [WARDROBE_BOOTH.frontX, sz], WARDROBE_DOORSTEP] as [number, number][]) assert.ok(nav.walkable(x, z), `(${x}, ${z}) is blocked`);
  // From the elevator, every place you use something and every pet's spot, round to its doorstep and straight in
  // from there, as the page walks you (features/wardrobe, player/collide.ts against the corner's panels, wardrobe
  // and coat rack), you get into the booth: the grid keeps 0.3 m off things, a body 0.32 m, and coming in at an
  // angle it catches on a post.
  const colliders = WARDROBE_BOXES.map(({ minX, maxX, minZ, maxZ, top }) => ({ minX, maxX, minZ, maxZ, top }));
  const busy = officeNav({ ...(lobby as object), counselor: true, dice: true } as FloorShape);
  const starts = [{ name: 'elevator', at: ELEVATOR_DOOR }, ...stopsFor(true, true, true).filter((s) => s.name !== 'dressing room'), ...OVERVIEW_SPOTS.map((at) => ({ name: `pet's spot (${at})`, at }))];
  for (const { name, at } of starts) {
    const way = [...busy.route(at, WARDROBE_DOORSTEP), ...busy.route(WARDROBE_DOORSTEP, WARDROBE_STAND).slice(1)];
    const body = { pos: new THREE.Vector3(at[0], 0, at[1]), colliders, grounded: true, stepOffset: 0 };
    for (const [x, z] of way.slice(1)) {
      for (let frame = 0; frame < 900 && Math.hypot(x - body.pos.x, z - body.pos.z) >= 0.25; frame++) {
        const d = Math.hypot(x - body.pos.x, z - body.pos.z);
        const step = Math.min(d, 4.6 / 60);
        stepTo(body, body.pos.x + ((x - body.pos.x) / d) * step, body.pos.z);
        stepTo(body, body.pos.x, body.pos.z + ((z - body.pos.z) / d) * step);
      }
    }
    assert.ok(Math.hypot(body.pos.x - sx, body.pos.z - sz) < 0.25, `from the ${name}, walking in stops at (${body.pos.x.toFixed(2)}, ${body.pos.z.toFixed(2)}), short of the booth`);
  }
  // Nothing else of the floor's stands in it: the aisles, the machine room, the counselor's corner, the props, 哆啦A梦's patch.
  const a = DORAEMON_AREA;
  const others = [...AISLES, ...FREESTANDING, ...COUNSELOR_BOXES.map((box) => ({ name: "the counselor's corner", box })), { name: "哆啦A梦's patch", box: { minX: a.minX - 0.35, maxX: a.maxX + 0.35, minZ: a.minZ - 0.35, maxZ: a.maxZ + 0.35 } }, ...PROP_SPOTS.filter((p) => p.solid).map((p) => ({ name: p.model, box: { minX: p.x - 0.45, maxX: p.x + 0.45, minZ: p.z - 0.45, maxZ: p.z + 0.45 } }))];
  for (const { name, box } of others) assert.ok(!overlap(zone, box), `the dressing corner is on ${name}`);
  // The pets don't lie down in it, and every place they do is open floor there.
  for (const [x, z] of OVERVIEW_SPOTS) {
    assert.ok(x < zone.minX - 0.5 || x > zone.maxX + 0.5 || z < zone.minZ - 0.5 || z > zone.maxZ + 0.5, `a pet lies down at (${x}, ${z}), in the dressing corner`);
    assert.ok(nav.walkable(x, z), `a pet's spot (${x}, ${z}) is blocked in the lobby`);
  }
  // Its booth is in reach from the elevator, with every other place you use (the ladder beside it among them).
  const stops = stopsFor(false, true);
  assert.ok(stops.some((s) => s.name === 'dressing room'), 'the booth is a place you use');
  for (const { name, at } of stops) {
    const pts = nav.route(ELEVATOR_DOOR, at);
    const end = pts[pts.length - 1];
    assert.ok(Math.hypot(end[0] - at[0], end[1] - at[1]) < 0.75, `${name}: nowhere to stand near (${at})`);
    for (let i = 1; i < pts.length; i++) assert.ok(nav.clearLine(pts[i - 1], pts[i]), `${name}: no way through`);
    const straight = Math.hypot(at[0] - ELEVATOR_DOOR[0], at[1] - ELEVATOR_DOOR[1]);
    assert.ok(pathLength(pts) <= straight * 1.3 + 1.5, `${name}: ${pathLength(pts).toFixed(1)} m to walk for ${straight.toFixed(1)} m as the crow flies`);
  }
  // The counselor's armchairs by the west windows stay as easy to walk to, from the south of the floor too (the tea counter).
  const withHer = officeNav({ ...(lobby as object), counselor: true } as FloorShape);
  for (const from of [ELEVATOR_DOOR, [-15.7, 10.9] as [number, number]]) {
    const pts = withHer.route(from, COUNSELOR_PLACE.stand);
    const straight = Math.hypot(COUNSELOR_PLACE.stand[0] - from[0], COUNSELOR_PLACE.stand[1] - from[1]);
    assert.ok(pathLength(pts) <= straight * 1.3 + 1.5, `the counselor from (${from}): ${pathLength(pts).toFixed(1)} m to walk for ${straight.toFixed(1)} m as the crow flies`);
  }
  // A lobby that seats people (the visitor office's), and every other floor, have no corner.
  assert.equal(wardrobeStands(layoutFor(3, false), WARDROBE_FLOOR), false, 'the corner stands in a lobby with a table');
  assert.equal(wardrobeStands(layoutFor(6, true), 'herdr-project-1'), false, 'the corner stands on a project floor');
  assert.equal(wardrobeStands(0, WARDROBE_FLOOR), false, 'the corner stands among the desks');
});

test("the lobby's dice table stands in the open floor clear of everything, solid in the walking grid, its chairs to get up from and its spot in reach", () => {
  // The lobby as the office lays it out (a table for nobody), and nowhere else.
  const bare = diceTable(DICE_FLOOR, layoutFor(0, false));
  assert.equal(bare.dice, true, 'the lobby has the dice table');
  assert.equal(diceTable('herdr-project-1', layoutFor(6, true)).dice, undefined, 'a project floor has none');
  // Seating nobody, the herdr office's lobby has the dressing room by the west wall too.
  const lobby = wardrobeShape(bare, WARDROBE_FLOOR) as TableLayout;
  assert.equal(lobby.wardrobe, true, 'the dressing room stands there too');
  // The visitor office's lobby seats its demo team at the first long table: as long as one table gets, it keeps clear.
  const seated = diceTable(DICE_FLOOR, layoutFor(TABLE.perTable + 1, true));
  const pieces = freestanding(false, true).filter((f) => f.name.startsWith('dice'));
  assert.equal(pieces.length, 5, 'the table and its four chairs');
  for (const shape of [lobby, { ...lobby, counselor: true }, seated]) {
    const nav = officeNav(shape);
    for (const t of tableBoxes(shape)) {
      const way = { minX: t.minX - 0.8, maxX: t.maxX + 0.8, minZ: t.minZ - 2, maxZ: t.maxZ + 2 };
      for (const { name, box } of pieces) assert.ok(!overlap(box, way), `the ${name} is in the way of the long table's chairs`);
    }
    for (const { name, box } of pieces) {
      const open = cells(box).filter(([x, z]) => nav.walkable(x, z));
      assert.deepEqual(open, [], `${name}: the grid walks through it at ${open.map((p) => `(${p})`).join(' ')}`);
      const w = ZONES.play;
      assert.ok(box.minX >= w.minX && box.maxX <= w.maxX && box.minZ >= w.minZ && box.maxZ <= w.maxZ, `${name} is out of the play island`);
    }
    // Every place you use, the table's spot among them, is in reach from the elevator.
    for (const { name, at } of stopsFor(!!shape.counselor, !!shape.wardrobe, true)) {
      const pts = nav.route(ELEVATOR_DOOR, at);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end[0] - at[0], end[1] - at[1]) < 0.75, `${name}: nowhere to stand near (${at})`);
      for (let i = 1; i < pts.length; i++) assert.ok(nav.clearLine(pts[i - 1], pts[i]), `${name}: no way through`);
      const straight = Math.hypot(at[0] - ELEVATOR_DOOR[0], at[1] - ELEVATOR_DOOR[1]);
      assert.ok(pathLength(pts) <= straight * 1.3 + 1.5, `${name}: ${pathLength(pts).toFixed(1)} m to walk for ${straight.toFixed(1)} m as the crow flies`);
    }
    // Getting up from a chair, you step back onto open floor.
    for (const c of DICE_CHAIRS) {
      const seat = SEATING_BY_ID.get(c.id)!;
      assert.equal(seat.dice, true, `${c.id} is a dice table chair`);
      const p = seatPlace(seat, 0);
      const off: [number, number] = [p.x + Math.sin(p.rotY) * p.out, p.z + Math.cos(p.rotY) * p.out];
      assert.ok(nav.walkable(...off), `${c.id}: getting up lands at (${off}), not on open floor`);
    }
  }
  // Nothing else of the floor stands there: the aisles, what stands free, the dressing room, the counselor's corner, the props, 哆啦A梦's patch.
  const a = DORAEMON_AREA;
  const others = [...AISLES, ...FREESTANDING, { name: 'the dressing room', box: ZONES.dressing }, ...COUNSELOR_BOXES.map((box) => ({ name: "the counselor's corner", box })), { name: "哆啦A梦's patch", box: { minX: a.minX - 0.35, maxX: a.maxX + 0.35, minZ: a.minZ - 0.35, maxZ: a.maxZ + 0.35 } }, ...PROP_SPOTS.filter((p) => p.solid).map((p) => ({ name: p.model, box: { minX: p.x - 0.45, maxX: p.x + 0.45, minZ: p.z - 0.45, maxZ: p.z + 0.45 } }))];
  for (const piece of pieces) for (const { name, box } of others) assert.ok(!overlap(piece.box, box), `the ${piece.name} is on ${name}`);
  // The pets lie down clear of it, a body's length off.
  for (const [x, z] of OVERVIEW_SPOTS) assert.ok(Math.hypot(x - DICE_TABLE.x, z - DICE_TABLE.z) > 2, `a pet lies down at (${x}, ${z}), at the dice table`);
  // The island's round rug lies in the play zone, with the table and every chair standing on it.
  const r = ISLAND_RUG;
  const p = ZONES.play;
  assert.ok(r.x - r.radius >= p.minX && r.x + r.radius <= p.maxX && r.z - r.radius >= p.minZ && r.z + r.radius <= p.maxZ, "the island's rug is out of the play zone");
  for (const [name, x, z] of [['table', DICE_TABLE.x, DICE_TABLE.z], ...DICE_CHAIRS.map((c) => [c.id, c.x, c.z] as const)] as const) assert.ok(Math.hypot(x - r.x, z - r.z) < r.radius, `the ${name} is off the rug`);
});

test("the lobby's capsule machine and coin jar stand clear of everything, solid in the walking grid, the machine's spot and every other place in reach", () => {
  // The real office's lobby as it lays it out, and nowhere else: not a project floor, not a lobby whose long table's chairs would reach them.
  const bare = gachaTable(GACHA_FLOOR, diceTable(DICE_FLOOR, layoutFor(0, false)));
  assert.equal(bare.gacha, true, 'the lobby has them');
  assert.equal(gachaTable('herdr-project-1', layoutFor(6, true)).gacha, undefined, 'a project floor has none');
  // The lobby as the office lays it out, with whatever of the dressing room stands there too.
  const lobby = { ...bare, wardrobe: true } as TableLayout;
  const pieces = freestanding(false, false, true).filter((f) => f.name === 'capsule machine' || f.name === 'coin jar');
  assert.deepEqual(pieces.map((p) => p.name).sort(), ['capsule machine', 'coin jar']);
  for (const shape of [lobby, { ...lobby, counselor: true }]) {
    const nav = officeNav(shape);
    for (const { name, box } of pieces) {
      const open = cells(box).filter(([x, z]) => nav.walkable(x, z));
      assert.deepEqual(open, [], `${name}: the grid walks through it at ${open.map((p) => `(${p})`).join(' ')}`);
    }
    assert.ok(nav.walkable(...GACHA_STAND), "the machine's spot is open floor");
    // Every place you use, the machine's spot and the dressing room's among them, is in reach from the elevator.
    const stops = stopsFor(!!shape.counselor, !!shape.wardrobe, true, true);
    assert.ok(stops.some((s) => s.name === 'capsule machine'), 'the machine is a place you use');
    for (const { name, at } of stops) {
      const pts = nav.route(ELEVATOR_DOOR, at);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end[0] - at[0], end[1] - at[1]) < 0.75, `${name}: nowhere to stand near (${at})`);
      for (let i = 1; i < pts.length; i++) assert.ok(nav.clearLine(pts[i - 1], pts[i]), `${name}: no way through`);
      const straight = Math.hypot(at[0] - ELEVATOR_DOOR[0], at[1] - ELEVATOR_DOOR[1]);
      assert.ok(pathLength(pts) <= straight * 1.3 + 1.5, `${name}: ${pathLength(pts).toFixed(1)} m to walk for ${straight.toFixed(1)} m as the crow flies`);
    }
  }
  // Nothing else of the floor stands there: the aisles, what stands free (the dressing room, the dice table), the counselor's corner, the props, 哆啦A梦's patch.
  const a = DORAEMON_AREA;
  const others = [...AISLES, ...freestanding(!!lobby.wardrobe, true), ...COUNSELOR_BOXES.map((box) => ({ name: "the counselor's corner", box })), { name: "哆啦A梦's patch", box: { minX: a.minX - 0.35, maxX: a.maxX + 0.35, minZ: a.minZ - 0.35, maxZ: a.maxZ + 0.35 } }, ...PROP_SPOTS.filter((p) => p.solid).map((p) => ({ name: p.model, box: { minX: p.x - 0.45, maxX: p.x + 0.45, minZ: p.z - 0.45, maxZ: p.z + 0.45 } }))];
  for (const piece of pieces) for (const { name, box } of others) assert.ok(!overlap(piece.box, box), `the ${piece.name} is on ${name}`);
  // The pets lie down clear of them, a body's length off.
  for (const [x, z] of OVERVIEW_SPOTS) for (const t of [GACHA_MACHINE, COIN_JAR]) assert.ok(Math.hypot(x - t.x, z - t.z) > 1.5, `a pet lies down at (${x}, ${z}), at the capsule machine`);
});

test("the lobby's photo booth stands in the open floor clear of everything, its walls solid, its inside open to walk into, its rug and its wall of photos in reach", () => {
  // The lobby as the office lays it out, and nowhere else: not a project floor, nor the visitor office (shared/photo-booth.ts photoTable).
  const lobby = wardrobeShape(bossCornerTable(BOSS_CORNER_FLOOR, photoTable(PHOTO_FLOOR, gachaTable(GACHA_FLOOR, diceTable(DICE_FLOOR, layoutFor(0, false))))), WARDROBE_FLOOR) as TableLayout;
  assert.equal(lobby.photo, true, 'the lobby has the photo booth');
  assert.equal(photoTable('herdr-project-1', layoutFor(6, true)).photo, undefined, 'a project floor has none');
  const pieces = freestanding(false, false, false, true).filter((f) => f.name.startsWith('photo booth'));
  assert.equal(pieces.length, 3, 'its back wall and two side walls');
  const w = ZONES.work;
  for (const { name, box } of pieces) assert.ok(box.minX >= w.minX && box.maxX <= w.maxX && box.minZ >= w.minZ && box.maxZ <= w.maxZ, `${name} is out of the open floor`);
  // Seating a whole first table (were the lobby ever to seat people), its chairs keep clear of the booth.
  for (const t of tableBoxes(layoutFor(TABLE.perTable + 1, true)).slice(0, 1)) {
    const way = { minX: t.minX - 0.8, maxX: t.maxX + 0.8, minZ: t.minZ - 2, maxZ: t.maxZ + 2 };
    for (const { name, box } of pieces) assert.ok(!overlap(box, way), `the ${name} is in the way of the first long table's chairs`);
  }
  for (const shape of [lobby, { ...lobby, counselor: true }]) {
    const nav = officeNav(shape);
    // Its walls can't be walked through: not in from behind, nor from the wall of photos, nor across from side to side.
    const { x, z, width, depth } = PHOTO_BOOTH;
    for (const [from, to] of [[[x, z + depth / 2 + 0.8], PHOTO_STAND], [PHOTO_WALL_STAND, PHOTO_STAND], [[x - width / 2 - 0.8, z], [x + width / 2 + 0.8, z]]] as [number, number][][])
      assert.ok(!nav.clearLine(from, to), `a walk from (${from}) to (${to}) goes through the booth's walls`);
    // Its inside is open floor, in through its open front.
    for (const at of [PHOTO_STAND, [x, PHOTO_INSIDE.minZ + 0.3]] as [number, number][]) assert.ok(nav.walkable(...at), `(${at}) in the booth is blocked`);
    assert.ok(inBooth(...PHOTO_STAND), 'the rug is inside');
    // Every place you use, the booth's rug and its wall of photos among them, is in reach from the elevator with no long way round.
    const stops = stopsFor(!!shape.counselor, true, true, true, true, true);
    assert.ok(stops.some((s) => s.name === 'photo booth') && stops.some((s) => s.name === 'photo wall'), 'the rug and the wall are places you use');
    for (const { name, at } of stops) {
      const pts = nav.route(ELEVATOR_DOOR, at);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end[0] - at[0], end[1] - at[1]) < 0.75, `${name}: nowhere to stand near (${at})`);
      for (let i = 1; i < pts.length; i++) assert.ok(nav.clearLine(pts[i - 1], pts[i]), `${name}: no way through`);
      const straight = Math.hypot(at[0] - ELEVATOR_DOOR[0], at[1] - ELEVATOR_DOOR[1]);
      assert.ok(pathLength(pts) <= straight * 1.3 + 1.5, `${name}: ${pathLength(pts).toFixed(1)} m to walk for ${straight.toFixed(1)} m as the crow flies`);
    }
  }
  // Nothing else of the floor stands there: the aisles, what stands free (the dice table, the capsule machine and the boss's corner too), the dressing room, the counselor's corner, the props, 哆啦A梦's patch.
  const a = DORAEMON_AREA;
  const others = [...AISLES, ...freestanding(false, true, true, false, true), { name: 'the dressing room', box: ZONES.dressing }, ...COUNSELOR_BOXES.map((box) => ({ name: "the counselor's corner", box })), { name: "哆啦A梦's patch", box: { minX: a.minX - 0.35, maxX: a.maxX + 0.35, minZ: a.minZ - 0.35, maxZ: a.maxZ + 0.35 } }, ...PROP_SPOTS.filter((p) => p.solid).map((p) => ({ name: p.model, box: { minX: p.x - 0.45, maxX: p.x + 0.45, minZ: p.z - 0.45, maxZ: p.z + 0.45 } }))];
  const booth = { minX: PHOTO_BOOTH.x - PHOTO_BOOTH.width / 2, maxX: PHOTO_BOOTH.x + PHOTO_BOOTH.width / 2, minZ: PHOTO_BOOTH.z - PHOTO_BOOTH.depth / 2, maxZ: PHOTO_BOOTH.z + PHOTO_BOOTH.depth / 2 };
  for (const { name, box } of others) assert.ok(!overlap(booth, box), `the photo booth is on ${name}`);
  // The pets lie down clear of it, a body's length off.
  for (const [px, pz] of OVERVIEW_SPOTS) assert.ok(px < booth.minX - 1 || px > booth.maxX + 1 || pz < booth.minZ - 1 || pz > booth.maxZ + 1, `a pet lies down at (${px}, ${pz}), at the photo booth`);
});

test("the lobby's boss corner stands by the south wall west of the stairs clear of everything, solid in the walking grid, in sight from the elevator and its places in reach", () => {
  // The herdr office's lobby as it lays it out, and nowhere else.
  const bare = bossCornerTable(BOSS_CORNER_FLOOR, photoTable(PHOTO_FLOOR, gachaTable(GACHA_FLOOR, diceTable(DICE_FLOOR, layoutFor(0, false)))));
  assert.equal(bare.bossCorner, true, 'the lobby has the corner');
  assert.equal(bossCornerTable('herdr-project-1', layoutFor(6, true)).bossCorner, undefined, 'a project floor has none');
  const lobby = { ...bare, wardrobe: true } as TableLayout;
  // Seating its team at a long table, the lobby keeps the corner too (the tables, as many as there can be, stop well north of it: see below).
  const seated = bossCornerTable(BOSS_CORNER_FLOOR, photoTable(PHOTO_FLOOR, gachaTable(GACHA_FLOOR, diceTable(DICE_FLOOR, layoutFor(TABLE.perTable + 1, true)))));
  const pieces = freestanding(false, false, false, false, true).filter((f) => f.name.startsWith('boss corner'));
  assert.deepEqual(pieces.map((p) => p.name).sort(), ['boss corner armchair', 'boss corner chess chair', 'boss corner chess chair', 'boss corner chess table', 'boss corner floor lamp']);
  for (const [i, a] of pieces.entries()) for (const b of pieces.slice(i + 1)) assert.ok(!overlap(a.box, b.box), `the ${a.name} and the ${b.name} overlap`);
  // By the south wall and none of it in the wall, a body's width west of the foot of the stairs.
  const s = ZONES.south;
  const stairs = AISLES.find((a) => a.name === 'foot of the stairs')!.box;
  for (const { name, box } of pieces) assert.ok(box.minX >= s.minX && box.maxX <= stairs.minX - 0.3 && box.minZ >= s.minZ && box.maxZ <= FLOOR.maxZ, `the ${name} is out of its place by the south wall`);
  const r = BOSS_RUG;
  assert.ok(r.x - r.radius >= s.minX && r.x + r.radius <= s.maxX && r.z - r.radius >= s.minZ && r.z + r.radius <= FLOOR.maxZ, 'its rug is out of its place by the south wall, or out on the balcony');
  for (const shape of [lobby, { ...lobby, counselor: true }, seated]) {
    const nav = officeNav(shape);
    for (const { name, box } of pieces) {
      const open = cells(box).filter(([x, z]) => nav.walkable(x, z));
      assert.deepEqual(open, [], `${name}: the grid walks through it at ${open.map((p) => `(${p})`).join(' ')}`);
    }
    // Every place you use, the armchair's and the chess table's among them, is in reach from the elevator.
    const stops = stopsFor(!!shape.counselor, !!shape.wardrobe, !!shape.dice, !!shape.gacha, !!shape.photo, true);
    assert.deepEqual(stops.filter((p) => BOSS_CORNER_STOPS.includes(p)).map((p) => p.name), ['corner armchair', 'chess table']);
    for (const { name, at } of stops) {
      const pts = nav.route(ELEVATOR_DOOR, at);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end[0] - at[0], end[1] - at[1]) < 0.75, `${name}: nowhere to stand near (${at})`);
      for (let i = 1; i < pts.length; i++) assert.ok(nav.clearLine(pts[i - 1], pts[i]), `${name}: no way through`);
      const straight = Math.hypot(at[0] - ELEVATOR_DOOR[0], at[1] - ELEVATOR_DOOR[1]);
      assert.ok(pathLength(pts) <= straight * 1.3 + 1.5, `${name}: ${pathLength(pts).toFixed(1)} m to walk for ${straight.toFixed(1)} m as the crow flies`);
    }
  }
  // Nothing else of the floor stands there: the aisles, what else stands free (the photo booth too), the long tables with their chairs, the counselor's corner, the props, the docs shelf, 哆啦A梦's patch.
  const a = DORAEMON_AREA;
  const props = PROP_SPOTS.filter((p) => p.solid).map((p) => ({ name: p.model, box: { minX: p.x - 0.45, maxX: p.x + 0.45, minZ: p.z - 0.45, maxZ: p.z + 0.45 } }));
  const others = [...AISLES, ...freestanding(true, true, true, true), ...TABLES, ...COUNSELOR_BOXES.map((box) => ({ name: "the counselor's corner", box })), { name: "哆啦A梦's patch", box: { minX: a.minX - 0.35, maxX: a.maxX + 0.35, minZ: a.minZ - 0.35, maxZ: a.maxZ + 0.35 } }, ...props, { name: 'docs shelf', box: { minX: BOOKSHELF.x - BOOKSHELF.width / 2, maxX: BOOKSHELF.x + BOOKSHELF.width / 2, minZ: BOOKSHELF.z - BOOKSHELF.depth / 2, maxZ: BOOKSHELF.z + BOOKSHELF.depth / 2 } }];
  for (const piece of pieces) for (const { name, box } of others) assert.ok(!overlap(piece.box, box), `the ${piece.name} is on ${name}`);
  // The pets lie down clear of it, a body's length off.
  for (const [x, z] of OVERVIEW_SPOTS) for (const { name, box } of pieces) assert.ok(Math.hypot(Math.max(box.minX - x, 0, x - box.maxX), Math.max(box.minZ - z, 0, z - box.maxZ)) > 1.5, `a pet lies down at (${x}, ${z}), at the ${name}`);
  // Out of the elevator you see the armchair across the room: nothing else standing free is on the line to it.
  const [ex, ez] = ELEVATOR_DOOR;
  const sight = Array.from({ length: 300 }, (_, i): [number, number] => [ex + ((BOSS_ARMCHAIR.x - ex) * i) / 299, ez + ((BOSS_ARMCHAIR.z - ez) * i) / 299]);
  for (const { name, box } of [...freestanding(true, true, true, true), ...COUNSELOR_BOXES.map((box) => ({ name: "the counselor's corner", box })), ...props]) {
    const on = sight.find(([x, z]) => x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ);
    assert.equal(on, undefined, `${name} stands between the elevator and the armchair, at (${on})`);
  }
});
