import * as THREE from 'three';
import type { AwayState } from '../../../shared/away';
import type { Puff } from '../../core/you';
import type { Person } from '../../world/character';
import type { Interactable } from '../../world/types';
import { AwayActor, type Dress } from './actor';
import { BIKE_SPOT, DOOR_SPOT, beatFor, pathFor, startNear, whereIs, type Beat } from './beats';
import { SmokeRings, Zzz } from './fx';
import { STRETCH_TIME, poseSleep, poseStretch } from './poses';
import { isGone } from './policy';
import type { AwayScene } from './world';
import { garageReturn, roadLap } from './road';

// The boss's figure acting out their being away (see beats.ts for what plays when): walking out of the
// front door, riding off, smoking at the railing, asleep at the desk, and back again, the same for
// everyone on the floor. The walking is done by a stand-in (actor.ts) while their own figure is kept out
// of sight; asleep and waking up, their own figure is posed where it is.

/** The boss's own figure on your floor: someone else's (a peer's) or, on the boss's page, yours. */
export interface Figure {
  person: Person;
  mine: boolean;
}

export interface ShowDeps {
  scene: THREE.Scene;
  street: AwayScene;
  puff: Puff;
  /** The boss's figure on your floor now, or null when they aren't on it. */
  figure(): Figure | null;
  /** Who the boss is, to dress the stand-in. */
  dress(): Dress | null;
  /** How far below your floor the street (and the garage) is. */
  streetY(): number;
  /** Puts the cigarette out on the boss's own page, so everyone's goes out with the stand-in's. */
  stopSmoking(): void;
}

export class BossShow {
  /** What the boss is doing, as the scene shows it. */
  rest: AwayState = 'here';
  readonly actor: AwayActor;
  readonly rings = new SmokeRings();
  readonly zzz = new Zzz();
  /** How asleep their own figure is (0 … 1), and seconds into a stretch on waking, or -1. */
  private sleepK = 0;
  private wakeT = -1;
  /** Where the boss's own figure stood when the smoke began, and whether it has walked off since: then it's their own figure everyone sees, not the stand-in at the railing. */
  private smokedAt: THREE.Vector3 | null = null;
  private walkedOff = false;
  /** The figure kept out of sight (and its smoke), to put back. */
  private hidden: { person: Person; onSmoke: Person['onSmoke'] } | null = null;
  /** What the hint bar finds by the boss, or where they were (see index.ts). */
  readonly spot: Interactable = { kind: 'awayboss', x: 0, z: 0, radius: 2, off: true };

  constructor(private deps: ShowDeps) {
    this.actor = new AwayActor(deps.scene, deps.puff, this.rings);
    this.actor.onDone = beat => {
      if (beat === 'ride-off' && this.rest === 'ride') this.actor.play('ride-loop', roadLap(this.deps.streetY()), false);
      else this.actor.stop();
    };
    deps.scene.add(this.rings.group);
  }

  /** The boss is `next` now: as it happens (`live`), or as it already was for someone just come in. */
  change(next: AwayState, live: boolean) {
    const prev = this.rest;
    this.rest = next;
    const fig = this.deps.figure();
    const from = fig?.person.root.position ?? null;
    const beat = beatFor(prev, next, whereIs(from, this.deps.streetY()), live);
    if (prev === 'idle' && next !== 'idle') {
      this.wakeT = beat === 'wake' ? 0 : -1;
      if (beat !== 'wake') this.sleepK = 0;
    }
    if (prev === 'smoke' && next === 'here' && live && fig?.mine) this.deps.stopSmoking();
    // Walked off from the smoke: they're already on their way, with nothing to put out at the railing.
    const walked = this.walkedOff && prev === 'smoke';
    this.walkedOff = false;
    this.smokedAt = null;
    // A page arriving while the boss is away still sees them riding, rather than an empty garage.
    if (!live && next === 'ride' && whereIs(from, this.deps.streetY()) === 'bike') {
      const dress = this.deps.dress();
      if (dress) this.actor.dress(dress);
      if (!this.actor.active) this.actor.play('ride-loop', roadLap(this.deps.streetY()), false);
      return;
    }
    if (walked || !live || beat === 'none' || beat === 'slip-away' || beat === 'appear' || beat === 'doze' || beat === 'wake') {
      if (this.actor.active && !(next === 'smoke' && this.actor.beat === 'lean')) this.actor.stop();
      return;
    }
    if (beat === 'lean') return; // the tick puts them at the railing
    this.play(beat, fig);
  }

  private play(beat: Beat, fig: Figure | null) {
    const target = fig?.person.root.position;
    if (!target) return;
    const dress = this.deps.dress();
    if (dress) this.actor.dress(dress);
    // Coming back: to where they left. Going: from where they are, or from where the stand-in has got to.
    let path = pathFor(beat, { x: target.x, y: target.y, z: target.z }, this.deps.streetY());
    if (beat === 'ride-back' && this.actor.active) {
      path = garageReturn(target, this.deps.streetY(), this.actor.position, this.actor.person.root.rotation.y);
    } else if (path && this.actor.active) path = startNear(path, this.actor.position);
    const smoking = beat === 'to-railing' || beat === 'stub-out';
    if (smoking) this.smokedAt = target.clone();
    this.actor.play(beat, path, smoking);
  }

  /**
   * The boss walked off on their own page while smoking: the stand-in put away and their own figure
   * back at once, and no going back to the railing until the office says what they're doing next.
   */
  walkOff() {
    this.walkedOff = true;
    this.release();
  }

  /** Puts the stand-in away, if it's acting out the smoke (at the railing, or putting it out). */
  private release() {
    const b = this.actor.beat;
    if (b === 'to-railing' || b === 'lean' || b === 'stub-out') this.actor.stop();
  }

  /** Whether the boss's own figure is kept out of sight now: the stand-in has it, or they're out. */
  get hides(): boolean {
    return this.actor.active || isGone(this.rest);
  }

  /** Where the stand-in is walking, for the doors to open. */
  walkers(): THREE.Vector3[] {
    return this.actor.active && !this.actor.onBike ? [this.actor.position] : [];
  }

  /** Each frame, after everyone's figures have had their update: the stand-in, their own figure, what floats off them. */
  tick(dt: number, t: number) {
    const fig = this.deps.figure();
    // Off your floor (or gone from the office) there's nobody to act it out.
    if (!fig && this.actor.active) this.actor.stop();
    // Their own figure walking off from where they lit up (seen on everyone's floor) ends the stand-in's smoke.
    if (fig && this.smokedAt && fig.person.root.position.distanceTo(this.smokedAt) > 0.3) {
      this.walkedOff = true;
      this.smokedAt = null;
      this.release();
    }
    // Someone just come in, or the boss just come up to your floor: at the railing already.
    if (fig && this.rest === 'smoke' && !this.actor.active && !this.walkedOff) {
      const dress = this.deps.dress();
      if (dress) this.actor.dress(dress);
      this.smokedAt = fig.person.root.position.clone();
      this.actor.play('lean', null, true);
    }
    this.actor.step(dt, t);
    this.rings.update(dt);
    this.hide(fig && this.hides ? fig.person : null);
    if (fig?.mine && this.hides) fig.person.root.visible = false;
    this.sleep(fig, dt, t);
    this.deps.street.ride(this.actor.onBike);
    this.deps.street.leave(this.actor.active && this.actor.beat === 'leave-door');
    this.place(fig);
  }

  /** Their own figure asleep (eased in), stretching awake, and the Zzz over it. */
  private sleep(fig: Figure | null, dt: number, t: number) {
    const asleep = this.rest === 'idle';
    this.sleepK = asleep ? Math.min(1, this.sleepK + dt / 0.8) : this.wakeT >= 0 ? this.sleepK : 0;
    const person = fig?.person;
    if (asleep && person) {
      if (this.zzz.group.parent !== person.root) person.root.add(this.zzz.group);
      this.zzz.update(dt);
    } else if (this.zzz.group.parent) {
      this.zzz.group.removeFromParent();
      this.zzz.clear();
    }
    if (!person) return;
    const seated = person.pose === 'sit';
    if (this.wakeT >= 0) {
      this.wakeT += dt;
      // Up off the desk first, then the stretch.
      this.sleepK = Math.max(0, this.sleepK - dt / 0.5);
      if (this.sleepK > 0) poseSleep(person.rig, this.sleepK, t, seated);
      else poseStretch(person.rig, this.wakeT - 0.5, seated);
      if (this.wakeT > STRETCH_TIME + 0.5) this.wakeT = -1;
    } else if (this.sleepK > 0) poseSleep(person.rig, this.sleepK, t, seated);
    if (asleep) {
      // Up off their head, wherever it's slumped or hanging to now.
      person.root.updateMatrixWorld(true);
      person.root.worldToLocal(person.rig.head.getWorldPosition(this.zzz.group.position)).y += 0.45;
    }
  }

  /** Keeps `person` out of sight (and its smoke from floating up out of nowhere), or puts back the one that was. */
  private hide(person: Person | null) {
    if (this.hidden && this.hidden.person !== person) {
      this.hidden.person.root.visible = true;
      this.hidden.person.onSmoke = this.hidden.onSmoke;
      this.hidden = null;
    }
    if (person && !this.hidden) {
      this.hidden = { person, onSmoke: person.onSmoke };
      person.onSmoke = null;
    }
    if (person) person.root.visible = false;
  }

  /** Where the hint bar finds the boss: by the stand-in, by their own figure asleep, by the door they went out of or the bike's spot. */
  private place(fig: Figure | null) {
    const s = this.spot;
    const at = (x: number, y: number, z: number) => {
      s.x = x;
      s.y = y;
      s.z = z;
      s.off = false;
    };
    s.off = true;
    if (fig?.mine) return;
    const st = this.deps.street;
    if (this.actor.active) at(this.actor.position.x, this.actor.position.y, this.actor.position.z);
    else if (this.rest === 'idle' && fig) at(fig.person.root.position.x, fig.person.root.position.y, fig.person.root.position.z);
    else if (this.rest === 'out') at(DOOR_SPOT.x, st.door.y ?? 0, DOOR_SPOT.z);
    else if (this.rest === 'ride') at(BIKE_SPOT.x, st.bikeSpot.y ?? 0, BIKE_SPOT.z);
  }
}
