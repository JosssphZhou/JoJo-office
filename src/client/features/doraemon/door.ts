// The Floor Portal (楼层门): a teal door in a frame that stands up out of nowhere in front of Courier,
// swings open onto light, and is gone again. Only you see yours: it's a trip of your own.

import * as THREE from 'three';
import { noOutline } from '../../core/outline';
import { mesh, roundedBox, toon } from '../../world/toon';

const TEAL = '#37b8ac';
const TEAL_DARK = '#176b72';
const KNOB = '#f5c33b';
/** The doorway, meters. */
const W = 0.9;
const H = 2.0;

/** Seconds it takes to come up, then to swing open. */
export const DOOR_RISE = 0.45;
export const DOOR_OPEN = 0.7;

export class AnywhereDoor {
  readonly group = new THREE.Group();
  private leaf = new THREE.Group();
  private glow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private t = -1;

  constructor() {
    this.group.visible = false;
    const frame = toon(TEAL_DARK);
    // The frame: two posts and a lintel, on a low sill.
    for (const side of [-1, 1]) this.group.add(mesh(roundedBox(0.09, H + 0.09, 0.14, 0.03), frame, side * (W / 2 + 0.045), (H + 0.09) / 2, 0));
    this.group.add(mesh(roundedBox(W + 0.18, 0.09, 0.14, 0.03), frame, 0, H + 0.045, 0));
    this.group.add(mesh(roundedBox(W + 0.24, 0.04, 0.3, 0.015), frame, 0, 0.02, 0));
    // What's through it: bright, like somewhere else's daylight.
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: '#fff8e8', transparent: true, opacity: 0 }));
    this.glow.position.set(0, H / 2, -0.01);
    this.group.add(this.glow);
    // The door itself, hinged on its left post (as you face it), with a gold knob on the right.
    this.leaf.position.set(-W / 2, 0, 0.02);
    const panel = mesh(roundedBox(W - 0.02, H - 0.02, 0.06, 0.03), toon(TEAL), W / 2, H / 2, 0);
    const knob = mesh(new THREE.SphereGeometry(0.04, 14, 10), toon(KNOB), W - 0.12, H * 0.48, 0.06);
    this.leaf.add(panel, knob);
    this.group.add(this.leaf);
    noOutline(this.group);
  }

  /** Stands it at (x, z), facing `heading` (its front, where the knob is, looks that way). */
  show(x: number, z: number, heading: number) {
    this.group.position.set(x, 0, z);
    this.group.rotation.y = heading;
    this.group.visible = true;
    this.t = 0;
  }

  hide() {
    this.group.visible = false;
    this.t = -1;
  }

  /** Rises, then swings open, as `t` goes on. */
  update(dt: number) {
    if (this.t < 0) return;
    this.t += dt;
    const rise = Math.min(1, this.t / DOOR_RISE);
    const ease = 1 - (1 - rise) ** 3;
    this.group.scale.set(1, Math.max(0.01, ease), 1);
    const open = Math.min(1, Math.max(0, (this.t - DOOR_RISE) / DOOR_OPEN));
    this.leaf.rotation.y = -open * open * 1.75;
    this.glow.material.opacity = open;
  }
}
