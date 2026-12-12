import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { Look } from '../src/shared/avatar.js';
import type { Wear } from '../src/shared/wear-ids.js';
import { KING } from '../src/client/world/character/person-king.js';
import { Wardrobe } from '../src/client/world/character/person-outfit.js';
import { HIPS, type PersonRig } from '../src/client/world/character/rig.js';

// What a piece from the wardrobe puts away of the king's own (WearEntry.hides, and the scepter for the
// right hand) goes away only once the piece has come in: one whose model never downloads leaves the king
// as he was, crown and scepter. Under node a model's file has no address (tests/support/css-loader.mjs), so
// every model's download fails here, as a lost connection's would.

/** A Person's moving parts, as plain groups where Person puts them. */
function rig(): PersonRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const part = (x: number, y: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    body.add(g);
    return g;
  };
  return { root, body, torso: part(0, 0.72), head: part(0, 1.32), armL: part(-0.33, 0.9), armR: part(0.33, 0.9), legL: part(-0.12, HIPS), legR: part(0.12, HIPS) };
}

/** The king in his robes, wearing `wear`. */
function king(wear: Wear): { r: PersonRig; w: Wardrobe } {
  const look: Look = { skin: 4, hair: 2, style: 0, wear };
  const r = rig();
  const w = new Wardrobe(r, new THREE.MeshToonMaterial(), new THREE.Group(), new THREE.MeshToonMaterial());
  w.setKing(KING, look);
  w.dress(look);
  return { r, w };
}

/** Whether the crown's gold shows on the head. */
function crowned(r: PersonRig): boolean {
  let seen = false;
  r.head.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && ([] as THREE.Material[]).concat(m.material).some((mat) => (mat as THREE.MeshToonMaterial).color?.getHexString() === KING.gold.slice(1))) seen = true;
  });
  return seen;
}

/** Long enough for a piece made in code to come in, and for a model's failed download to be given up on. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

test("a hat takes the king's crown off once it has come in, and one that never comes leaves it on", async () => {
  const hat = king({ head: 'top-hat' });
  await settle();
  assert.ok(crowned(hat.r), "the top hat's model didn't come: the crown stays on");
  const ears = king({ head: 'cat-ears' });
  await settle();
  assert.ok(!crowned(ears.r), 'the ears came in: the crown is off');
  ears.w.dress({ skin: 4, hair: 2, style: 0 });
  assert.ok(crowned(ears.r), 'the ears off: the crown is back');
});

test('a sword that never comes leaves the king his scepter', async () => {
  const { w } = king({ handR: 'sword' });
  await settle();
  w.update(1 / 60, 0, 0, false, 0, 0, true);
  assert.equal(w.scepter?.visible, true, "the sword's model didn't come: the scepter stays in his hand");
});
