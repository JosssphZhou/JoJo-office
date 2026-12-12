import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { Look } from '../src/shared/avatar.js';
import type { Wear } from '../src/shared/wear-ids.js';
import type { Theme } from '../src/shared/protocol.js';
import { crownIfKing, KING, type KingStyle } from '../src/client/world/character/person-king.js';
import { Wardrobe } from '../src/client/world/character/person-outfit.js';
import type { Person } from '../src/client/world/character/person.js';
import { HIPS, type PersonRig } from '../src/client/world/character/rig.js';

// The wardrobe's whole suits: who may wear the king's robes in another colour, and what goes on when a
// suit, a holiday and the robes all ask at once.

const BOSS = { skin: 4, hair: 2, style: 3 };
/** A look with the wardrobe's two fields: a whole suit, and a name in a slot. */
const dressed = (suit?: string, wear?: Wear, outfit?: 'own'): Look => ({ ...BOSS, ...(outfit ? { outfit } : {}), ...(suit ? { suit } : {}), ...(wear ? { wear } : {}) });

/** What crownIfKing puts on someone called `name` in `look`, where the office crowns `king`. */
function regalia(name: string, look: Look, king = 'Demo Boss'): KingStyle | null {
  let got: KingStyle | null = null;
  crownIfKing({ setKing: (s: KingStyle | null) => void (got = s) } as Person, name, look, king);
  return got;
}

test('only the one person the office crowns wears the robes, in whichever colour they pick', () => {
  assert.equal(regalia('Demo Boss', dressed()), KING);
  assert.equal(regalia('Demo Boss', dressed('king')), KING);
  const emerald = regalia('Demo Boss', dressed('robe-emerald'));
  assert.ok(emerald && emerald !== KING && emerald.robe !== KING.robe, 'the emerald robes, not the red ones');
  // Robes picked in the wardrobe win over their own clothes picked on the character screen.
  assert.equal(regalia('Demo Boss', dressed('robe-emerald', undefined, 'own')), emerald);
  // The king's or their own clothes picked go by the character screen's outfit, as no suit does.
  assert.equal(regalia('Demo Boss', dressed('own')), KING);
  assert.equal(regalia('Demo Boss', dressed('own', undefined, 'own')), null);
  assert.equal(regalia('Demo Boss', dressed('king', undefined, 'own')), null);
  // Another suit takes the robes off.
  assert.equal(regalia('Demo Boss', dressed('doctor')), null);
  // Nobody else gets them in any colour: a friend, or a visitor who typed the king's name (crowned with '').
  for (const suit of [undefined, 'king', 'robe-emerald', 'robe-black-gold']) {
    assert.equal(regalia('Sunny Otter', dressed(suit)), null, `a friend in ${suit}`);
    assert.equal(regalia('Demo Boss', dressed(suit), ''), null, `a visitor in ${suit}`);
  }
});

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

/** Someone's wardrobe and their parts, dressed as `look` on `theme`, crowned in `king` (crownIfKing's answer) or not. */
function dress(look: Look, theme: Theme | null, king: KingStyle | null = null): { r: PersonRig; w: Wardrobe } {
  const r = rig();
  const w = new Wardrobe(r, new THREE.MeshToonMaterial(), new THREE.Group(), new THREE.MeshToonMaterial());
  w.setTheme(theme, look);
  w.setKing(king, look);
  w.dress(look);
  return { r, w };
}
const wearing = (look: Look, theme: Theme | null, king: KingStyle | null = null) => dress(look, theme, king).r;

/** The colours showing on `part`: a warlock's hat is felt (2d1b3d), a Santa hat red (d62828), the crown gold (ffcf3f). */
function onHead(r: PersonRig, part: THREE.Object3D = r.head): Set<string> {
  const seen = new Set<string>();
  part.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) seen.add((mat as THREE.MeshToonMaterial).color.getHexString());
  });
  return seen;
}
const WARLOCK = '2d1b3d';
const SANTA = 'd62828';
const CROWN = 'ffcf3f';

test('a suit goes on over the holiday, and with none the holiday costume and the robes are as before', () => {
  assert.ok(onHead(wearing(dressed(), 'halloween')).has(WARLOCK), 'no suit on Halloween: the warlock, as every year');
  assert.ok(onHead(wearing(dressed('own'), 'halloween')).has(WARLOCK), 'their own clothes picked: the costume still goes over them');
  const santa = onHead(wearing(dressed('santa'), 'halloween'));
  assert.ok(santa.has(SANTA) && !santa.has(WARLOCK), 'Santa picked, on Halloween: Santa');
  assert.ok(onHead(wearing(dressed('warlock'), null)).has(WARLOCK), "the warlock's robe picked, any day");
  const king = onHead(wearing(dressed(), 'halloween', KING));
  assert.ok(king.has(CROWN) && !king.has(WARLOCK), 'the king on a holiday: the crown, no costume');
  assert.ok(!onHead(wearing(dressed('doctor'), 'christmas')).has(SANTA), "a doctor's gown picked, at Christmas: no Santa hat");
  // Anything from the wardrobe on, and the holiday's costume stays off: no warlock's hat over cat ears.
  assert.ok(!onHead(wearing(dressed(undefined, { head: 'cat-ears' }), 'halloween')).has(WARLOCK), 'cat ears on Halloween: no costume');
  assert.ok(!onHead(wearing(dressed('own', { back: 'cape-red' }), 'halloween')).has(WARLOCK), 'a cape over their own clothes on Halloween: no costume');
});

test("what's worn in a slot takes the place of the suit's own piece there", async () => {
  assert.ok(!onHead(wearing(dressed('warlock', { head: 'cat-ears' }), null)).has(WARLOCK), "ears on: the warlock's hat comes off");
  assert.ok(!onHead(wearing(dressed('santa', { head: 'cat-ears' }), 'christmas')).has(SANTA), 'and the Santa hat');
  // The crown comes off once the ears have come in, a moment later (see WornPieces.hides).
  const eared = wearing(dressed(undefined, { head: 'cat-ears' }), null, KING);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(!onHead(eared).has(CROWN), 'and the crown');
  // A cape from the wardrobe puts the king's own away: one cape, in its colours.
  const caped = dress(dressed(undefined, { back: 'cape-blue' }), null, KING).r;
  const body = onHead(caped, caped.body);
  assert.ok(body.has('2449a8') && !body.has(KING.capeColor.slice(1)), 'the blue cape on the king, his red one away');
  assert.equal(caped.body.children.filter((c) => c.visible && c.children.some((m) => (m as THREE.Mesh).isMesh && ((m as THREE.Mesh).material as THREE.MeshToonMaterial).side === THREE.BackSide)).length, 1, 'one cape, not two');
});

test('sitting down, what the wardrobe put in a hand is put away, and standing up it is back', async () => {
  const { r, w } = dress(dressed(undefined, { handR: 'coffee' }), null);
  // The cup is made a moment later (see WornPieces).
  await new Promise((resolve) => setTimeout(resolve, 0));
  const coffee = () => onHead(r, r.armL).has('6f4518');
  w.update(1 / 60, 0, 0, false, 0, 0, true);
  assert.ok(coffee(), 'standing, the coffee is in the right hand');
  w.update(1 / 60, 0, 0, false, 1, 0, true);
  assert.ok(!coffee(), 'sitting, it is put away');
  w.update(1 / 60, 0, 0, false, 0, 0, true);
  assert.ok(coffee(), 'up again, it is back');
});
