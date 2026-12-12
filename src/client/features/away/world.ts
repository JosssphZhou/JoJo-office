import * as THREE from 'three';
import { tr } from '../../i18n';
import { EXIT_DOOR, FLOOR, STOREY, STREET_Y, WALL_T, streetBelow } from '../../../shared/layout';
import type { AwayState } from '../../../shared/away';
import type { Interactable } from '../../world/types';
import type { Fixture, StreetSite } from '../../world/office/fixture';
import { LABEL_RES, paintSign } from '../../world/scene-label';
import { mesh, toon } from '../../world/toon';
import { BIKE_SPOT, DOOR_SPOT, sceneFor } from './beats';

// The boss's ways out of the office (see index.ts), down on the street with the exit door: the bike
// parked against the garage's back wall, and the little sign hung by the exit door while they're out.
// None of it shows while the office doesn't keep track of the boss (see AwayScene.setOn).

export { BIKE_SPOT, DOOR_SPOT };

/** The saddle's cocoa (styles/palette.css's), as the page has it now, or what it was when this was written. */
function gameColor(name: string, was: string): string {
  return (typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(`--game-${name}`).trim()) || was;
}
const COCOA = () => gameColor('cocoa', '#4a3426');

/** The sign hangs on the wall just north of the door, inside and out. */
const SIGN = { z: EXIT_DOOR.u + EXIT_DOOR.width / 2 + 0.6, y: 1.6, w: 0.8, h: 0.52 } as const;

export { BIKE_SCALE, SADDLE, BARS, RidingBike } from './bike';
import { roadBike } from './bike';

/** A tube `r` thick from `a` to `b`. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

/** The sign's face: a dark board like the office's other signs, 外出 in big white letters and when they said they'd be back under it. */
function paintOut(c: HTMLCanvasElement, back: string) {
  paintSign(c, back ? [{ text: tr("Out"), size: 62, share: 0.6 }, { text: back, size: 30, share: 0.4 }] : [{ text: tr("Out"), size: 74, share: 1 }]);
}

/** The sign by the exit door, on both faces of the wall, hung from a nail by a string. */
class OutSign {
  readonly group = new THREE.Group();
  private canvas = document.createElement('canvas');
  private texture: THREE.CanvasTexture;
  private back: string | null = null;

  constructor() {
    // At the labels' resolution: 256 by 166 shown pixels on a board 0.8 m across.
    this.canvas.width = 256 * LABEL_RES;
    this.canvas.height = 166 * LABEL_RES;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const face = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, alphaTest: 0.05 });
    const string = toon(COCOA());
    const nail = toon('#adb5bd');
    // Inside the room it faces east (+x); out on the landing, west.
    for (const side of [1, -1]) {
      const wallFace = side > 0 ? FLOOR.minX : FLOOR.minX - WALL_T;
      const hang = new THREE.Group();
      hang.position.set(wallFace + side * 0.03, SIGN.y, SIGN.z);
      hang.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(SIGN.w, SIGN.h), face);
      board.rotation.x = -0.06;
      hang.add(board);
      const top = SIGN.h / 2 + 0.16;
      hang.add(mesh(new THREE.SphereGeometry(0.018, 8, 6), nail, 0, top, -0.01, false));
      for (const s of [-1, 1]) hang.add(tube(new THREE.Vector3(0, top, 0), new THREE.Vector3((s * SIGN.w) / 3, SIGN.h / 2 - 0.02, 0.01), 0.005, string));
      this.group.add(hang);
    }
    this.group.visible = false;
  }

  /** Up with `back` under 外出 (or nothing), or down. */
  show(on: boolean, back: string) {
    this.group.visible = on;
    if (!on || back === this.back) return;
    this.back = back;
    paintOut(this.canvas, back);
    this.texture.needsUpdate = true;
  }
}

/** What the boss's being away looks like down on the street: the bike gone, the sign up. */
export class AwayScene {
  readonly bike: THREE.Group;
  readonly sign = new OutSign();
  readonly door: Interactable = { kind: 'frontdoor', x: DOOR_SPOT.x, z: DOOR_SPOT.z, y: 0, radius: 1.7, off: true };
  readonly bikeSpot: Interactable = { kind: 'bike', x: BIKE_SPOT.x, z: BIKE_SPOT.z, y: STREET_Y, radius: 2, off: true };
  private on = false;
  private state: AwayState = 'here';
  private back = '';
  private riding = false;
  private leaving = false;

  constructor(ground: THREE.Group) {
    this.bike = roadBike();
    this.bike.position.set(BIKE_SPOT.x, STREET_Y, BIKE_SPOT.z);
    this.bike.visible = false;
    // What aiming at them lands on, in first person: the bike itself, and the doorway (seen by the aim, never drawn).
    this.bike.userData.interact = this.bikeSpot;
    const doorway = new THREE.Mesh(new THREE.BoxGeometry(0.1, EXIT_DOOR.y1, EXIT_DOOR.width), new THREE.MeshBasicMaterial({ visible: false }));
    doorway.position.set(FLOOR.minX + 0.06, EXIT_DOOR.y1 / 2, EXIT_DOOR.u);
    doorway.userData.interact = this.door;
    ground.add(this.bike, this.sign.group, doorway);
  }

  /** Whether the office keeps track of the boss: without it, there's no bike, no sign and nothing to use. */
  setOn(on: boolean, boss: boolean) {
    this.on = on;
    this.door.off = !(on && boss);
    this.bikeSpot.off = !on;
  }

  /** The boss in `state`, back about `back` (words, or ''): the sign up while they're out, the bike gone while they ride. */
  show(state: AwayState, back: string) {
    this.state = state;
    this.back = back;
    this.apply();
  }

  /** Whether the bike is out from its spot under the boss, as they get on it or come back on it (see show.ts). */
  ride(on: boolean) {
    if (on === this.riding) return;
    this.riding = on;
    this.apply();
  }

  /** Whether the boss is still on their way out of the door: the sign goes up once it's shut behind them (see show.ts). */
  leave(on: boolean) {
    if (on === this.leaving) return;
    this.leaving = on;
    this.apply();
  }

  private apply() {
    const want = sceneFor(this.state);
    this.bike.visible = this.on && want.bike && !this.riding;
    this.bikeSpot.off = !this.bike.visible;
    this.sign.show(this.on && want.sign && !this.leaving, this.back);
  }

  /** On floor `index`, the street (and so the door and the garage) is that many storeys further down. */
  setLevel(index: number) {
    this.door.y = -Math.max(0, index) * STOREY;
    this.bikeSpot.y = streetBelow(index);
  }
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The boss's bike in the garage and the sign by the exit door (see features/away). */
    away: AwayScene;
  }
}

/** The bike and the sign, built into the street with the exit door. */
export const awayStreet: Fixture<'away', StreetSite> = (site) => {
  const scene = new AwayScene(site.ground);
  return { handle: { away: scene }, interactables: [scene.door, scene.bikeSpot], setLevel: (index) => scene.setLevel(index) };
};
