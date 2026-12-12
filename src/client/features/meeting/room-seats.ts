// Walking the reviewers of the review at a floor's review desk to its chairs, and back to their desks
// when it's over (see room.ts). The office says who has which chair (RoomSeat.chair); this moves the
// employees' own figures, the ones features/workers/views.ts made, and leaves their laptops on their
// desks. A walk into or out of the meeting room goes by its door. Whoever is on the floor already when you arrive is in its chair at once; anyone called in
// after that gets up and walks.
import * as THREE from 'three';
import { MEETING_ROOM } from '../../../shared/layout';
import { deskPoint, officeNav, type Pt } from '../../../shared/nav';
import type { DeskDef } from '../../../shared/layout';
import type { Worker } from '../../world/character';
import type { DeskView } from '../../world/types';

/** Walking pace to and from a meeting (m/s), and how long the hop off a chair or up onto one takes. */
const PACE = 2.7;
const HOP = 0.5;
/** A worker's feet are this far above its origin (as in features/workers/leaving.ts). */
const FEET = 0.07;
/** Seconds between one setting off and the next, so they don't walk in step. */
const SPACING = 0.45;
/** Just outside the meeting room's door: everyone's way in and out goes by here. */
const DOOR: Pt = [(MEETING_ROOM.door.x0 + MEETING_ROOM.door.x1) / 2, MEETING_ROOM.minZ - 1.0];

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** A seat in the meeting room, behind its glass. */
const inRoom = (d: DeskDef | undefined): boolean => !!d && d.x > MEETING_ROOM.minX && d.z > MEETING_ROOM.minZ;

export interface SeatsHost {
  /** What walkers are parented to while they're on their feet. */
  scene: THREE.Object3D;
  /** The seat with this id on the map you're on, if it has one. */
  desk(id: string): DeskView | undefined;
  /** An employee's figure, and the desk that is its own. */
  figure(workerId: string): { model: Worker; home: string } | undefined;
  /** The seat whose anchor this is, when a figure is parented to one (it's sat there). */
  seatOf(anchor: THREE.Object3D | null): DeskView | undefined;
  /** The top of whatever is underfoot at (x, z) for feet at `y`. */
  ground(x: number, z: number, y: number): number;
  step(x: number, y: number, z: number): void;
  /** How far the back office is built out, for finding the way. */
  wing(): number;
  /** Someone else may be walking this figure in from the elevator: it's ours now. */
  takeOver(model: Worker): void;
}

interface Walk {
  model: Worker;
  /** The seat it's walking to. */
  to: DeskView;
  way: Pt[];
  next: number;
  /** Seconds until it sets off (they go one after another), then seconds on the way. */
  t: number;
  /** Where the hop off its seat starts, while it's still getting down. */
  down?: THREE.Vector3;
  /** Where the hop up onto its seat starts, once it's beside it. */
  up?: THREE.Vector3;
  hop: number;
  heading: number;
  stepIn: number;
}

export class RoomSeats {
  /** The chair each employee is in, or on the way to. */
  private chairs = new Map<string, string>();
  private walks = new Map<string, Walk>();
  private nextAt = 0;

  constructor(private readonly host: SeatsHost) {}

  /** Whether `workerId` is at the meeting table, or walking to or from it. */
  away(workerId: string): boolean {
    return this.chairs.has(workerId) || this.walks.has(workerId);
  }

  /**
   * Makes it so: `want` is who has which chair now. With `atOnce` they're put there without the walk
   * (they were there already when you arrived on the floor).
   */
  set(want: ReadonlyMap<string, string>, atOnce = false) {
    for (const [id, chair] of want) {
      if (this.chairs.get(id) === chair) continue;
      const who = this.host.figure(id);
      const seat = this.host.desk(chair);
      if (!who || !seat) continue;
      this.chairs.set(id, chair);
      if (atOnce) this.put(id, who.model, seat);
      else this.walk(id, who.model, seat);
    }
    for (const id of [...this.chairs.keys()]) {
      if (want.has(id)) continue;
      this.chairs.delete(id);
      const who = this.host.figure(id);
      const home = who && this.host.desk(who.home);
      if (who && home && atOnce) this.put(id, who.model, home);
      else if (who && home) this.walk(id, who.model, home);
      else this.walks.delete(id);
    }
  }

  /** `workerId` is leaving the office (or the floor is): back in its own seat this instant, so whatever happens to it next starts from there. */
  release(workerId: string) {
    const had = this.chairs.delete(workerId) || this.walks.has(workerId);
    this.walks.delete(workerId);
    const who = this.host.figure(workerId);
    const home = who && this.host.desk(who.home);
    if (had && who && home) this.put(workerId, who.model, home);
  }

  /** Where each of them walking is, for the doors to open. */
  positions(): THREE.Vector3[] {
    return [...this.walks.values()].filter((w) => w.t >= 0).map((w) => w.model.root.position);
  }

  /** You've gone to another floor: these figures are gone with the last one. */
  clear() {
    this.chairs.clear();
    this.walks.clear();
  }

  private put(id: string, model: Worker, seat: DeskView) {
    this.walks.delete(id);
    this.host.takeOver(model);
    model.walking = false;
    seat.seatAnchor.add(model.root);
    model.root.position.set(0, 0, 0);
    model.root.rotation.set(0, 0, 0);
    model.root.scale.setScalar(1);
    model.root.visible = true;
  }

  /** Sets `model` walking to `seat` from wherever it is: off its chair first if it's sat on one. */
  private walk(id: string, model: Worker, seat: DeskView) {
    this.host.takeOver(model);
    const { root } = model;
    const at = root.getWorldPosition(new THREE.Vector3());
    const facing = new THREE.Euler().setFromQuaternion(root.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
    const scale = root.getWorldScale(new THREE.Vector3()).x;
    const nav = officeNav(this.host.wing());
    const walking = this.walks.get(id);
    // Sat on a chair: down beside it and on its way (by the meeting room's door, into or out of there). Already on its feet: straight on from where it stands.
    const from = walking ? undefined : this.host.seatOf(root.parent);
    const hub: Pt = inRoom(from?.def) || inRoom(seat.def) ? DOOR : deskPoint(seat.def, 0, 1.4);
    const out = from ? nav.wayFrom(from.def, hub) : nav.route([at.x, at.z], hub);
    // From one chair at a table to another at the same one: round the table, not out and back.
    const way = from?.def.room && seat.def.room && inRoom(from.def) === inRoom(seat.def) ? [out[0], ...nav.wayTo(out[0], seat.def).slice(1)] : [...out, ...nav.wayTo(hub, seat.def).slice(1)];
    this.host.scene.add(root);
    root.position.copy(at);
    root.rotation.set(0, facing, 0);
    root.scale.setScalar(scale);
    const now = performance.now() / 1000;
    const delay = walking ? 0 : Math.max(0, this.nextAt - now);
    if (!walking) this.nextAt = now + delay + SPACING;
    this.walks.set(id, { model, to: seat, way, next: from ? 0 : 1, t: -delay, down: from ? at.clone() : undefined, hop: 0, heading: facing, stepIn: 0 });
  }

  update(dt: number) {
    for (const [id, w] of this.walks) {
      if (!this.stepOn(w, dt)) continue;
      this.walks.delete(id);
      const { root } = w.model;
      w.model.walking = false;
      w.to.seatAnchor.add(root);
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      root.scale.setScalar(1);
    }
  }

  /** Moves one along; true once it's on its seat. */
  private stepOn(w: Walk, dt: number): boolean {
    w.t += dt;
    if (w.t < 0) return false;
    const { root } = w.model;
    const pos = root.position;
    if (w.down) {
      // Down off the chair in a little arc, turning to face where it's going.
      w.hop = Math.min(1, w.hop + dt / HOP);
      const [x, z] = w.way[0];
      const floor = this.host.ground(x, z, w.down.y) - FEET;
      pos.set(THREE.MathUtils.lerp(w.down.x, x, w.hop), THREE.MathUtils.lerp(w.down.y, floor, w.hop) + Math.sin(w.hop * Math.PI) * 0.3, THREE.MathUtils.lerp(w.down.z, z, w.hop));
      const [x1, z1] = w.way[Math.min(1, w.way.length - 1)];
      root.rotation.y += wrap(Math.atan2(x1 - x, z1 - z) - root.rotation.y) * Math.min(1, dt * 7);
      if (w.hop < 1) return false;
      w.down = undefined;
      w.hop = 0;
      w.next = 1;
      return false;
    }
    if (w.up) {
      // Up onto the chair, turning to face the table.
      w.hop = Math.min(1, w.hop + dt / HOP);
      const seat = w.to.seatAnchor.getWorldPosition(new THREE.Vector3());
      pos.set(THREE.MathUtils.lerp(w.up.x, seat.x, w.hop), THREE.MathUtils.lerp(w.up.y, seat.y, w.hop) + Math.sin(w.hop * Math.PI) * 0.35, THREE.MathUtils.lerp(w.up.z, seat.z, w.hop));
      root.rotation.y += wrap(w.to.def.rotY + Math.PI - root.rotation.y) * Math.min(1, dt * 9);
      return w.hop >= 1;
    }
    let move = PACE * dt;
    while (move > 0 && w.next < w.way.length) {
      const [x, z] = w.way[w.next];
      const dx = x - pos.x;
      const dz = z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) w.heading = Math.atan2(dx, dz);
      if (d <= move) {
        pos.x = x;
        pos.z = z;
        move -= d;
        w.next++;
      } else {
        pos.x += (dx / d) * move;
        pos.z += (dz / d) * move;
        move = 0;
      }
    }
    const g = this.host.ground(pos.x, pos.z, pos.y + FEET) - FEET;
    pos.y += (g - pos.y) * Math.min(1, dt * 14);
    root.rotation.y += wrap(w.heading - root.rotation.y) * Math.min(1, dt * 8);
    w.model.walking = w.next < w.way.length;
    if (w.model.walking) {
      w.stepIn -= dt;
      if (w.stepIn <= 0) {
        w.stepIn += Math.PI / 9;
        this.host.step(pos.x, pos.y, pos.z);
      }
    } else w.up = pos.clone();
    return false;
  }
}
