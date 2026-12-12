// The things Courier has about him, built in code like he is: the flight kit (on his head when he flies,
// on yours when the pocket gives you one), and the gadgets he pulls out of his pocket to hold up: a little
// copter, a little Floor Portal and the shrink light. Each hangs from its middle, to sit in his hand.

import * as THREE from 'three';
import type { DoraemonGadget } from '../../../shared/doraemon';
import { mesh, toon } from '../../world/toon';
import { COLORS } from './model';

/** A flight kit to wear on top of a head: its blades are the group named `blades`, to spin. */
export function copterHat(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const yellow = toon(COLORS.gold);
  g.add(mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.03, 12), yellow, 0, 0, 0, false));
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), yellow, 0, 0.07, 0, false));
  const blades = new THREE.Group();
  blades.name = 'blades';
  blades.position.y = 0.13;
  const blade = mesh(new THREE.BoxGeometry(0.42, 0.008, 0.05), yellow, 0, 0, 0, false);
  blade.rotation.x = 0.12;
  blades.add(blade);
  g.add(blades);
  g.scale.setScalar(scale);
  return g;
}

/** A little teal door in its frame, with a gold knob: the Floor Portal, folded small. */
function miniDoor(): THREE.Group {
  const g = new THREE.Group();
  const frame = toon('#176b72');
  g.add(mesh(new THREE.BoxGeometry(0.17, 0.26, 0.02), frame, 0, 0.13, 0, false));
  g.add(mesh(new THREE.BoxGeometry(0.13, 0.22, 0.026), toon('#37b8ac'), 0, 0.12, 0.004, false));
  g.add(mesh(new THREE.SphereGeometry(0.012, 8, 6), toon(COLORS.gold), 0.04, 0.12, 0.02, false));
  return g;
}

/** The shrink light: a grey torch with a yellow lens and a red band. */
function shrinkLight(): THREE.Group {
  const g = new THREE.Group();
  const body = mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.18, 12), toon('#a9b3c2'), 0, 0.09, 0, false);
  const head = mesh(new THREE.CylinderGeometry(0.05, 0.034, 0.06, 14), toon('#a9b3c2'), 0, 0.2, 0, false);
  const lens = mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.008, 14), toon(COLORS.gold), 0, 0.232, 0, false);
  const band = mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.02, 12), toon(COLORS.red), 0, 0.05, 0, false);
  g.add(body, head, lens, band);
  return g;
}

/** Each gadget he can hold up, by name, all hidden to start with. */
export function gadgets(): Record<DoraemonGadget, THREE.Group> {
  const copter = copterHat(0.75);
  const all = { copter, door: miniDoor(), light: shrinkLight() };
  for (const g of Object.values(all)) g.visible = false;
  // A little bigger than life, to be made out across the room.
  all.light.scale.setScalar(1.3);
  return all;
}
