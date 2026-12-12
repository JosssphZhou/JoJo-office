import * as THREE from 'three';
import { BOOTH_NORTH, BOOTH_SOUTH, WARDROBE_BOOTH } from '../../../shared/wardrobe-room';
import { toonUnique } from '../../world/toon';

// The fitting booth's curtain: two leaves of red cloth on the rail across the booth's front, gathered at
// either end while it's open, drawn to meet in the middle to shut. Each leaf is a strip of cloth folded
// in soft waves, its hem wavy too; gathered up, the same strip is squeezed short and its folds deepen.

/** How far apart the folds are along the rail when it's drawn, and how deep they are then. */
const FOLD = 0.16;
const DEPTH = 0.028;
/** How much of the rail each gathered leaf still takes, and how much deeper its folds are. */
const GATHERED = 0.2;
const BUNCHED = 2.6;

/** A leaf `width` long down the rail (its own +z), `height` high, folded, hanging from its top edge at the origin. */
function leaf(width: number, height: number): THREE.BufferGeometry {
  const across = Math.round(width / 0.035);
  const down = 6;
  const pos: number[] = [];
  for (let j = 0; j <= down; j++) {
    for (let i = 0; i <= across; i++) {
      const u = (i / across) * width;
      const fold = Math.sin((u / FOLD) * Math.PI * 2) * DEPTH;
      // The hem: a gentle wave of its own, so it doesn't end in a ruler-straight line.
      const hem = j === down ? Math.sin(u * 23) * 0.025 + Math.sin(u * 9) * 0.015 : 0;
      pos.push(fold, -(j / down) * height + hem, u);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i;
      const b = a + across + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export class Curtain {
  readonly group = new THREE.Group();
  private readonly leaves: THREE.Mesh[] = [];
  /** How far drawn it is now: 0 open, 1 shut. */
  shut = 0;

  constructor() {
    const b = WARDROBE_BOOTH;
    const [north, south] = [BOOTH_NORTH, BOOTH_SOUTH];
    const half = (south - north) / 2;
    const cloth = toonUnique('#c8102e');
    cloth.side = THREE.DoubleSide;
    const height = b.rail - 0.16;
    // The north leaf runs south from the north panel, the south one north from the south panel (turned round).
    for (const [z, turn] of [[north, 0], [south, Math.PI]] as const) {
      const m = new THREE.Mesh(leaf(half, height), cloth);
      m.position.set(b.frontX, b.rail - 0.02, z);
      m.rotation.y = turn;
      m.castShadow = true;
      m.receiveShadow = true;
      this.leaves.push(m);
      this.group.add(m);
    }
    this.set(0);
  }

  /** Draws it `k` of the way shut (0 open, 1 shut). */
  set(k: number) {
    this.shut = THREE.MathUtils.clamp(k, 0, 1);
    const e = this.shut * this.shut * (3 - 2 * this.shut);
    const along = GATHERED + (1 - GATHERED) * e;
    const deep = BUNCHED + (1 - BUNCHED) * e;
    for (const m of this.leaves) m.scale.set(deep, 1, along);
  }
}
