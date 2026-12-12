import * as THREE from 'three';
import { EMOTE_BY_ID, type Emote, type EmoteId } from '../../shared/emotes';
import type { CarriedIssue, Theme } from '../../shared/protocol';
import type { Drink } from '../../shared/rooftop';
import { OpenBook } from '../features/bookshelf/book';
import { HeldCard } from '../features/carrying/card';
import { REACH_TIME, SMOKE_CYCLE, cigarette, coffeeMug, dragCurve, drinkGlass, emoteEnvelope, putDownGlass, reachCurve } from './character';
import { witchFire } from './costumes';
import { dressArm, holdCopy, undressCopy } from './hands-wear';
import type { Person } from './character';
import { mesh } from './toon';
import { ballMesh } from '../features/basketball/world';

export interface HandsInput {
  yaw: number;
  pitch: number;
  walkPhase: number;
  walking: boolean;
  airborne: boolean;
  /** 0 (steady) to 1: one coffee too many. */
  jitter: number;
  /** Holding on to the ladder (hand over hand, in time with walkPhase). */
  grip?: 'ladder' | null;
}

/** Where the hands rest for holding, throwing, a drag or an emote (see classic): out wider than at rest. */
const CLASSIC = { x: 0.25, y: -0.185, z: -0.44, rx: 0.2, ry: 0.22, rz: -0.25 } as const;

/** How much smaller the scepter is in your hand than your character's: a short length of it, not a pole across your view. */
const SCEPTER_SIZE = 0.6;
/** How the scepter leans in your view (see update): up, a little out to the right and away from you. */
const SCEPTER_TILT = new THREE.Euler(-0.3, 0, -0.35);
const tilt = new THREE.Quaternion();

/** Lifting the mug for a sip and lowering it again, in seconds. */
const SIP_TIME = 1.1;

interface Arm {
  group: THREE.Group;
  base: THREE.Vector3;
  baseRot: THREE.Euler;
  side: 1 | -1;
  /** Your character's sleeve and hand, as it has them on now (see dress). */
  wear: THREE.Group | null;
  /** On the right, a pointing finger, out only to point. */
  finger: THREE.Mesh | null;
  /** Green witch-fire round the hand for Halloween (see setCostume). */
  fire: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null;
}

/**
 * Your own hands in first person, dressed as your character is (see hands-wear.ts). They live in
 * their own small scene, drawn over the world with a cleared depth buffer, so they never poke
 * through desks or walls. Camera space: -z is forward.
 */
export class Hands {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.01, 5);
  private right: Arm;
  private left: Arm;
  private reachT = -1;
  private mug: THREE.Group;
  private wantsMug = false;
  /** A drink from the rooftop bar, held where the mug goes (and in its place). */
  private glass: { id: string; group: THREE.Group } | null = null;
  /** An issue card off the board, held low in front of you in both hands. */
  private holder = new THREE.Group();
  private card: HeldCard;
  /** A book off the bookshelf, open in both hands while you read (see read). */
  private bookHolder = new THREE.Group();
  private book: OpenBook | null = null;
  /** 0 → 1 as the card (or the book) comes up into view and the hands close in on it. */
  private carryK = 0;
  /** The basketball, held low in front of you in both hands (see holdBall). */
  private ball: THREE.Mesh;
  private wantsBall = false;
  /** 0 → 1 as the ball comes up into your hands. */
  private ballK = 0;
  /** How far into winding up a shot (0–1), and seconds into the follow-through after one (or -1). */
  private wind = 0;
  private shootT = -1;
  /** Seconds into a sip (negative while it waits for the reach to finish), or null. */
  private sipT: number | null = null;
  private sway = new THREE.Vector2();
  private last: { yaw: number; pitch: number } | null = null;
  private air = 0;
  private walk = 0;
  private ladderK = 0;
  private cig: THREE.Group;
  private ember: THREE.MeshToonMaterial;
  /** Each light, and how bright it is where it's brightest. */
  private lights: [THREE.Light, number][] = [];
  private lightLevel = 1;
  /** Seconds into a smoke break, or -1. Runs in step with your character's (see Person.setSmoking). */
  private smokeT = -1;
  /** The emote your character is doing, and how far into it (see Person.emote). */
  private emoting: { emote: Emote; t: number } | null = null;
  /** Sticks up out of the right fist for a thumbs up. */
  private thumbUp: THREE.Mesh;
  /** The holiday it is: witch-fire round your hands for Halloween (see setCostume). */
  private costume: Theme | null = null;
  /** Your character's scepter, if it's the king, copied into your right hand, and what it was copied from. */
  private scepter: THREE.Object3D | null = null;
  private scepterOf: THREE.Object3D | null = null;
  /** The Wardrobe.version the hands were last dressed from. */
  private dressed = -1;

  constructor(private me: Person) {
    const sun = new THREE.DirectionalLight('#fff1d6', 2);
    sun.position.set(-0.6, 1.4, 0.9);
    for (const l of [new THREE.HemisphereLight('#fff5e6', '#c9a27a', 1.5), new THREE.AmbientLight('#ffffff', 0.5), sun]) {
      this.scene.add(l);
      this.lights.push([l, l.intensity]);
    }
    this.right = this.arm(1);
    this.left = this.arm(-1);
    // In the left hand, handle in the palm, standing upright however the arm is turned.
    this.mug = coffeeMug();
    this.mug.position.set(0.09, -0.035, -0.03);
    this.mug.quaternion.setFromEuler(this.left.baseRot).invert();
    this.mug.visible = false;
    this.left.group.add(this.mug);
    // Held between the fingers of the right hand, lit end out past the knuckles.
    const cig = cigarette();
    this.cig = cig.group;
    this.ember = cig.ember;
    this.cig.scale.setScalar(0.55);
    this.cig.rotation.set(0.35, Math.PI + 0.5, 0);
    this.cig.position.set(-0.035, 0.03, -0.075);
    this.cig.visible = false;
    this.right.group.add(this.cig);
    this.thumbUp = mesh(new THREE.CapsuleGeometry(0.027, 0.035, 4, 10), new THREE.MeshBasicMaterial(), -0.035, 0.065, -0.005, false);
    this.thumbUp.rotation.z = 0.3;
    this.thumbUp.visible = false;
    this.right.group.add(this.thumbUp);
    // Tipped back, so you look down onto its front.
    this.holder.rotation.x = -0.35;
    this.scene.add(this.holder);
    this.card = new HeldCard(this.holder, 0.24);
    // Tipped further back than a card, so you look down into its pages.
    this.bookHolder.rotation.x = -0.8;
    this.bookHolder.scale.setScalar(0.7);
    this.scene.add(this.bookHolder);
    this.ball = ballMesh();
    this.ball.visible = false;
    this.scene.add(this.ball);
    this.dress();
  }

  /**
   * Puts on your hands what your character has on its arms now: its sleeves, cuffs and hands (the
   * king's velvet, gold and ermine, a Santa suit's fur and mittens), and the king's scepter in the right.
   */
  private dress() {
    const { wardrobe, rig } = this.me;
    this.dressed = wardrobe.version;
    const held = wardrobe.scepter;
    // Forward is +z on your character, so its right arm is armL (see person.ts).
    for (const [arm, from] of [
      [this.right, rig.armL],
      [this.left, rig.armR],
    ] as const) {
      if (arm.wear) undressCopy(arm.wear);
      const { group, hand } = dressArm(from, held);
      arm.group.add((arm.wear = group));
      if (hand && arm === this.right) {
        this.thumbUp.material = hand;
        if (arm.finger) arm.finger.material = hand;
      }
    }
    if (held === this.scepterOf) return;
    if (this.scepter) undressCopy(this.scepter);
    this.scepterOf = held;
    this.scepter = held ? holdCopy(held) : null;
    if (!this.scepter) return;
    this.scepter.scale.multiplyScalar(SCEPTER_SIZE);
    this.scepter.position.set(0, 0.01, -0.01);
    this.right.group.add(this.scepter);
  }

  /** The basketball in both hands, or not. The mug waits while your hands are full. */
  holdBall(on: boolean) {
    if (on === this.wantsBall) return;
    this.wantsBall = on;
    if (on) this.ballK = 0;
    this.holdMug(this.wantsMug);
  }

  /** Winding up a shot, 0 (not yet) to 1 (as hard as you throw): the ball comes down and in, ready to go. */
  windUp(k: number) {
    this.wind = k;
  }

  /** The shot: both hands up and out after the ball. */
  shoot() {
    this.shootT = 0;
    this.wind = 0;
  }

  /** Puts a lit cigarette in your right hand, or takes it away. */
  setSmoking(on: boolean) {
    if (on === this.smokeT >= 0) return;
    this.smokeT = on ? 0 : -1;
    this.cig.visible = on;
  }

  /** Where the cigarette's lit end is, in camera space (the hands' camera sits where the real one is). */
  cigTip(out: THREE.Vector3): THREE.Vector3 {
    this.right.group.updateMatrixWorld(true);
    return this.cig.localToWorld(out.set(0, 0, 0.09));
  }

  /**
   * Green witch-fire round your hands for Halloween, or not. What your hands have on for a holiday
   * comes from your character (see dress).
   */
  setCostume(theme: Theme | null) {
    if (theme === this.costume) return;
    this.costume = theme;
    for (const arm of [this.right, this.left]) {
      if (arm.fire) {
        arm.fire.removeFromParent();
        arm.fire.geometry.dispose();
        // The witch-fire's material is its own (its glow texture is shared, see glowTexture).
        arm.fire.material.dispose();
        arm.fire = null;
      }
      if (theme !== 'halloween') continue;
      arm.fire = witchFire(10);
      arm.group.add(arm.fire);
    }
  }

  /** How lit it is where you stand, 0–1 (see Sky.lightAt): your hands go dark out on a night street. */
  setLight(level: number) {
    const k = 0.25 + 0.75 * level;
    if (Math.abs(k - this.lightLevel) < 0.01) return;
    this.lightLevel = k;
    for (const [l, full] of this.lights) l.intensity = full * k;
  }

  setAspect(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Reach out with the right hand. */
  reach() {
    this.reachT = 0;
  }

  /** A mug of coffee in the left hand, or not. */
  holdMug(on: boolean) {
    this.wantsMug = on;
    const full = this.card.held || !!this.book || this.wantsBall;
    this.mug.visible = on && !full && !this.glass;
    if (this.glass) this.glass.group.visible = !full;
  }

  /** A drink from the rooftop bar in the left hand, or none (null). */
  holdDrink(d: Drink | null) {
    if ((d?.id ?? null) === (this.glass?.id ?? null)) return;
    if (this.glass) {
      putDownGlass(this.glass.group);
      this.glass = null;
    }
    if (d) {
      const group = drinkGlass(d);
      group.position.set(0.09, -0.035, -0.03);
      group.quaternion.setFromEuler(this.left.baseRot).invert();
      this.left.group.add(group);
      this.glass = { id: d.id, group };
    }
    this.holdMug(this.wantsMug);
  }

  /** An issue card in both hands, or none (null). The mug waits while the hands are full. */
  carry(card: CarriedIssue | null) {
    const was = this.card.held;
    this.card.set(card);
    if (!was) this.carryK = 0;
    this.holdMug(this.wantsMug);
  }

  /** An open book in both hands, its pages turning, or none. A card you carry waits. */
  read(on: boolean) {
    if (on === !!this.book) return;
    if (on) {
      this.book = new OpenBook();
      this.bookHolder.add(this.book.group);
      this.carryK = 0;
    } else {
      this.bookHolder.remove(this.book!.group);
      this.book!.dispose();
      this.book = null;
    }
    this.holder.visible = !on;
    this.holdMug(this.wantsMug);
  }

  /** Turns a page of the book you're reading now. */
  turnPage() {
    this.book?.turn();
  }

  /** Your hands' half of an emote: a wave, a thumbs up, a clap… in front of your eyes. */
  emote(id: EmoteId) {
    const emote = EMOTE_BY_ID.get(id);
    this.emoting = emote ? { emote, t: 0 } : null;
    this.thumbUp.visible = id === 'thumbs';
    if (this.right.finger) this.right.finger.visible = id === 'point' && this.costume !== 'christmas';
  }

  /** Raise the mug for a sip, once the right hand is back from the coffee machine. */
  sip() {
    this.sipT = -REACH_TIME * 0.6;
  }

  private arm(side: 1 | -1): Arm {
    const group = new THREE.Group();
    // The hand is at the group's middle, its sleeve running back from it past the bottom of the view
    // (see dress); the right one points a finger only to point (see emote).
    const finger = side === 1 ? mesh(new THREE.CapsuleGeometry(0.017, 0.045, 4, 10).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial(), -0.01, 0.01, -0.08, false) : null;
    if (finger) {
      finger.visible = false;
      group.add(finger);
    }
    // Out from the bottom corners of the view, the sleeves angled in toward the hands.
    const base = new THREE.Vector3(side * 0.18, -0.17, -0.5);
    const baseRot = new THREE.Euler(0.45, side * 0.55, side * -0.2);
    group.position.copy(base);
    group.rotation.copy(baseRot);
    this.scene.add(group);
    return { group, base, baseRot, side, wear: null, finger, fire: null };
  }

  /** Witch-fire curling up round your fingers, and flickering. */
  private burn(t: number) {
    for (const arm of [this.right, this.left]) {
      const fire = arm.fire;
      if (!fire) continue;
      const pos = fire.geometry.attributes.position as THREE.BufferAttribute;
      const n = pos.count;
      for (let i = 0; i < n; i++) {
        const rise = (t * 0.45 + i / n) % 1;
        const a = t * 2.4 * arm.side + (i / n) * Math.PI * 2;
        const r = 0.055 + Math.sin(t * 3 + i * 1.7) * 0.012 - rise * 0.02;
        pos.setXYZ(i, Math.cos(a) * r, -0.015 + rise * 0.11, -0.05 + Math.sin(a) * r * 1.3);
      }
      pos.needsUpdate = true;
      fire.material.opacity = 0.6 + 0.25 * Math.sin(t * 9 + arm.side) + 0.1 * Math.sin(t * 23);
      fire.material.size = 0.028 + 0.006 * Math.sin(t * 5 + arm.side);
    }
  }

  update(dt: number, t: number, s: HandsInput) {
    if (this.me.wardrobe.version !== this.dressed) this.dress();
    // Hands lag a touch behind quick turns of the head.
    if (this.last && dt > 0) {
      const dyaw = Math.atan2(Math.sin(s.yaw - this.last.yaw), Math.cos(s.yaw - this.last.yaw));
      const dpitch = s.pitch - this.last.pitch;
      const tx = THREE.MathUtils.clamp((dyaw / dt) * 0.012, -0.05, 0.05);
      const ty = THREE.MathUtils.clamp((-dpitch / dt) * 0.01, -0.04, 0.04);
      this.sway.x += (tx - this.sway.x) * Math.min(1, dt * 10);
      this.sway.y += (ty - this.sway.y) * Math.min(1, dt * 10);
    }
    this.last = { yaw: s.yaw, pitch: s.pitch };
    this.air += ((s.airborne && !s.grip ? 1 : 0) - this.air) * Math.min(1, dt * 8);
    this.ladderK += ((s.grip === 'ladder' ? 1 : 0) - this.ladderK) * Math.min(1, dt * 10);
    this.walk += ((s.walking ? 1 : 0) - this.walk) * Math.min(1, dt * 8);

    const breathe = Math.sin(t * 1.7) * 0.004;
    const step = Math.sin(s.walkPhase) * this.walk;
    const bounce = Math.sin(s.walkPhase * 2) * 0.006 * this.walk;
    const k = this.reachT >= 0 ? reachCurve(this.reachT / REACH_TIME) : 0;
    if (this.reachT >= 0) {
      this.reachT += dt;
      if (this.reachT >= REACH_TIME) this.reachT = -1;
    }
    let sip = 0;
    if (this.sipT !== null) {
      this.sipT += dt;
      sip = reachCurve(this.sipT / SIP_TIME);
      if (this.sipT >= SIP_TIME) this.sipT = null;
    }
    const shake = s.jitter * 0.004;
    this.carryK += ((this.card.held || this.book ? 1 : 0) - this.carryK) * Math.min(1, dt * 7);
    const carry = this.carryK;
    this.ballK += ((this.wantsBall ? 1 : 0) - this.ballK) * Math.min(1, dt * 9);
    const held = this.ballK;
    let throwK = 0;
    if (this.shootT >= 0) {
      this.shootT += dt;
      throwK = reachCurve(this.shootT / 0.45);
      if (this.shootT >= 0.45) this.shootT = -1;
    }

    for (const [arm, side] of [
      [this.right, 1],
      [this.left, -1],
    ] as const) {
      const p = arm.group.position.copy(arm.base);
      p.x += this.sway.x + side * this.air * 0.03 + step * 0.008;
      p.y += this.sway.y + breathe + bounce + this.air * 0.05;
      // Arms swing opposite each other while walking.
      p.z += side * step * 0.025;
      p.x += shake * Math.sin(t * 97 + side);
      p.y += shake * Math.sin(t * 131 + side * 2);
      arm.group.rotation.copy(arm.baseRot);
      arm.group.rotation.x += this.air * 0.2;
      // Holding the card: both hands in on its bottom corners, palms turned toward it, so the title shows.
      p.x -= side * 0.08 * carry;
      p.z -= 0.03 * carry;
      arm.group.rotation.z += side * 0.35 * carry;
      // Holding the ball: a hand on either side of it, palms in, lower and closer as the shot winds up.
      p.x -= side * 0.1 * held;
      p.y -= (0.09 + 0.06 * this.wind) * held;
      p.z += (-0.08 + 0.05 * this.wind) * held;
      arm.group.rotation.z += side * 0.7 * held;
      // The follow-through: up and out after it.
      p.x -= side * 0.06 * throwK;
      p.y += 0.22 * throwK;
      p.z -= 0.16 * throwK;
      arm.group.rotation.x += 0.9 * throwK;
      this.classic(arm, Math.max(carry, held, throwK));
    }
    // Up the ladder, hand over hand.
    const climb = Math.sin(s.walkPhase);
    for (const [arm, side] of [
      [this.right, 1],
      [this.left, -1],
    ] as const) {
      const g = arm.group;
      const lk = this.ladderK;
      g.position.x += (side * 0.19 - g.position.x) * lk;
      g.position.y += (0.06 + side * climb * 0.09 - g.position.y) * lk;
      g.position.z += (-0.46 - g.position.z) * lk;
      g.rotation.x += -0.55 * lk;
    }
    // The ball rides between them, coming up from below as you pick it up.
    this.ball.visible = this.wantsBall && held > 0.02;
    this.ball.position.set(this.sway.x + step * 0.008, this.sway.y + breathe + bounce + this.air * 0.05 - 0.28 - 0.06 * this.wind - 0.3 * (1 - held), -0.54 + 0.05 * this.wind);
    // The card rides along with the hands, coming up from below as you take it; so does the book.
    this.holder.position.set(this.sway.x + step * 0.008, this.sway.y + breathe + bounce + this.air * 0.05 - 0.115 - 0.3 * (1 - carry), -0.5);
    if (this.book) {
      this.bookHolder.position.set(this.holder.position.x, this.holder.position.y, -0.48);
      this.book.update(dt);
    }
    // The reach: the right hand jabs out toward the crosshair, the left pulls back a little.
    const r = this.right.group;
    r.position.x -= 0.16 * k;
    r.position.y += 0.09 * k;
    r.position.z -= 0.2 * k;
    r.rotation.x += 0.3 * k;
    r.rotation.y += 0.15 * k;
    r.rotation.z += 0.22 * k;
    this.left.group.position.y -= 0.025 * k;
    this.left.group.position.z += 0.03 * k;
    // The sip: the mug comes up to your mouth and tips toward you.
    const l = this.left.group;
    l.position.x += 0.17 * sip;
    l.position.y += 0.13 * sip;
    l.position.z += 0.14 * sip;
    l.rotation.x += 0.7 * sip;
    // A drag: the cigarette hand comes up to your mouth, just under the camera, and back down.
    if (this.smokeT >= 0) {
      this.smokeT += dt;
      const d = s.walking || s.airborne ? 0 : dragCurve(this.smokeT % SMOKE_CYCLE);
      this.classic(this.right, d);
      r.position.x -= 0.2 * d;
      r.position.y += 0.02 * d;
      r.position.z += 0.3 * d;
      r.rotation.x += 0.5 * d;
      this.ember.emissiveIntensity += ((d > 0.9 ? 1.4 : 0.3) - this.ember.emissiveIntensity) * Math.min(1, dt * 6);
    }
    if (this.emoting) this.emoteStep(dt, l);
    // The scepter shows while your right hand has nothing else to do, as on your character, and is
    // put away while the hand reaches out with E, so it never pokes into what you reach for.
    if (this.scepter) this.scepter.visible = this.smokeT < 0 && this.reachT < 0 && !this.card.held && !this.book && !this.wantsBall && this.shootT < 0 && !this.emoting && !s.grip && !this.me.wardrobe.rightHandFull;
    // Up out of the fist however the arm's turned, its orb by the bottom right corner of your view.
    if (this.scepter?.visible) this.scepter.quaternion.copy(r.quaternion).invert().multiply(tilt.setFromEuler(SCEPTER_TILT));
    if (this.costume === 'halloween') this.burn(t);
  }

  /**
   * Eases `arm` (already placed for this frame) by `w` toward where the hands used to rest, further out
   * and higher (CLASSIC): what holding, throwing, a drag and the emotes were shaped from.
   */
  private classic(arm: Arm, w: number) {
    if (w <= 0) return;
    const g = arm.group;
    g.position.x += (arm.side * CLASSIC.x - arm.base.x) * w;
    g.position.y += (CLASSIC.y - arm.base.y) * w;
    g.position.z += (CLASSIC.z - arm.base.z) * w;
    g.rotation.x += (CLASSIC.rx - arm.baseRot.x) * w;
    g.rotation.y += (arm.side * CLASSIC.ry - arm.baseRot.y) * w;
    g.rotation.z += (arm.side * CLASSIC.rz - arm.baseRot.z) * w;
  }

  /** Moves the hands (already placed for this frame) through the emote. */
  private emoteStep(dt: number, l: THREE.Group) {
    const e = this.emoting!;
    e.t += dt;
    const u = e.t;
    const { seconds, id } = e.emote;
    if (u >= seconds) {
      this.emoting = null;
      this.thumbUp.visible = false;
      if (this.right.finger) this.right.finger.visible = false;
      return;
    }
    const k = emoteEnvelope(u, seconds);
    const r = this.right.group;
    this.classic(this.right, k);
    this.classic(this.left, k);
    switch (id) {
      case 'wave':
        // Up in front of your shoulder (in from the edge, clear of the sidebar), rocking side to side.
        r.position.x += (-0.09 + Math.sin(u * 12) * 0.035) * k;
        r.position.y += 0.2 * k;
        r.rotation.x += 0.9 * k;
        r.rotation.z += Math.sin(u * 12) * 0.35 * k;
        break;
      case 'thumbs':
        // Up in front of you, fist level and thumb up, with a little pump.
        r.position.x -= 0.13 * k;
        r.position.y += (0.12 + Math.exp(-u * 3) * Math.sin(u * 14) * 0.03) * k;
        r.rotation.z += 0.25 * k;
        break;
      case 'clap': {
        const c = 0.5 - 0.5 * Math.cos(u * 19);
        for (const [g, side] of [
          [r, 1],
          [l, -1],
        ] as const) {
          g.position.x -= side * (0.1 + 0.085 * c) * k;
          g.position.y += 0.06 * k;
          g.rotation.z += side * 0.9 * k;
        }
        break;
      }
      case 'dance': {
        // Up and down by turns, two beats a second.
        const s = Math.sin(u * Math.PI * 2);
        r.position.y += (0.1 + 0.1 * s) * k;
        l.position.y += (0.1 - 0.1 * s) * k;
        r.position.x += s * 0.03 * k;
        l.position.x += s * 0.03 * k;
        break;
      }
      case 'point': {
        // Out toward the crosshair, like a reach you hold.
        const jab = 1 + Math.exp(-u * 4) * Math.sin(u * 16) * 0.15;
        r.position.x -= 0.16 * k;
        r.position.y += 0.09 * k;
        r.position.z -= 0.2 * k * jab;
        r.rotation.x += 0.3 * k;
        r.rotation.y += 0.15 * k;
        break;
      }
      case 'facepalm':
        // Palm up to your face, covering a corner of the view.
        r.position.x -= 0.12 * k;
        r.position.y += (0.17 + Math.sin(u * 5) * 0.01) * k;
        r.position.z += 0.2 * k;
        r.rotation.x += 0.9 * k;
        break;
    }
  }
}
