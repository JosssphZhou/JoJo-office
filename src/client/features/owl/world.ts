// Where the owl lives and goes on an office floor: its perch beside the boss's desk in the loft, a
// place on that desk to wait with a letter, the way out of the loft and of the building, a place on
// each employee's desk, the circle over the PR board, and the dispatcher machine's letter box. All worked out from the shared layout and
// the desks as they're drawn, so a change to either moves the owl with it.
import * as THREE from 'three';
import { BALCONY_DOOR, BOARDS, FLOOR, LOFT, STAIRS, STATIONS } from '../../../shared/layout';
import { MAILBOX } from '../../../shared/mailbox';
import type { OwlErrand, OwlStop } from '../../../shared/protocol/owl';
import { mesh, toon } from '../../world/toon';
import type { DeskView } from '../../world/types';
import type { Places, Spot } from './flight';

import { BOSS_DESK, BOSS_PERCH, bossPoint } from '../../../shared/boss-loft';

export const PERCH = BOSS_PERCH;

/** On the perch, looking out through the glass over the desks. */
export const PERCH_SPOT: Spot = { at: new THREE.Vector3(PERCH.x, LOFT.y + PERCH.bar + 0.03, PERCH.z), yaw: -Math.PI / 2 };

/** On the boss's desk, at the corner nearest the chair, facing the chair: where it waits with a letter. */
export const WAIT_SPOT: Spot = { at: new THREE.Vector3(bossPoint(-1.03, 0.22).x, LOFT.y + 0.83, bossPoint(-1.03, 0.22).z), yaw: BOSS_DESK.rotY + 0.3 };

/** Where the letter it waits with lies: in front of it, toward the chair, clear of the books and keyboard the boss's office puts on the desk. */
export const WAIT_LETTER = { at: new THREE.Vector3(bossPoint(-0.76, 0.45).x, LOFT.y + 0.83, bossPoint(-0.76, 0.45).z), yaw: BOSS_DESK.rotY - 0.2 };

/** The loft's door at the top of the stairs (its west wall, south end), inside and out. */
const DOOR_Z = (STAIRS.minZ + FLOOR.maxZ) / 2;
const LOFT_DOOR = [new THREE.Vector3(14, LOFT.y + 1.7, 8.5), new THREE.Vector3(11.3, LOFT.y + 1.6, 9.5), new THREE.Vector3(LOFT.minX + 1.2, LOFT.y + 1.5, DOOR_Z - 0.2), new THREE.Vector3(LOFT.minX - 0.2, LOFT.y + 1.3, DOOR_Z), new THREE.Vector3(LOFT.minX - 1.8, LOFT.y + 1.1, DOOR_Z - 0.4)];

/** Down the stairs' length and out of the balcony door, then up and away over the street. */
const BX = BALCONY_DOOR.u;
/** Just inside the balcony door: where it comes back into sight, called home from out of the building. */
export const BALCONY_IN = new THREE.Vector3(BX + 1.6, 1.9, FLOOR.maxZ - 1.4);
const AWAY = [
  new THREE.Vector3(2, 3.1, 11.2),
  BALCONY_IN,
  new THREE.Vector3(BX, 1.6, FLOOR.maxZ - 0.2),
  new THREE.Vector3(BX - 0.3, 1.9, FLOOR.maxZ + 2.2),
  new THREE.Vector3(BX - 0.8, 4.5, FLOOR.maxZ + 6),
  new THREE.Vector3(BX - 1.2, 8, FLOOR.maxZ + 11),
];

/** The circle over the PR board's kiosk and the board itself. */
const pulls = STATIONS.find((s) => s.station === 'pulls')!;
const BOARD = { at: new THREE.Vector3((pulls.x + BOARDS.pulls.x) / 2, BOARDS.pulls.y + 1.3, pulls.z + 1.6), radius: 1.5 };

/** On top of the dispatcher machine's letter box, at its front edge, facing the way its slot does: where it takes a posted letter. */
const MAILBOX_SPOT: Spot = { at: new THREE.Vector3(MAILBOX.x + Math.sin(MAILBOX.rotY) * 0.08, MAILBOX.height, MAILBOX.z + Math.cos(MAILBOX.rotY) * 0.08), yaw: MAILBOX.rotY };

const v = new THREE.Vector3();
const q = new THREE.Quaternion();

/**
 * A place on a desk for an errand, clear of the laptop: a delivery on its left (as the employee sees
 * it), with the letter put down in front, toward the employee; a review on its right, nearer the
 * employee, turned to see the screen. Smaller owls take the places further along the desk.
 */
export function deskSpot(desk: DeskView, errand: OwlErrand, helper: number): Spot {
  desk.laptopAnchor.getWorldPosition(v);
  desk.group.getWorldQuaternion(q);
  // The desk's own axes: its +x along its length, its +z toward the employee.
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q).setY(0).normalize();
  const toward = new THREE.Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize();
  const facing = (at: THREE.Vector3, look: THREE.Vector3) => Math.atan2(look.x - at.x, look.z - at.z);
  if (errand === 'review') {
    const at = v.clone().addScaledVector(right, 0.74).addScaledVector(toward, 0.22);
    return { at, yaw: facing(at, v.clone().addScaledVector(toward, 0.1)) };
  }
  const along = -0.78 - helper * 0.12;
  const at = v.clone().addScaledVector(right, along).addScaledVector(toward, -0.02);
  const letterAt = v.clone().addScaledVector(right, along + 0.12).addScaledVector(toward, 0.32);
  // Toward the employee's chair.
  const yaw = facing(at, v.clone().addScaledVector(toward, 0.9));
  return { at, yaw, letter: { at: letterAt, yaw: yaw + 0.35 } };
}

/** The floor's places for the flight, with home where the owl rests now. */
export function officePlaces(home: Spot, desks: () => Map<string, DeskView>): Places {
  return {
    home,
    loftDoor: LOFT_DOOR,
    away: AWAY,
    board: BOARD,
    mailbox: MAILBOX_SPOT,
    desk(stop: OwlStop, errand: OwlErrand, helper: number) {
      const d = stop.deskId ? desks().get(stop.deskId) : undefined;
      return d && d.laptopAnchor.parent ? deskSpot(d, errand, helper) : null;
    },
  };
}

/** The perch stand: a round foot, a turned post and a padded bar, in the loft's wood. */
export function perchStand(): THREE.Group {
  const g = new THREE.Group();
  const wood = toon('#9c6b43');
  const dark = toon('#6f4a2e');
  g.add(mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.06, 16), dark, 0, 0.03, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.035, 0.045, PERCH.bar - 0.04, 10), wood, 0, PERCH.bar / 2, 0));
  g.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), dark, 0, PERCH.bar * 0.55, 0));
  const bar = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.62, 10), wood, 0, PERCH.bar, 0);
  bar.rotation.z = Math.PI / 2;
  g.add(bar);
  for (const s of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.042, 10, 8), dark, s * 0.31, PERCH.bar, 0));
  // A wrap of green felt where it stands.
  const felt = mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.22, 10), toon('#2d6a4f'), 0, PERCH.bar, 0);
  felt.rotation.z = Math.PI / 2;
  g.add(felt);
  // Where the owl sits, never drawn: the aim lands on the perch there with no owl on it (no main conversation),
  // as it would on the owl, so E by the perch still says the main conversation can't be found.
  const seat = new THREE.MeshBasicMaterial({ visible: false });
  seat.userData.outlineParameters = { visible: false };
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.5), seat);
  hit.position.y = PERCH.bar + 0.3;
  g.add(hit);
  g.position.set(PERCH.x, LOFT.y, PERCH.z);
  g.rotation.y = PERCH_SPOT.yaw;
  return g;
}

/** Whether someone at `at` is up in the loft, where the owl turns its head to them. */
export const inLoft = (at: THREE.Vector3) => at.x > LOFT.minX && at.x < LOFT.maxX && at.z > LOFT.minZ && at.z < LOFT.maxZ && at.y > LOFT.y - 0.5 && at.y < LOFT.y + LOFT.height;
