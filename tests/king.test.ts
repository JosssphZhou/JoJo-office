import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { sameLook, sanitizeLook, wearsKing, type Look } from '../src/shared/avatar.js';
import { crownIfKing, KING, KingOutfit } from '../src/client/world/character/person-king.js';
import type { Person } from '../src/client/world/character/person.js';
import { HIPS, type PersonRig } from '../src/client/world/character/rig.js';

// The king's robes (AGENT_OFFICE_KING): who gets them, that the choice survives the wire, and that dressing
// someone up only hangs things on their body, never moves it.

const BOSS: Look = { skin: 4, hair: 2, style: 3 };

test('only the one name the office crowns wears the robes, and only until they pick their own clothes', () => {
  assert.equal(wearsKing('Demo Boss', BOSS, 'Demo Boss'), true);
  assert.equal(wearsKing(' Demo Boss ', { ...BOSS, outfit: 'king' }, 'Demo Boss'), true);
  assert.equal(wearsKing('Demo Boss', { ...BOSS, outfit: 'own' }, 'Demo Boss'), false);
  // Everyone else stays as they are, even asking for the robes, and nobody is crowned with the setting off.
  assert.equal(wearsKing('Sunny Otter', { ...BOSS, outfit: 'king' }, 'Demo Boss'), false);
  assert.equal(wearsKing('Demo', BOSS, 'Demo Boss'), false);
  assert.equal(wearsKing('Demo Boss', { ...BOSS, outfit: 'king' }, ''), false);
  assert.equal(wearsKing('', BOSS, ''), false);
});

test('the outfit choice goes over the wire, and anything else is dropped rather than kept from before', () => {
  assert.deepEqual(sanitizeLook({ ...BOSS, outfit: 'own' }, BOSS), { ...BOSS, outfit: 'own' });
  assert.deepEqual(sanitizeLook({ ...BOSS, outfit: 'king' }, BOSS), { ...BOSS, outfit: 'king' });
  assert.deepEqual(sanitizeLook({ ...BOSS, outfit: 'emperor' }, { ...BOSS, outfit: 'own' }), BOSS);
  // Taking the choice back off (no outfit) goes back to the default, not to what they had.
  assert.deepEqual(sanitizeLook(BOSS, { ...BOSS, outfit: 'own' }), BOSS);
  assert.equal(sameLook(BOSS, { ...BOSS, outfit: 'own' }), false, 'a change of outfit is a change of look');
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
  const torso = part(0, 0.72);
  const head = part(0, 1.32);
  return { root, body, torso, head, armL: part(-0.33, 0.9), armR: part(0.33, 0.9), legL: part(-0.12, HIPS), legR: part(0.12, HIPS) };
}

const pose = (r: PersonRig) =>
  (['root', 'body', 'torso', 'head', 'armL', 'armR', 'legL', 'legR'] as const).map((k) => [k, r[k].position.toArray(), r[k].rotation.toArray(), r[k].scale.toArray()]);

test('the robes hang on the body without moving any part of it, through a walk, a jump and sitting down, and come off clean', () => {
  const r = rig();
  const before = pose(r);
  const counts = Object.values(r).map((o) => o.children.length);
  const robes = new KingOutfit(r, KING);
  let t = 0;
  for (const [walk, airborne, sit] of [
    [0, false, 0],
    [1, false, 0],
    [1.4, false, 0],
    [0, true, 0],
    [0, false, 0.5],
    [0, false, 1],
  ] as const) {
    for (let i = 0; i < 30; i++) robes.update(1 / 60, (t += 1 / 60), walk, airborne, sit, t * 11, true);
  }
  assert.deepEqual(pose(r), before, 'no part of the body moved');
  assert.ok(r.head.children.length > counts[3], 'a crown on the head');
  robes.dispose();
  assert.deepEqual(
    Object.values(r).map((o) => o.children.length),
    counts,
    'nothing left behind',
  );
});

test('sitting, the cape folds up off the seat; jumping, it lifts; walking, it trails behind', () => {
  const r = rig();
  const robes = new KingOutfit(r, KING);
  const hem = () => {
    r.root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    // The cape is the last thing hung on the body (the scepter is on the arm).
    const cape = r.body.children.at(-1)!;
    box.setFromObject(cape, true);
    return box;
  };
  const settle = (walk: number, airborne: boolean, sit: number) => {
    for (let i = 0; i < 120; i++) robes.update(1 / 60, i / 60, walk, airborne, sit, 1.57, true);
    return hem();
  };
  const standing = settle(0, false, 0);
  assert.ok(standing.min.y > 0.03 && standing.min.y < 0.2, `standing, the hem is just off the floor (${standing.min.y.toFixed(2)})`);
  const walking = settle(1, false, 0);
  assert.ok(walking.min.z < standing.min.z - 0.05, 'walking, it trails out behind');
  const jumping = settle(0, true, 0);
  assert.ok(jumping.min.y > standing.min.y + 0.05, 'in the air, it lifts');
  // Sitting the body goes up onto the seat (hips 0.62 against 0.42): the hem has to clear the seat top (0.66).
  const sitting = settle(0, false, 1);
  assert.ok(sitting.min.y + (0.62 - HIPS) > 0.6, `sitting, the hem is up at the seat (${(sitting.min.y + 0.2).toFixed(2)})`);
  robes.dispose();
});

// Inject a failed request so this regression runs against the old tree too, without a new GLB.
test('the crown entry requests a model only for the eligible king and retains robes on a failed request', async () => {
  let requests = 0;
  const r = rig();
  let outfit: KingOutfit | null = null;
  const person = { setKing(style: typeof KING | null) {
    outfit?.dispose();
    outfit = style ? new KingOutfit(r, style, undefined, undefined, async () => {
      requests++;
      throw new Error('model unavailable');
    }) : null;
  } } as Person;
  for (const [name, choice, king] of [['员工', 'king', 'Demo Boss'], ['访客', 'king', 'Demo Boss'], ['Demo Boss', 'own', 'Demo Boss'], ['Demo Boss', 'king', '']] as const) {
    crownIfKing(person, name, { ...BOSS, outfit: choice }, king);
    assert.equal(requests, 0);
  }
  crownIfKing(person, 'Demo Boss', BOSS, 'Demo Boss');
  assert.equal(requests, 1, 'the eligible king starts the model request');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(r.head.children.length > 0, 'failed load retains the visible crown');
  crownIfKing(person, 'Demo Boss', { ...BOSS, outfit: 'own' }, 'Demo Boss');
  assert.equal(r.head.children.length, 0);
});
