import * as THREE from 'three';
import { COIN_JAR, JAR_SIZES, jarSize } from '../../../shared/gacha';
import { trf } from '../../i18n';
import { model } from '../../world/models';
import { sceneFont, sceneText } from '../../world/scene-text';
import { SCENE_WEIGHT } from '../../world/scene-type';
import { mergeByColor, mesh, toon, toonUnique } from '../../world/toon';
import { glass as glassOf, sideGlint } from './glass';

// The coin jar by the lobby's capsule machine (shared/gacha.ts): a glass jar on a wooden stand, as many coins in it
// as the office has to spend, and a brass plate on the stand's front with the number. The jar is the size for how
// many coins it has ever had (JAR_SIZES), and never gets smaller again. A coin dropping in falls from over its mouth
// onto the pile; a draw sends coins flying out of its mouth (world.ts). Built facing +z: world.ts turns it.

const WOOD = '#c98b5a';
const WOOD_DARK = '#8a5a3b';
const BRASS = '#d9a441';
/** The coins' gold, as the dispatcher machine's (features/slot/coins.ts). */
const GOLD = { color: '#ffc300', emissive: '#6b4a00' };
/** How big a coin is across (m). */
export const COIN_SIZE = 0.075;
/** The most coins lying loose on top of the pile: past that the pile is only higher. */
const LOOSE = 60;
/** Up to this many coins lie loose on the jar's floor, with no pile under them. */
const NO_PILE = 8;
/** How long a coin takes to fall in, how long between two when several come at once, the jar's bounce up a size and the plate's jump (s). */
const FALL_S = 0.6;
const NEXT_S = 0.3;
const BOUNCE_S = 0.4;
const JUMP_S = 0.25;
/** The plate's canvas (px). */
const PLATE_PX = { w: 384, h: 128 };

/** The coins' material: one for the pile, the loose ones and the ones in the air. */
export const coinMaterial = () => toon(GOLD.color, { emissive: GOLD.emissive });

/** A coin's shape: Quaternius's model lying flat, COIN_SIZE across; or a plain disc when it didn't load. */
export function coinGeometry(): THREE.BufferGeometry {
  const found = model('gacha-coin')?.scene.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined;
  if (!found) return new THREE.CylinderGeometry(COIN_SIZE / 2, COIN_SIZE / 2, COIN_SIZE * 0.24, 20);
  // Its own geometry lies flat (thin along y): the node over it only stands it on its edge.
  const geo = found.geometry.clone();
  geo.center();
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const s = COIN_SIZE / Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  geo.scale(s, s, s);
  return geo;
}

/** Where each loose coin lies, the same on every page: round the pile's top (angle and how far out, 0 to 1), tipped, turned and how high in the heap. */
const SCATTER = (() => {
  let seed = 0x9e3779b9;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  return Array.from({ length: LOOSE }, () => ({ a: rnd() * Math.PI * 2, r: Math.sqrt(rnd()), tipX: (rnd() - 0.5) * 0.7, tipZ: (rnd() - 0.5) * 0.7, turn: rnd() * Math.PI * 2, heap: rnd() }));
})();

export interface Jar {
  group: THREE.Group;
  /** The middle of its mouth, in the floor's coordinates: where coins go in and come out. */
  mouth(): THREE.Vector3;
  /** Shows `coins` in the jar, in the size for `earned`, at once. */
  set(coins: number, earned: number): void;
  /**
   * One coin falls in from over the mouth, then the jar shows `coins` in the size for `earned`: the pile up a coin,
   * the plate's number jumping, the jar bouncing up a size if it's outgrown this one. `landed` once it's in.
   */
  drop(coins: number, earned: number, landed: () => void): void;
  update(dt: number): void;
}

/** Paints the brass plate: 「金币 N」. */
function paintPlate(canvas: HTMLCanvasElement, coins: number) {
  const g = canvas.getContext('2d')!;
  const { w, h } = PLATE_PX;
  const brass = g.createLinearGradient(0, 0, 0, h);
  brass.addColorStop(0, '#f6d27a');
  brass.addColorStop(1, '#c9932f');
  g.fillStyle = brass;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#8a5a1e';
  g.lineWidth = 8;
  g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = '#4a2e0e';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = sceneFont(SCENE_WEIGHT.title, 62);
  sceneText(g, trf('Coins {0}', coins), w / 2, h / 2 + 4, w - 40);
}

export function buildJar(coin: THREE.BufferGeometry): Jar {
  const { size, base } = COIN_JAR;
  const group = new THREE.Group();
  group.name = 'coin-jar';

  // The stand: a wooden box with a darker lip on top, and the plate's brass frame on its front. One mesh.
  const stand = new THREE.Group();
  stand.add(mesh(new THREE.BoxGeometry(size, base - 0.04, size), toon(WOOD), 0, (base - 0.04) / 2, 0));
  stand.add(mesh(new THREE.BoxGeometry(size + 0.04, 0.04, size + 0.04), toon(WOOD_DARK), 0, base - 0.02, 0));
  stand.add(mesh(new THREE.BoxGeometry(0.5, 0.19, 0.02), toon(BRASS), 0, 0.47, size / 2 + 0.01));
  group.add(mergeByColor(stand));

  // The plate's face: the count, painted on brass.
  const canvas = document.createElement('canvas');
  canvas.width = PLATE_PX.w;
  canvas.height = PLATE_PX.h;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.15), new THREE.MeshBasicMaterial({ map: texture }));
  plate.position.set(0, 0.47, size / 2 + 0.022);
  group.add(plate);

  // The jar on the stand: the pile of coins and the loose ones on it, the glass round them, the brass band round its mouth.
  const jar = new THREE.Group();
  jar.position.y = base;
  group.add(jar);
  const pile = mesh(new THREE.CylinderGeometry(1, 1, 1, 28), coinMaterial(), 0, 0, 0, false);
  const loose = new THREE.InstancedMesh(coin, coinMaterial(), LOOSE);
  loose.count = 0;
  const glass = glassOf(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), sideGlint());
  const bandMat = toonUnique(BRASS);
  bandMat.side = THREE.DoubleSide;
  const band = mesh(new THREE.CylinderGeometry(1.06, 1.06, 1, 40, 1, true), bandMat, 0, 0, 0, false);
  jar.add(pile, loose, glass, band);

  // The coin falling in.
  const falling = mesh(coin, coinMaterial(), 0, 0, 0, false);
  falling.visible = false;
  group.add(falling);

  let shown = { coins: 0, earned: 0, size: -1 };
  let bounce = Infinity;
  let jump = Infinity;
  const spot = new THREE.Object3D();

  /** Puts the jar, the pile and the loose coins up as `coins` in the size for `earned`. */
  function show(coins: number, earned: number) {
    const size = jarSize(earned);
    const { radius: R, height: H, full } = JAR_SIZES[size];
    if (size > shown.size && shown.size >= 0) bounce = 0;
    if (coins !== shown.coins) jump = shown.size >= 0 ? 0 : Infinity;
    shown = { coins, earned, size };
    glass.scale.set(R, H, R);
    glass.position.y = H / 2;
    band.scale.set(R, 0.05, R);
    band.position.y = H - 0.025;
    const inner = R * 0.86;
    const pileH = coins <= NO_PILE ? 0 : Math.max(0.02, Math.min(1, coins / full) * (H - 0.06));
    pile.visible = pileH > 0;
    pile.scale.set(inner, pileH, inner);
    pile.position.y = pileH / 2;
    const n = Math.min(LOOSE, coins);
    for (let i = 0; i < n; i++) {
      const s = SCATTER[i];
      const out = s.r * (inner - COIN_SIZE / 2);
      // On the jar's floor, a few lie flat side by side; on a pile, they lie heaped on its top.
      const y = pileH > 0 ? pileH + COIN_SIZE * 0.1 + s.heap * 0.03 : 0.012 + i * 0.002;
      spot.position.set(Math.cos(s.a) * out, y, Math.sin(s.a) * out);
      spot.rotation.set(pileH > 0 ? s.tipX : 0, s.turn, pileH > 0 ? s.tipZ : 0);
      spot.updateMatrix();
      loose.setMatrixAt(i, spot.matrix);
    }
    loose.count = n;
    loose.instanceMatrix.needsUpdate = true;
    // three.js works out what an instanced mesh takes up once, and culls it by that: again, for the coins as they lie now.
    loose.computeBoundingSphere();
    paintPlate(canvas, coins);
    texture.needsUpdate = true;
  }

  /** The top of what's in the jar now, over its floor (m): where a falling coin lands. */
  const top = () => (pile.visible ? pile.scale.y : 0) + COIN_SIZE * 0.15;

  /** Coins waiting to drop in, oldest first: what the jar shows once each is in. */
  const queue: { coins: number; earned: number; landed: () => void }[] = [];
  /** Seconds into the coin falling now (-1 when none is), and the wait before the next. */
  let fall = -1;
  let wait = 0;

  // Canvas text only picks up the office's font once it has loaded.
  void document.fonts.ready.then(() => {
    paintPlate(canvas, shown.coins);
    texture.needsUpdate = true;
  });
  show(0, 0);

  return {
    group,
    mouth() {
      const H = JAR_SIZES[Math.max(0, shown.size)].height;
      return jar.localToWorld(new THREE.Vector3(0, H + 0.03, 0));
    },
    set(coins, earned) {
      queue.length = 0;
      fall = -1;
      falling.visible = false;
      show(coins, earned);
    },
    drop(coins, earned, landed) {
      queue.push({ coins, earned, landed });
    },
    update(dt) {
      if (fall < 0 && queue.length && (wait -= dt) <= 0) fall = 0;
      if (fall >= 0) {
        fall += dt;
        const k = Math.min(1, fall / FALL_S);
        const H = JAR_SIZES[Math.max(0, shown.size)].height;
        // From half a metre over the mouth down onto the pile, faster as it goes, spinning.
        falling.visible = true;
        falling.position.set(0, base + H + 0.5 - (H + 0.5 - top()) * k * k, 0);
        falling.rotation.set(fall * 9, fall * 4, 0);
        if (k >= 1) {
          falling.visible = false;
          fall = -1;
          wait = NEXT_S;
          const next = queue.shift()!;
          show(next.coins, next.earned);
          next.landed();
        }
      }
      // The jar bounces up a size; the plate's number jumps.
      bounce += dt;
      jar.scale.setScalar(bounce < BOUNCE_S ? 1 + 0.15 * Math.sin((Math.PI * bounce) / BOUNCE_S) : 1);
      jump += dt;
      plate.scale.setScalar(jump < JUMP_S ? 1 + 0.18 * Math.sin((Math.PI * jump) / JUMP_S) : 1);
    },
  };
}
