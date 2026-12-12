import * as THREE from 'three';
import { BOSS_ARMCHAIR, BOSS_CORNER_BOXES, BOSS_RUG, CHESS_CHAIR, CHESS_CHAIRS, CHESS_TABLE, FLOOR_LAMP } from '../../../shared/boss-corner';
import { fitted } from '../../features/bossoffice/kenney';
import { armchair } from '../../features/counselor/place';
import type { Collider, Interactable } from '../types';
import { chessBoard, chessChair, chessTable } from './chess';
import type { Fixture } from './fixture';
import { seatable } from './seats';

// The lobby's boss's corner (shared/boss-corner.ts has where everything stands): the counselor's armchair against the
// south wall turned out to the room, upstream's chess table with its board and a chair either side (chess.ts), and
// Kenney's floor lamp and round rug. Nothing in it does anything of its own: its three seats are the office's (SEATING,
// features/seating). Built on every floor of the office and put up only where the floor's shape says it stands
// (bossCornerTable: the herdr office's lobby), as the dice table is.

/** Out where nobody walks: what's in the way of it on a floor without it. */
const AWAY = { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 };
/** The chess chairs' shells, west and east: upstream's two colors. */
const CHAIR_COLORS = ['#e76f51', '#2a9d8f'];

export const bossCorner: Fixture = () => {
  const group = new THREE.Group();
  group.name = 'boss-corner';
  const seats: Interactable[] = [];

  const chair = armchair();
  chair.position.set(BOSS_ARMCHAIR.x, 0, BOSS_ARMCHAIR.z);
  chair.rotation.y = BOSS_ARMCHAIR.rotY;
  group.add(chair);
  seatable(chair, BOSS_ARMCHAIR.id, BOSS_ARMCHAIR.reach, seats);

  const table = chessTable();
  table.position.set(CHESS_TABLE.x, 0, CHESS_TABLE.z);
  // The board's White side toward the west chair.
  const board = chessBoard();
  board.position.set(CHESS_TABLE.x, CHESS_TABLE.height, CHESS_TABLE.z);
  board.rotation.y = -Math.PI / 2;
  group.add(table, board);
  CHESS_CHAIRS.forEach((c, i) => {
    const seat = chessChair(CHAIR_COLORS[i]);
    seat.position.set(c.x, 0, c.z);
    seat.rotation.y = c.rotY;
    group.add(seat);
    seatable(seat, c.id, CHESS_CHAIR.reach, seats);
  });

  // The lamp in the office's own colors; the rug a slate blue with a darker edge, lying flat with nothing to bump into.
  const lamp = fitted('prop-lampRoundFloor', { h: FLOOR_LAMP.height });
  if (lamp) {
    lamp.position.set(FLOOR_LAMP.x, 0, FLOOR_LAMP.z);
    group.add(lamp);
  }
  const rug = fitted('prop-rugRound', { w: BOSS_RUG.radius * 2, d: BOSS_RUG.radius * 2, colors: { carpet: '#5b6c8f', carpetDarker: '#44536f' } });
  if (rug) {
    rug.position.set(BOSS_RUG.x, 0.012, BOSS_RUG.z);
    rug.traverse((o) => ((o as THREE.Mesh).castShadow = false));
    group.add(rug);
  }

  const colliders: Collider[] = BOSS_CORNER_BOXES.map(({ minX, maxX, minZ, maxZ, top }) => ({ minX, maxX, minZ, maxZ, top }));
  const placed = colliders.map((c) => ({ ...c }));
  return {
    group,
    colliders,
    interactables: seats,
    setTable(shape) {
      const on = !!shape?.bossCorner;
      group.visible = on;
      for (const it of seats) it.off = !on;
      colliders.forEach((c, i) => Object.assign(c, on ? placed[i] : AWAY));
    },
  };
};
