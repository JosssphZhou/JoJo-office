import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { Look } from '../src/shared/avatar.js';
import type { Wear } from '../src/shared/wear-ids.js';
import { KING, PORTRAIT_HEAD } from '../src/client/world/character/person-king.js';
import { Wardrobe } from '../src/client/world/character/person-outfit.js';
import { KING_CAPE_BACK, WornPieces } from '../src/client/world/character/person-wear.js';
import { WEAR_BY_ID, type WearEntry } from '../src/client/world/character/wear-catalog.js';
import { HIPS, type PersonRig } from '../src/client/world/character/rig.js';

// How the wardrobe's pieces sit on whoever wears them: under a hat, hair that sticks up is cut short; what
// goes on the back sits against their back, or over the king's cape, and is put away while they sit, as is
// what's in the right hand, the king's scepter back in his lap; on the king's own modelled head a piece can be
// fitted on its own (WearFit.portrait). Under node a model's file never downloads (tests/support/css-loader.mjs),
// so these use pieces made in code, which come in at once.

const piece = (name: string) => () => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2)), { name });
const HAT = { id: 'test-hat', kind: 'head', name: 'Test hat', build: piece('test-hat'), hides: ['crown', 'hair'], fit: { portrait: { scale: 0.85, y: 0.04 } } };
const PACK = { id: 'test-pack', kind: 'back', name: 'Test pack', build: piece('test-pack') };
const SWORD = { id: 'test-sword', kind: 'handR', name: 'Test sword', build: piece('test-sword') };
for (const e of [HAT, PACK, SWORD]) (WEAR_BY_ID as Map<string, WearEntry>).set(e.id, e as unknown as WearEntry);

/** A Person's moving parts, as plain groups where Person puts them (the torso a group in place of its mesh). */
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

/** Someone with spiky hair wearing `wear`, crowned or not, once what they put on has come in. */
async function wearing(wear: Wear, king: boolean): Promise<{ r: PersonRig; w: Wardrobe; hair: THREE.Group }> {
  const look: Look = { skin: 1, hair: 0, style: 3, wear };
  const r = rig();
  const hair = new THREE.Group();
  r.head.add(hair);
  const w = new Wardrobe(r, new THREE.MeshToonMaterial(), hair, new THREE.MeshToonMaterial());
  w.setKing(king ? KING : null, look);
  w.dress(look);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { r, w, hair };
}

/** The holder the piece called `name` hangs in (see WornPieces.holder). */
const holderOf = (part: THREE.Object3D, name: string) => part.getObjectByName(name)?.parent;

test('under a hat from the wardrobe, spiky hair is cut short, and comes back when the hat comes off', async () => {
  const bare = await wearing({}, false);
  const spikes = bare.hair.children.length;
  assert.ok(spikes > 1, 'spiky hair is a cap and its spikes');
  const hatted = await wearing({ head: 'test-hat' }, false);
  assert.equal(hatted.hair.children.length, 1, 'under the hat: just the short cap, no spikes through it');
  hatted.w.dress({ skin: 1, hair: 0, style: 3 });
  assert.equal(hatted.hair.children.length, spikes, 'the hat off: the spikes are back');
});

test('what goes on the back sits against it, over the king its cape, and is put away while they sit', async () => {
  const plain = await wearing({ back: 'test-pack' }, false);
  const own = holderOf(plain.r.torso, 'test-pack')!;
  assert.ok(own, 'the pack is on their back');
  assert.equal(own.position.length(), 0, 'against their own back, where the model is made to go');
  assert.equal(own.rotation.x, 0);
  const king = await wearing({ back: 'test-pack' }, true);
  const over = holderOf(king.r.torso, 'test-pack')!;
  assert.ok(over.position.equals(KING_CAPE_BACK.position) && over.rotation.x === KING_CAPE_BACK.tilt, "over the king's cape: moved back and tipped onto it");
  king.w.update(1 / 60, 0, 0, false, 1, 0, true);
  assert.equal(over.visible, false, 'sitting, the pack is put away, as it would go through the chair');
  king.w.update(1 / 60, 0, 0, false, 0, 0, true);
  assert.equal(over.visible, true, 'up again, it is back');
});

test("a piece fits the king's own modelled head by its own fit on top of everyone's (WearFit.portrait)", async () => {
  const r = rig();
  const pieces = new WornPieces(r);
  pieces.set({ head: 'test-hat' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const hat = r.head.getObjectByName('test-hat')!;
  assert.ok(hat, 'the hat is on');
  assert.equal(hat.scale.x, 1);
  pieces.fitHead(PORTRAIT_HEAD);
  assert.ok(Math.abs(hat.scale.x - 0.85) < 1e-9 && Math.abs(hat.position.y - 0.04) < 1e-9, 'on the king\'s head: 0.85 the size, 0.04 higher');
  pieces.fitHead(null);
  assert.ok(hat.scale.x === 1 && hat.position.y === 0, 'back on their own head: as made');
});

test("sat on the throne, the king puts away what's in his right hand and holds his scepter again, and swaps back as he gets up", async () => {
  const { r, w } = await wearing({ handR: 'test-sword' }, true);
  const sword = holderOf(r.root, 'test-sword')!;
  const sit = (sit: number) => w.update(1 / 60, 0, 0, false, sit, 0, true);
  sit(0);
  assert.ok(sword.visible && !w.scepter!.visible, 'standing: the sword in his hand, the scepter put away');
  sit(1);
  assert.ok(!sword.visible && w.scepter!.visible, 'sat down: the sword put away, the scepter back in his lap, as with nothing in his hand');
  assert.equal(w.rightHandFull, false, 'and in his own first-person hands, the scepter too');
  sit(0);
  assert.ok(sword.visible && !w.scepter!.visible, 'up again: the sword back in his hand, the scepter put away');
});
