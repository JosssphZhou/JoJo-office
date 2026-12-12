// Courier is a little motorized parcel locker. Keep the joint pivots in metres, +Z forward.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mesh, toon } from '../../world/toon';
import { attachFace } from './face';

export interface Look {
  shell: string;
  trim: string;
}

export const LOOK: Look = { shell: '#ffad32', trim: '#254657' };
export const COLORS = { gold: '#f5c33b', red: '#e5352b' };

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  arms: [THREE.Group, THREE.Group];
  legs: [THREE.Group, THREE.Group];
  hand: THREE.Group;
  tail: THREE.Group;
  hip: number;
  headY: number;
}

export function cookie(): THREE.Group {
  const snack = new THREE.Group();
  snack.add(mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.032, 16), toon('#d48a4d')));
  for (const [x, z] of [[-0.038, 0], [0, 0.038], [0.033, -0.02], [-0.012, -0.036]]) {
    snack.add(mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.006, 6), toon('#53392f'), x, 0.017, z, false));
  }
  return snack;
}

export function buildCourier(look: Look = LOOK): Rig {
  const shell = toon(look.shell);
  const trim = toon(look.trim);
  const cream = toon('#fff3d8');
  const light = new THREE.MeshBasicMaterial({ color: '#81f2de' });
  const root = new THREE.Group();
  root.name = 'courier';
  const body = new THREE.Group();
  root.add(body);
  const box = (w: number, h: number, d: number, radius: number) => new RoundedBoxGeometry(w, h, d, 3, radius);

  const torso = new THREE.Group();
  torso.position.y = 0.39;
  torso.add(mesh(box(0.42, 0.42, 0.34, 0.09), trim));
  torso.add(mesh(box(0.43, 0.32, 0.36, 0.08), shell));
  // The white mail emblem is inset into the chest panel.
  torso.add(mesh(box(0.265, 0.17, 0.026, 0.012), cream, 0, 0, 0.181));
  for (const side of [-1, 1]) {
    const fold = mesh(new THREE.BoxGeometry(0.145, 0.018, 0.01), trim, side * 0.059, 0.016, 0.195, false);
    fold.rotation.z = side * 0.55;
    torso.add(fold);
  }
  body.add(torso);

  const headY = 0.85;
  const head = new THREE.Group();
  head.position.y = headY;
  head.add(mesh(box(0.71, 0.54, 0.48, 0.15), shell));
  head.add(mesh(box(0.62, 0.39, 0.11, 0.055), trim, 0, 0, 0.218));
  head.add(mesh(box(0.24, 0.078, 0.18, 0.03), trim, 0, 0.28, 0));
  head.add(mesh(box(0.14, 0.029, 0.06, 0.012), light, 0, 0.28, 0.073, false));
  for (const side of [-1, 1]) {
    const hub = mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.072, 20), trim, side * 0.353, 0, 0);
    const cap = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.015, 20), cream, side * 0.392, 0, 0);
    hub.rotation.z = cap.rotation.z = Math.PI / 2;
    head.add(hub, cap);
  }
  attachFace(head);
  body.add(head);

  const hand = new THREE.Group();
  const arm = (side: number) => {
    const joint = new THREE.Group();
    joint.position.set(side * 0.22, 0.5, 0.01);
    joint.add(mesh(new THREE.CapsuleGeometry(0.055, 0.13, 4, 12), trim, 0, -0.1, 0));
    joint.add(mesh(box(0.14, 0.135, 0.15, 0.045), cream, 0, -0.205, 0));
    if (side > 0) {
      hand.position.set(0, -0.29, 0.02);
      joint.add(hand);
    }
    body.add(joint);
    return joint;
  };
  const hip = 0.185;
  const leg = (side: number) => {
    const joint = new THREE.Group();
    joint.position.set(side * 0.101, hip, 0);
    joint.add(mesh(new THREE.CylinderGeometry(0.064, 0.067, 0.15, 16), trim, 0, -0.045, 0));
    joint.add(mesh(box(0.174, 0.13, 0.24, 0.048), cream, 0, -0.12, 0.036));
    body.add(joint);
    return joint;
  };
  // A swinging luggage tag on the parcel carrier.
  const tail = new THREE.Group();
  tail.position.set(0, 0.39, -0.185);
  tail.add(mesh(box(0.12, 0.16, 0.025, 0.012), cream, 0, -0.056, -0.018));
  tail.add(mesh(new THREE.BoxGeometry(0.075, 0.023, 0.01), trim, 0, -0.085, -0.033, false));
  body.add(tail);
  return { root, body, torso, head, arms: [arm(-1), arm(1)], legs: [leg(-1), leg(1)], hand, tail, hip, headY };
}
