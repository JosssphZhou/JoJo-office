import * as THREE from 'three';
import type { Look } from '../../../shared/avatar';
import type { Puff } from '../../core/you';
import { noOutline } from '../../core/outline';
import { Person } from '../../world/character';
import { crownIfKing } from '../../world/character/person-king';
import { after, along, pathLength, RAILING_SPOT, type Beat, type Pt, type Step } from './beats';
import type { SmokeRings } from './fx';
import { STUB_TIME, poseLean, poseRide, poseStub } from './poses';
import { BIKE_SCALE, RidingBike, SADDLE } from './world';
import { releaseRide } from './ride-pose';

// The boss's stand-in (see show.ts): while a beat takes them somewhere (out of the door, off on the
// bike, over to the railing and back), this figure, dressed as they are, does the walking, and theirs
// stays out of sight where they left it.

/** On foot (m/s): an easy walk, slower than anyone's at the keys. Its pace is the walk cycle's, against a player's 4.6 m/s. */
const WALK = 2.1;
const WALK_PACE = 0.55;
/** On the bike (m/s), and how quickly they get up to it. */
const RIDE = 5;
const RIDE_ACCEL = 2.4;
/** Getting on or off the bike (m/s along the short way from beside it onto it). */
const MOUNT = 0.75;
/** How long the turn round to face out over the railing takes (s). */
const TURN_TIME = 0.45;

/** Who they are, to look the part. */
export interface Dress {
  name: string;
  color: string;
  look: Look;
}

export class AwayActor {
  readonly person: Person;
  private bike = new RidingBike();
  /** The beat being played (`none`: put away), how far along its path it is (m) and how fast it's going, and seconds since it started. */
  beat: Beat = 'none';
  private path: Step[] | null = null;
  private length = 0;
  private dist = 0;
  private speed = 0;
  private t = 0;
  private crank = 0;
  private dressed = '';
  /** Whether the bike is under them (or being got on or off), so the parked one isn't there too. */
  onBike = false;
  /** Told when a beat that ends somewhere (back where they left, or gone) is over. */
  onDone: (beat: Beat) => void = () => {};

  constructor(scene: THREE.Scene, puff: Puff, private rings: SmokeRings) {
    this.person = new Person('', '#4f86f7', { skin: 0, hair: 0, style: 0 });
    this.person.root.visible = false;
    // Its smoke: the usual wisps and breaths, and a ring blown out with every breath at the railing.
    this.person.onSmoke = (kind, at, dir) => {
      puff(kind, at, dir);
      if (kind === 'exhale' && this.beat === 'lean') {
        this.rings.blow(at, dir.clone().setY(0.35));
        const second = at.clone();
        setTimeout(() => this.beat === 'lean' && this.rings.blow(second, dir.clone().setY(0.5)), 450);
      }
    };
    this.bike.group.visible = false;
    this.bike.group.rotation.y = -Math.PI / 2;
    // The saddle under the hips: the bike's back half is behind them.
    this.bike.group.position.z = -SADDLE.x * BIKE_SCALE;
    this.person.root.add(this.bike.group);
    scene.add(this.person.root);
    noOutline(this.person.root);
  }

  /** Dresses it as `d`, crown and all, with its name tag. */
  dress(d: Dress) {
    const key = `${d.name}|${d.color}|${JSON.stringify(d.look)}`;
    if (key === this.dressed) return;
    this.dressed = key;
    this.person.setLabel(d.name, null);
    this.person.setColor(d.color);
    this.person.setLook(d.look);
    crownIfKing(this.person, d.name, d.look);
    noOutline(this.person.root);
  }

  /** Whether it's out, doing something. */
  get active(): boolean {
    return this.beat !== 'none';
  }

  /** Where it stands now. */
  get position(): THREE.Vector3 {
    return this.person.root.position;
  }

  /**
   * Plays `beat` along `path` (null for one that stays put: smoking at the railing). `smoking` lights it
   * a cigarette, as the boss had one when they left.
   */
  play(beat: Beat, path: Step[] | null, smoking: boolean) {
    this.beat = beat;
    this.path = path;
    this.length = path ? pathLength(path) : 0;
    this.dist = 0;
    this.t = 0;
    this.speed = beat === 'ride-loop' ? RIDE : 0;
    this.person.setSmoking(smoking);
    this.person.sit(null);
    releaseRide(this.person.rig);
    this.person.root.visible = true;
    if (beat === 'lean') this.place({ x: RAILING_SPOT.x, y: 0, z: RAILING_SPOT.z }, 0);
    // Putting the cigarette out, they still face out over the railing; they turn once it's out.
    else if (path) this.place(path[0], beat === 'stub-out' ? 0 : along(path, 0.01).heading);
    this.step(0, 0);
  }

  /** Put away. */
  stop() {
    this.beat = 'none';
    this.path = null;
    this.onBike = false;
    this.bike.group.visible = false;
    this.person.setSmoking(false);
    this.person.sit(null);
    releaseRide(this.person.rig);
    this.person.root.visible = false;
  }

  private place(p: Pt, heading: number) {
    this.person.root.position.set(p.x, p.y, p.z);
    this.person.root.rotation.y = heading;
  }

  /** How far through the beat it is, 0 to 1, for a look at it from outside (the evidence scripts). */
  get progress(): number {
    return this.length ? Math.min(1, this.dist / this.length) : 0;
  }

  step(dt: number, t: number) {
    if (!this.active) return;
    this.t += dt;
    const beat = this.beat;
    const p = this.person;
    if (beat === 'lean') {
      p.update(dt, t, false, false);
      poseLean(p.rig, Math.min(1, this.t / 0.5), t);
      return;
    }
    if (!this.path) return;
    // Putting the cigarette out at the railing comes first, before they turn and walk back.
    if (beat === 'stub-out' && this.t < STUB_TIME) {
      p.update(dt, t, false, false);
      poseLean(p.rig, 1 - this.t / STUB_TIME, t);
      poseStub(p.rig, this.t);
      if (this.t + dt >= STUB_TIME) p.setSmoking(false);
      return;
    }
    const here = along(this.path, this.dist);
    // Up to speed on the bike, and easing off at the end of a ride back; getting on and off is slow.
    const riding = here.ride && here.mount >= 1;
    const want = here.mount > 0 && here.mount < 1 ? MOUNT : riding ? (beat === 'ride-back' ? Math.max(1.2, Math.min(RIDE, (this.length - this.dist - 1.5) * 0.9)) : RIDE) : WALK;
    this.speed = riding ? Math.min(want, this.speed + RIDE_ACCEL * dt) : want;
    const move = this.speed * dt;
    this.dist += move;
    if (beat === 'ride-loop' && this.length) this.dist %= this.length;
    const next = along(this.path, this.dist);
    this.onBike = next.ride;
    this.bike.group.visible = next.ride;
    if (next.ride) this.crank = this.bike.roll(next.mount >= 1 ? move : 0);
    // Hips on the saddle once they're on it, eased there by the Person's own sitting.
    p.sit(next.ride && next.mount > 0.5 ? SADDLE.y * BIKE_SCALE : null);
    this.person.root.position.set(next.at.x, next.at.y, next.at.z);
    // At the railing they turn to face out over the street (below), not the way they walked there.
    const facing = next.done && beat === 'to-railing' ? 0 : next.heading;
    let diff = facing - p.root.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    p.root.rotation.y += diff * Math.min(1, dt * (next.done ? 3 / TURN_TIME : next.ride ? 6 : 10));
    const walking = !next.ride && !next.done;
    releaseRide(p.rig);
    p.update(dt, t, walking, false, WALK_PACE);
    if (next.ride) poseRide(p.rig, this.crank, Math.min(1, next.mount * 1.4));
    if (!next.done) return;
    if (beat === 'to-railing') {
      // Round to face out over the street, then stand there smoking.
      if (Math.abs(diff) < 0.05) {
        this.beat = after(beat);
        this.t = 0;
      }
      return;
    }
    this.onDone(beat);
  }
}
