// The owl's body: a round cartoon snowy owl, white with a few dark flecks and amber eyes, built from
// toon shapes like the office's other animals (no ready-made CC0 owl with a rig was to be had: see the
// handoff). Its moving parts are what the flight (flight.ts) and the loft (index.ts) pose: the wings
// fold and flap, the head swivels the way an owl's does, the eyes blink, and a letter rides in its beak.
import * as THREE from 'three';
import { mesh, toon, toonUnique } from '../../world/toon';

const WHITE = '#f8f6f0';
const CREAM = '#ece6d6';
const FLECK = '#34343c';
const AMBER = '#f4b41a';
const INK = '#17171c';
const BEAK = '#3a3a40';
const PAPER = '#fff4d8';
const PAPER_FLAP = '#efdcae';
const WAX = '#b3261e';
const DOT = '#ff3b30';

const details = new Map<string, THREE.MeshToonMaterial>();
/** Small bits (eyes, flecks, the seal) are drawn without the cartoon outline, which would swallow them. */
function detail(color: string): THREE.MeshToonMaterial {
  let m = details.get(color);
  if (!m) {
    m = toonUnique(color);
    m.userData.outlineParameters = { visible: false };
    details.set(color, m);
  }
  return m;
}

/** A low-poly ball, squashed to `sx, sy, sz`. */
function ball(r: number, sx: number, sy: number, sz: number, w = 12, h = 9): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz);
}

/** A dark fleck lying on a surface at `at`, facing out along `normal`. */
function fleck(at: THREE.Vector3, normal: THREE.Vector3, w: number, h: number): THREE.Mesh {
  const m = mesh(ball(1, w, h, 0.012, 7, 5), detail(FLECK), at.x, at.y, at.z, false);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
  return m;
}

/** A letter: an envelope with its flap and a wax seal; `dot` adds the little red dot that says someone is waiting. */
export function letter(dot = false): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.26, 0.012, 0.17), toon(PAPER), 0, 0.006, 0));
  const flap = new THREE.Shape();
  flap.moveTo(-0.13, 0);
  flap.lineTo(0.13, 0);
  flap.lineTo(0, -0.1);
  flap.closePath();
  const f = mesh(new THREE.ShapeGeometry(flap), detail(PAPER_FLAP), 0, 0.0125, -0.085, false);
  f.rotation.x = -Math.PI / 2;
  g.add(f);
  g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.008, 10), detail(WAX), 0, 0.016, 0.012, false));
  if (dot) {
    const d = mesh(new THREE.SphereGeometry(0.034, 12, 8), toon(DOT, { emissive: '#7a0000' }), 0.115, 0.04, -0.07, false);
    d.name = 'owl-dot';
    g.add(d);
    g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 16), detail('#ffffff'), 0.115, 0.016, -0.07, false));
  }
  return g;
}

export class OwlModel {
  readonly root = new THREE.Group();
  /** Leans forward in flight; everything but the root's place and heading hangs off it. */
  private body = new THREE.Group();
  private head = new THREE.Group();
  private wings: { pivot: THREE.Group; side: 1 | -1 }[] = [];
  private lids: THREE.Mesh[] = [];
  private feet = new THREE.Group();
  /** The letter in its beak, shown while it carries one. */
  readonly beakLetter: THREE.Group;
  private t = Math.random() * 10;
  private flapPhase = 0;
  private nextBlink = 1 + Math.random() * 3;
  private blinkT = -1;
  /** 0 folded … 1 spread, eased toward `wantSpread`. */
  private spread = 0;
  wantSpread = 0;
  /** Flapping (true) or gliding with the wings out (false). */
  flapping = false;
  /** The head's turn from the body (radians, + is to the owl's left), eased toward `wantLook`. */
  private look = 0;
  wantLook = 0;
  /** How far forward it leans (radians), eased toward `wantLean`. */
  private lean = 0;
  wantLean = 0;
  /** Its own copies of its materials, made the first time it fades (the shared ones are the office's). */
  private faded: THREE.Material[] | null = null;
  private opacityNow = 1;

  constructor(scale = 1) {
    this.root.add(this.body);
    // A touch of glow keeps it snow-white in the office's warm light, its shaded side too.
    const white = toon(WHITE, { emissive: '#3b3934' });
    const cream = toon(CREAM, { emissive: '#2e2c27' });

    // Body: an egg, wider low down, with a fluffy chest and a ruff the head sits down into.
    this.body.add(mesh(ball(0.22, 1.02, 1.1, 0.95), white, 0, 0.25, 0));
    this.body.add(mesh(ball(0.16, 1, 1.05, 0.7), white, 0, 0.22, 0.07));
    this.body.add(mesh(ball(0.17, 1.1, 0.8, 0.95), white, 0, 0.4, 0));
    // A few dark flecks on the back and sides (a snowy owl has only a few).
    const flecks: [number, number, number][] = [
      [0.6, 0.34, 1.7], [-0.55, 0.3, 1.8], [0.05, 0.4, 2], [1.9, 0.2, 1.5], [-1.95, 0.23, 1.4], [2.6, 0.32, 0.8], [-2.65, 0.29, 0.8],
    ];
    for (const [a, y, s] of flecks) {
      const r = 0.215 * Math.sqrt(Math.max(0, 1 - ((y - 0.26) / (0.22 * 1.15)) ** 2));
      const dir = new THREE.Vector3(Math.sin(a + Math.PI), 0, Math.cos(a + Math.PI));
      const at = dir.clone().multiplyScalar(r * 0.98).setY(y);
      this.body.add(fleck(at, dir, 0.012 * s, 0.008 * s));
    }
    // Tail: a short fan at the back, two dark bars across it.
    const tail = new THREE.Group();
    tail.add(mesh(ball(0.1, 0.85, 0.22, 1.2, 9, 6), white, 0, 0, -0.05));
    for (const x of [-0.03, 0.035]) tail.add(fleck(new THREE.Vector3(x, 0.021, -0.09), new THREE.Vector3(0, 1, 0), 0.012, 0.008));
    tail.position.set(0, 0.1, -0.15);
    tail.rotation.x = 0.85;
    this.body.add(tail);

    // Feet: feathered legs and dark talons, the toes gripping whatever it stands on.
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.add(mesh(ball(0.05, 1, 1.1, 1, 8, 6), white, 0, 0.05, 0));
      for (const a of [-0.45, 0, 0.45]) {
        const toe = mesh(new THREE.ConeGeometry(0.012, 0.055, 5), detail(INK), Math.sin(a) * 0.045, 0.012, 0.04 + Math.cos(a) * 0.01, false);
        toe.rotation.x = Math.PI / 2;
        toe.rotation.z = -a;
        leg.add(toe);
      }
      leg.position.set(s * 0.075, 0, 0.04);
      this.feet.add(leg);
    }
    this.body.add(this.feet);

    // Wings: each folds down along its side and opens straight out, the dark-barred tips last.
    for (const side of [1, -1] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.185, 0.4, -0.02);
      const wing = new THREE.Group();
      wing.add(mesh(ball(0.21, 1, 0.16, 0.9, 10, 6), white, side * 0.18, 0, -0.03));
      wing.add(mesh(ball(0.16, 1, 0.12, 0.75, 9, 5), cream, side * 0.37, -0.005, -0.06));
      for (let i = 0; i < 4; i++) {
        const feather = mesh(ball(0.07, 1.4, 0.12, 0.42, 7, 4), white, side * (0.42 + i * 0.022), -0.008, -0.1 - i * 0.04);
        feather.rotation.y = side * (0.5 + i * 0.12);
        wing.add(feather);
      }
      // A few dark flecks on top, and the dark bars a snowy owl's wingtips have.
      for (const [x, z] of [[0.2, -0.04], [0.33, 0.02], [0.45, -0.13]]) wing.add(fleck(new THREE.Vector3(side * x, 0.03, z), new THREE.Vector3(0, 1, 0), 0.013, 0.008));
      pivot.add(wing);
      this.body.add(pivot);
      this.wings.push({ pivot, side });
    }

    // Head: a big round head with a pale facial disc, amber eyes and a little dark beak half-hidden in feathers.
    this.head.position.set(0, 0.41, 0.01);
    this.body.add(this.head);
    this.head.add(mesh(ball(0.19, 1.1, 0.92, 1), white, 0, 0.1, 0));
    this.head.add(mesh(ball(0.15, 1.08, 0.86, 0.36, 14, 10), toon('#ffffff', { emissive: '#45433d' }), 0, 0.09, 0.128));
    const lidMat = detail(WHITE);
    lidMat.emissive.set('#3b3934');
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 16).rotateX(Math.PI / 2), detail(INK), 0, 0, 0, false));
      eye.add(mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.012, 16).rotateX(Math.PI / 2), detail(AMBER), 0, 0, 0.004, false));
      eye.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 14).rotateX(Math.PI / 2), detail(INK), 0, 0, 0.008, false));
      eye.add(mesh(new THREE.SphereGeometry(0.009, 8, 6), detail('#ffffff'), 0.012, 0.014, 0.014, false));
      // The lid: a white shell that drops over the eye to blink, the way the brow feathers look half-shut.
      const lid = mesh(new THREE.SphereGeometry(0.056, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), lidMat, 0, 0, 0.004, false);
      lid.rotation.x = Math.PI / 2;
      lid.scale.set(1, 0.4, 1);
      lid.visible = false;
      eye.add(lid);
      this.lids.push(lid);
      // A stern, kind brow over each eye.
      eye.add(mesh(ball(0.05, 1.2, 0.28, 0.5, 9, 5), white, -s * 0.004, 0.045, -0.002, false));
      eye.position.set(s * 0.074, 0.11, 0.172);
      eye.rotation.y = s * 0.3;
      this.head.add(eye);
    }
    const beak = mesh(new THREE.ConeGeometry(0.024, 0.065, 6), toon(BEAK), 0, 0.05, 0.2);
    beak.rotation.x = Math.PI / 2 + 0.55;
    this.head.add(beak);
    this.head.add(mesh(ball(0.038, 1.4, 0.8, 0.8, 8, 5), white, 0, 0.078, 0.192));

    this.beakLetter = letter();
    this.beakLetter.position.set(0, 0.01, 0.23);
    this.beakLetter.rotation.set(0.25, 0, 0);
    this.beakLetter.scale.setScalar(0.85);
    this.beakLetter.visible = false;
    this.head.add(this.beakLetter);

    this.root.scale.setScalar(scale);
    this.fold(1);
  }

  /** How see-through it is: 1 solid … 0 gone (and not drawn at all). */
  set opacity(k: number) {
    if (k === this.opacityNow) return;
    if (!this.faded) {
      const own = new Map<THREE.Material, THREE.Material>();
      this.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || Array.isArray(m.material)) return;
        let c = own.get(m.material);
        if (!c) {
          c = m.material.clone();
          own.set(m.material, c);
        }
        m.material = c;
      });
      this.faded = [...own.values()];
    }
    const solid = k >= 0.999;
    for (const m of this.faded) {
      if (m.transparent === solid) m.needsUpdate = true;
      m.transparent = !solid;
      m.opacity = solid ? 1 : k;
    }
    this.opacityNow = k;
    this.body.visible = k > 0.02;
  }

  /** Whether it has a letter in its beak. */
  carry(on: boolean) {
    this.beakLetter.visible = on;
  }

  /** Poses the wings: 1 folded at its sides, 0 spread, with `flap` (radians) of beat on top. */
  private fold(k: number, flap = 0) {
    for (const { pivot, side } of this.wings) {
      const spreadZ = side * flap;
      // Folded: turned to hang down the side (z), swung back toward the tail (x), tucked in a little (y).
      pivot.rotation.set(THREE.MathUtils.lerp(0, 0.42, k), THREE.MathUtils.lerp(0, side * 0.42, k), THREE.MathUtils.lerp(spreadZ, -side * 1.5, k));
      pivot.scale.setScalar(THREE.MathUtils.lerp(1, 0.74, k));
    }
  }

  /** Advances the owl's own motions (the beat, the blink, the head's swivel) by `dt` seconds. */
  update(dt: number) {
    this.t += dt;
    const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
    this.spread = ease(this.spread, this.wantSpread, 7);
    this.lean = ease(this.lean, this.wantLean, 5);
    // An owl's head moves quickly and stops dead.
    this.look = ease(this.look, this.wantLook, 9);
    const beat = this.flapping ? 9.5 : 0;
    this.flapPhase += dt * beat;
    const flap = this.flapping ? Math.sin(this.flapPhase) * 0.75 + 0.1 : 0.12 + Math.sin(this.t * 1.7) * 0.05;
    this.fold(1 - this.spread, flap * this.spread);
    this.body.rotation.x = this.lean;
    // In flight the head stays level as the body leans, and the body rises and falls with each beat.
    this.head.rotation.set(-this.lean * 0.8 * this.spread, this.look, 0);
    this.body.position.y = this.flapping ? -Math.sin(this.flapPhase) * 0.025 : Math.sin(this.t * 2.1) * 0.006 * (1 - this.spread);
    this.feet.visible = this.spread < 0.98 || !this.flapping;
    this.feet.position.set(0, this.spread * 0.04, -this.spread * 0.06);
    this.feet.rotation.x = this.spread * 0.9;
    // A blink now and then.
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blinkT = 0;
      this.nextBlink = 2.5 + Math.random() * 4;
    }
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const shut = this.blinkT < 0.16;
      for (const lid of this.lids) lid.visible = shut;
      if (!shut) this.blinkT = -1;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}
