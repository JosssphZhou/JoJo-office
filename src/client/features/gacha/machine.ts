import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GACHA_MACHINE, GACHA_PRICE, type Rarity } from '../../../shared/gacha';
import { tr, trf } from '../../i18n';
import { mergeByColor, mesh, roundedBox, textPlane, toon, toonUnique } from '../../world/toon';
import { ballGlint, glass } from './glass';

// The lobby's capsule machine (shared/gacha.ts), built here in code: a rose-red body with a cream
// front, 「扭蛋」 on its sides, a glass dome on top with a dozen capsules in it, and on its front the coin slot with
// what a draw costs, the crank and the chute's flap. A draw turns it (TURN): the crank goes round, the capsules
// shake, the flap pops open and a capsule rolls out and opens in front of it. Built facing +z: world.ts turns it.

const ROSE = '#d6336c';
const ROSE_DARK = '#a61e4d';
const CREAM = '#fff6e0';
const CHROME = '#d5dde2';
const INK = '#2b2d42';
/** The capsules' colors in the dome. */
const CAPSULES = ['#ff6b6b', '#ffd43b', '#4dabf7', '#69db7c', '#b197fc'];
/** The color of each rarity: on the capsule that comes out, and the ribbon on the card (ui.ts). Gray, blue, gold. */
export const RARITY_COLOR: Record<Rarity, string> = { common: '#adb5bd', rare: '#4dabf7', epic: '#fcc419' };

/**
 * A draw, in seconds from when the machine hears of it: the coins fly from the jar to the slot, the crank turns
 * (the capsules shake), the flap pops and the capsule rolls out, it opens, the card shows what was in it
 * (index.ts), and the capsule's halves are gone.
 */
export const TURN = { coins: 0.5, crank: [0.5, 1.1], out: [1.6, 1.9], open: [1.9, 2.3], reveal: 2.3, gone: 3.6 } as const;

/** Where the dome's capsules sit, round its floor and one ring above. */
const PACKED: [number, number, number][] = [
  [0, 1.2, 0],
  ...Array.from({ length: 6 }, (_, i): [number, number, number] => [Math.cos((i * Math.PI) / 3) * 0.15, 1.25, Math.sin((i * Math.PI) / 3) * 0.15]),
  ...Array.from({ length: 5 }, (_, i): [number, number, number] => [Math.cos(((i + 0.5) * 2 * Math.PI) / 5) * 0.12, 1.37, Math.sin(((i + 0.5) * 2 * Math.PI) / 5) * 0.12]),
];
const CAPSULE_R = 0.066;
/** The front's things: the coin slot's middle, the crank's, the chute's (its flap hangs from `flapTop`). */
const SLOT = new THREE.Vector3(-0.12, 0.95, 0.37);
const CRANK = new THREE.Vector3(0, 0.72, 0.36);
const CHUTE = { y: 0.33, flapTop: 0.405, z: 0.362 };
/** The capsule that comes out: a little bigger than those in the dome, to be seen from across the floor. */
const PRIZE_R = 0.09;
/** Where it ends up, rolled out on the floor in front. */
const ROLLED = new THREE.Vector3(0, PRIZE_R, 0.7);

const ease = (k: number) => k * k * (3 - 2 * k);
const clamp01 = (k: number) => Math.min(1, Math.max(0, k));

export interface Machine {
  group: THREE.Group;
  /** The coin slot, in the floor's coordinates. */
  slot(): THREE.Vector3;
  /** Over its dome, where a line about a draw floats (in the floor's coordinates). */
  above(): THREE.Vector3;
  /** Turns for a draw of a prize as rare as `rarity` (see TURN). */
  turn(rarity: Rarity): void;
  /** The flap rattles and stays shut: not enough coins. */
  rattle(): void;
  /** Says on its front what a draw costs, or that every prize is out. */
  sign(allOut: boolean): void;
  /** Seconds since the last draw began (Infinity before the first). */
  readonly since: number;
  update(dt: number): void;
}

/** A sign's words on a plane `width` across, facing +z. */
function signPlane(text: string, width: number) {
  const plane = textPlane(text, { bg: CREAM, color: ROSE_DARK, size: 56, border: '#f2cf91' });
  const w = (plane.geometry as THREE.PlaneGeometry).parameters.width;
  plane.scale.setScalar(width / w);
  return plane;
}

export function buildMachine(): Machine {
  const { size, body, domeY, domeR } = GACHA_MACHINE;
  const group = new THREE.Group();
  group.name = 'capsule-machine';

  // What never moves, one mesh: the plinth and the body, the front panel, the slot's plate, the chute and its tray, the dome's collar and cap.
  const still = new THREE.Group();
  still.add(mesh(new THREE.BoxGeometry(size, 0.06, size), toon(ROSE_DARK), 0, 0.03, 0));
  still.add(mesh(roundedBox(size - 0.02, body - 0.06, size - 0.02, 0.08), toon(ROSE), 0, 0.06 + (body - 0.06) / 2, 0));
  still.add(mesh(new THREE.BoxGeometry(0.52, 0.86, 0.02), toon(CREAM), 0, 0.6, size / 2 - 0.005));
  still.add(mesh(new THREE.BoxGeometry(0.14, 0.12, 0.02), toon(CHROME), SLOT.x, SLOT.y, SLOT.z - 0.01));
  still.add(mesh(new THREE.BoxGeometry(0.018, 0.075, 0.006), toon(INK), SLOT.x, SLOT.y, SLOT.z + 0.002));
  still.add(mesh(new THREE.BoxGeometry(0.22, 0.17, 0.01), toon(INK), 0, CHUTE.y, CHUTE.z - 0.004));
  still.add(mesh(new THREE.BoxGeometry(0.28, 0.03, 0.13), toon(CHROME), 0, 0.235, size / 2 + 0.055));
  still.add(mesh(new THREE.CylinderGeometry(domeR - 0.02, domeR - 0.01, 0.07, 32), toon(CHROME), 0, body + 0.03, 0));
  still.add(mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.06, 20), toon(CHROME), 0, domeY + domeR + 0.01, 0));
  still.add(mesh(new THREE.SphereGeometry(0.035, 12, 8), toon(ROSE), 0, domeY + domeR + 0.06, 0));
  group.add(mergeByColor(still));

  // 「扭蛋」 on both sides: one mesh of two planes, sharing the sign's picture.
  const side = signPlane(tr('Capsules'), 0.42);
  const planes = [1, -1].map((s) => {
    const g = side.geometry.clone();
    g.scale(side.scale.x, side.scale.y, 1);
    g.rotateY((s * Math.PI) / 2);
    g.translate(s * (size / 2 - 0.005), 0.66, 0);
    return g;
  });
  group.add(new THREE.Mesh(mergeGeometries(planes)!, side.material));
  side.geometry.dispose();

  // The front's sign over the slot: what a draw costs, or that every prize is out.
  let front = signPlane(trf('{0} coins a draw', GACHA_PRICE), 0.2);
  const placeFront = (plane: THREE.Mesh) => plane.position.set(0.11, SLOT.y, SLOT.z - 0.004);
  placeFront(front);
  group.add(front);

  // The crank: a chrome disc and its handle, turning about its axle (z).
  const crankParts = new THREE.Group();
  const disc = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 24), toon(CHROME), 0, 0, 0.02, false);
  disc.rotation.x = Math.PI / 2;
  crankParts.add(disc, mesh(new THREE.BoxGeometry(0.17, 0.04, 0.03), toon(ROSE_DARK), 0, 0, 0.05, false));
  const crank = mergeByColor(crankParts);
  crank.position.copy(CRANK);
  group.add(crank);

  // The chute's flap, hung from its top edge: it swings out when a capsule comes, and rattles when there aren't enough coins.
  const flap = new THREE.Group();
  flap.position.set(0, CHUTE.flapTop, CHUTE.z + 0.006);
  flap.add(mesh(new THREE.BoxGeometry(0.2, 0.15, 0.012), toon(CHROME), 0, -0.075, 0, false));
  group.add(flap);

  // The glass dome, and the capsules in it: one mesh for all twelve, each its color.
  group.add(glass(new THREE.SphereGeometry(domeR, 32, 20), ballGlint(domeR)).translateY(domeY));
  const capsules = new THREE.InstancedMesh(new THREE.SphereGeometry(CAPSULE_R, 14, 10), toon('#ffffff'), PACKED.length);
  const spot = new THREE.Object3D();
  const place = (jiggle: number) => {
    PACKED.forEach(([x, y, z], i) => {
      spot.position.set(x + Math.sin(i * 7.1 + jiggle * 31) * jiggle * 0.02, y + Math.abs(Math.sin(i * 3.3 + jiggle * 43)) * jiggle * 0.05, z + Math.cos(i * 5.7 + jiggle * 37) * jiggle * 0.02);
      spot.updateMatrix();
      capsules.setMatrixAt(i, spot.matrix);
    });
    capsules.instanceMatrix.needsUpdate = true;
  };
  PACKED.forEach((_, i) => capsules.setColorAt(i, new THREE.Color(CAPSULES[i % CAPSULES.length])));
  place(0);
  group.add(capsules);

  // The capsule that comes out: a clear top half and a bottom half in the prize's rarity, and the ring that spreads as it opens.
  const prize = new THREE.Group();
  const lidMat = toonUnique('#fffaf3');
  lidMat.side = THREE.DoubleSide;
  const lid = mesh(new THREE.SphereGeometry(PRIZE_R, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), lidMat, 0, 0, 0, false);
  // Open, you see into it: its inside is its color too.
  const cupMat = toonUnique(RARITY_COLOR.common);
  cupMat.side = THREE.DoubleSide;
  const cup = mesh(new THREE.SphereGeometry(PRIZE_R, 18, 9, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), cupMat, 0, 0, 0, false);
  prize.add(lid, cup);
  prize.visible = false;
  group.add(prize);
  const ringMat = new THREE.MeshBasicMaterial({ color: RARITY_COLOR.common, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.1, 40), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(ROLLED.x, 0.02, ROLLED.z);
  ring.visible = false;
  group.add(ring);

  let since = Infinity;
  let rattle = Infinity;
  let allOut = false;

  return {
    group,
    slot: () => group.localToWorld(SLOT.clone()),
    above: () => group.localToWorld(new THREE.Vector3(0, domeY + domeR + 0.45, 0)),
    get since() {
      return since;
    },
    turn(rarity) {
      since = 0;
      cupMat.color.set(RARITY_COLOR[rarity]);
      ringMat.color.set(RARITY_COLOR[rarity]);
    },
    rattle() {
      rattle = 0;
    },
    sign(out) {
      if (out === allOut) return;
      allOut = out;
      const next = signPlane(out ? tr('All collected') : trf('{0} coins a draw', GACHA_PRICE), 0.2);
      placeFront(next);
      group.remove(front);
      front.geometry.dispose();
      front.material.map?.dispose();
      front.material.dispose();
      group.add((front = next));
    },
    update(dt) {
      since += dt;
      rattle += dt;
      const t = since;
      // The crank goes round once; the capsules shake while it turns and settle after.
      const [c0, c1] = TURN.crank;
      crank.rotation.z = -Math.PI * 2 * ease(clamp01((t - c0) / (c1 - c0)));
      const shaking = t >= c0 && t < c1 + 0.3;
      if (shaking || t - dt < c1 + 0.3) place(shaking ? Math.max(0, 1 - (t - c0) / (c1 - c0 + 0.3)) * Math.min(1, (t - c0) * 6) : 0);
      // The flap: out as the capsule comes, swinging shut again; or rattling, shut.
      const [o0, o1] = TURN.out;
      const out = t >= o0 && t < o0 + 0.6 ? Math.sin(Math.PI * clamp01((t - o0) / 0.6)) : 0;
      const shake = rattle < 0.6 ? Math.abs(Math.sin(rattle * 30)) * -0.32 * (1 - rattle / 0.6) : 0;
      flap.rotation.x = -1.1 * out + shake;
      // The capsule: out of the chute, rolling to where it opens, the lid flying up, then both halves shrinking away.
      prize.visible = t >= o0 && t < TURN.gone;
      if (prize.visible) {
        const roll = ease(clamp01((t - o0) / (o1 - o0)));
        prize.position.set(0, CHUTE.y + (ROLLED.y - CHUTE.y) * roll + Math.sin(Math.PI * roll) * 0.05, CHUTE.z + (ROLLED.z - CHUTE.z) * roll);
        prize.rotation.set(roll * 5, 0, 0);
        const [p0, p1] = TURN.open;
        const open = ease(clamp01((t - p0) / (p1 - p0)));
        if (t >= p0) prize.rotation.set(0, 0, 0);
        lid.position.set(0, open * 0.16, -open * 0.05);
        lid.rotation.x = -open * 1.1;
        const fade = clamp01((t - TURN.reveal - 0.4) / (TURN.gone - TURN.reveal - 0.4));
        prize.scale.setScalar(1 - fade);
        // The ring of the prize's color spreading over the floor as it opens.
        const r = (t - p0) / 0.9;
        ring.visible = r >= 0 && r < 1;
        ring.scale.setScalar(1 + r * 6);
        ringMat.opacity = 0.8 * (1 - r);
      } else ring.visible = false;
    },
  };
}
