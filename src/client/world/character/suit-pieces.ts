import * as THREE from 'three';
import { mesh, toon } from '../toon';

// The small pieces the wardrobe's suits are made of, each a few shapes in the office's cartoon style:
// animal ears, a doctor's mortarboard and book, an athlete's headband, a DJ's party hat, sunglasses and
// glow sticks, a bathrobe's sash. Head pieces are head-local (the head is a ball 0.34 round, its middle at
// 0,0,0, the face looking down +z, the eyes at z 0.3); hand pieces are fist-local (the fist at 0,0,0 down
// an arm hanging along -y, the front of the arm toward +z).

const fines = new Map<string, THREE.MeshToonMaterial>();
/** A material for small bits, drawn without the cartoon outline, which would swallow them; shared, like toon's. */
function fine(color: string): THREE.MeshToonMaterial {
  let m = fines.get(color);
  if (!m) {
    m = toon(color).clone();
    m.userData.outlineParameters = { visible: false };
    fines.set(color, m);
  }
  return m;
}

/** A material of the piece's own, to free with it (see SuitOutfit), drawn without an outline. */
function owned<T extends THREE.Material>(m: T): T {
  m.userData.own = true;
  m.userData.outlineParameters = { visible: false };
  return m;
}

/** An ear, its base at 0,0,0 and its tip up +y: a cone flattened front to back, with a pink inside. */
function pointedEar(r: number, h: number, fur: string, inner: string): THREE.Group {
  const g = new THREE.Group();
  const outer = mesh(new THREE.ConeGeometry(r, h, 4, 1), toon(fur), 0, h / 2, 0);
  outer.rotation.y = Math.PI / 4;
  outer.scale.z = 0.45;
  g.add(outer);
  const pink = mesh(new THREE.ConeGeometry(r * 0.62, h * 0.72, 4, 1), fine(inner), 0, h * 0.4, r * 0.2, false);
  pink.rotation.y = Math.PI / 4;
  pink.scale.z = 0.3;
  g.add(pink);
  return g;
}

/** A pair of `ear()`s either side of the top of the head, `x` out and `y` up, each splayed out `splay` and tipped `tip`. */
function pair(ear: () => THREE.Object3D, x: number, y: number, z: number, splay: number, tip = 0): THREE.Group {
  const g = new THREE.Group();
  for (const side of [-1, 1]) {
    const e = ear();
    e.position.set(side * x, y, z);
    e.rotation.set(tip, 0, -side * splay);
    g.add(e);
  }
  return g;
}

/** Pointed cat ears, orange tabby with pink insides. */
export function catEars(): THREE.Group {
  return pair(() => pointedEar(0.11, 0.2, '#e8a04a', '#ffb3c1'), 0.21, 0.24, -0.02, 0.5, -0.1);
}

/** Floppy brown dog ears, hanging down either side of the head from the top. */
export function dogEars(): THREE.Group {
  const ear = () => {
    const g = new THREE.Group();
    // A flap flat against the side of the head: thin across, long, and wide front to back.
    const flap = mesh(new THREE.SphereGeometry(1, 16, 12), toon('#8a5a3b'), 0, -0.13, 0);
    flap.scale.set(0.045, 0.15, 0.085);
    g.add(flap);
    g.add(mesh(new THREE.SphereGeometry(0.06, 12, 10), toon('#8a5a3b'), 0, 0, 0));
    return g;
  };
  // Hung from high on the sides of the head, swung out a little at the bottom.
  return pair(ear, 0.31, 0.21, -0.03, -0.18);
}

/** Tall white bunny ears with pink insides, the right one bent over forward halfway up. */
export function bunnyEars(): THREE.Group {
  const white = toon('#fffaf3');
  const pink = fine('#ffb3c1');
  /** Half an ear, from 0 up to about 0.19, its pink inside to the front. */
  const half = () => {
    const g = new THREE.Group();
    const outer = mesh(new THREE.CapsuleGeometry(0.055, 0.09, 6, 12), white, 0, 0.09, 0);
    outer.scale.z = 0.55;
    const inner = mesh(new THREE.CapsuleGeometry(0.03, 0.08, 4, 10), pink, 0, 0.09, 0.022, false);
    inner.scale.z = 0.4;
    g.add(outer, inner);
    return g;
  };
  const g = new THREE.Group();
  for (const [side, bend] of [[-1, 0.12], [1, 1.05]] as const) {
    const ear = half();
    const top = half();
    top.position.y = 0.15;
    top.rotation.x = bend;
    ear.add(top);
    ear.position.set(side * 0.12, 0.29, -0.04);
    ear.rotation.set(-0.12, 0, -side * 0.18);
    g.add(ear);
  }
  return g;
}

/** A doctor's mortarboard: a black skull cap, a flat square board on it, and a gold tassel off one corner. */
export function mortarboard(): THREE.Group {
  const g = new THREE.Group();
  const black = toon('#1f1d26');
  const cap = mesh(new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), black, 0, 0.02, -0.01);
  g.add(cap);
  const board = mesh(new THREE.BoxGeometry(0.66, 0.035, 0.66), black, 0, 0.37, 0);
  g.add(board);
  const gold = toon('#e9b949');
  g.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 12), gold, 0, 0.395, 0, false));
  // The cord, along the board to its front right corner, and the tassel hanging off it.
  const cord = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), gold, 0.11, 0.393, 0.11, false);
  cord.rotation.set(Math.PI / 2, 0, 0);
  cord.rotation.order = 'YXZ';
  cord.rotation.y = Math.PI / 4;
  g.add(cord);
  const drop = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6), gold, 0.23, 0.34, 0.23, false);
  g.add(drop);
  g.add(mesh(new THREE.CylinderGeometry(0.018, 0.034, 0.08, 10), gold, 0.23, 0.26, 0.23));
  g.rotation.x = -0.12;
  return g;
}

/** A closed hardback book, carried at their side by its edge: it hangs below the fist, its covers to the sides. */
export function closedBook(): THREE.Group {
  const g = new THREE.Group();
  const cover = toon('#7a1e2c');
  for (const side of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.012, 0.24, 0.18), cover, side * 0.026, 0, 0));
  g.add(mesh(new THREE.BoxGeometry(0.045, 0.23, 0.17), toon('#fff4dc'), 0, 0, 0.004));
  g.add(mesh(new THREE.BoxGeometry(0.064, 0.24, 0.014), cover, 0, 0, -0.087));
  // A gold band across the spine.
  g.add(mesh(new THREE.BoxGeometry(0.066, 0.02, 0.016), fine('#e9b949'), 0, 0.06, -0.087, false));
  g.position.set(0, -0.1, 0.03);
  return g;
}

/** A towelling headband round the head, white with a red stripe, over the hair. */
export function headband(): THREE.Group {
  const g = new THREE.Group();
  const band = mesh(new THREE.TorusGeometry(0.368, 0.04, 8, 36), toon('#fffaf3'), 0, 0, 0);
  band.rotation.x = Math.PI / 2;
  band.scale.z = 1.25;
  g.add(band);
  const stripe = mesh(new THREE.TorusGeometry(0.398, 0.012, 6, 36), fine('#ef476f'), 0, 0, 0, false);
  stripe.rotation.x = Math.PI / 2;
  g.add(stripe);
  g.position.y = 0.14;
  g.rotation.x = -0.18;
  return g;
}

/** A pointed party hat, pink with yellow bands and a white pompom, perched on top of the head at a slant. */
export function partyHat(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.ConeGeometry(0.15, 0.36, 24, 1, true), toon('#ff6fb5'), 0, 0.18, 0));
  for (const [y, r] of [[0.07, 0.122], [0.17, 0.08]] as const) {
    const ring = mesh(new THREE.TorusGeometry(r, 0.012, 6, 24), fine('#ffd166'), 0, y, 0, false);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
  }
  g.add(mesh(new THREE.SphereGeometry(0.045, 12, 10), toon('#fffaf3'), 0, 0.37, 0));
  g.position.set(0.04, 0.3, -0.02);
  g.rotation.set(-0.1, 0, -0.22);
  return g;
}

/** Round black sunglasses over the eyes, their arms back to the ears. */
export function sunglasses(): THREE.Group {
  const g = new THREE.Group();
  const frame = fine('#1d1d1d');
  const lens = owned(new THREE.MeshPhongMaterial({ color: '#23233a', specular: '#9fb8ff', shininess: 80 }));
  for (const side of [-1, 1]) {
    const glass = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.016, 24), lens, side * 0.125, 0.03, 0.37, false);
    glass.rotation.x = Math.PI / 2;
    g.add(glass);
    const rim = mesh(new THREE.TorusGeometry(0.087, 0.012, 6, 24), frame, side * 0.125, 0.03, 0.372, false);
    g.add(rim);
    // An arm from the lens's outer edge back along the side of the head to the ear.
    const hinge = new THREE.Vector3(side * 0.205, 0.04, 0.35);
    const ear = new THREE.Vector3(side * 0.35, 0.04, 0.02);
    const arm = mesh(new THREE.BoxGeometry(0.014, 0.016, hinge.distanceTo(ear)), frame, 0, 0, 0, false);
    arm.position.copy(hinge).add(ear).multiplyScalar(0.5);
    arm.lookAt(arm.position.clone().add(ear.clone().sub(hinge)));
    g.add(arm);
  }
  g.add(mesh(new THREE.BoxGeometry(0.075, 0.014, 0.014), frame, 0, 0.06, 0.375, false));
  return g;
}

/**
 * A glow stick held through the fist, pointing forward, a little up and out to `side` (-1 for the right
 * hand, on -x; 1 for the left), and the material whose glow pulses.
 */
export function glowStick(color: string, side: 1 | -1): { group: THREE.Group; glow: THREE.MeshBasicMaterial } {
  const g = new THREE.Group();
  // Unlit, so it glows whatever the light, and no outline round a light.
  const glow = owned(new THREE.MeshBasicMaterial({ color }));
  const halo = owned(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
  const stick = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 10), glow, 0, 0, 0, false);
  stick.userData.outline = false;
  const aura = mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.38, 12), halo, 0, 0, 0, false);
  aura.userData.outline = false;
  g.add(stick, aura);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(side * 0.5, 0.35, 0.8).normalize());
  g.position.set(0, 0, 0.03);
  return { group: g, glow };
}

/** The bathrobe's sash, knotted at the front of the waist with its two ends hanging down. */
export function sashKnot(color: string): THREE.Group {
  const g = new THREE.Group();
  const towel = toon(color);
  g.add(mesh(new THREE.SphereGeometry(0.05, 12, 10), towel, 0, 0, 0));
  for (const [x, rz, len] of [[-0.035, 0.18, 0.2], [0.04, -0.12, 0.16]] as const) {
    const end = mesh(new THREE.BoxGeometry(0.06, len, 0.02), towel, x, -len / 2 - 0.02, 0.01);
    end.rotation.z = rz;
    g.add(end);
  }
  return g;
}
