import test from 'node:test';
import assert from 'node:assert/strict';
import { DOG_BREEDS, dogBreed, dogDefaults, type DogBreed } from '../src/shared/dog.js';
import { openModel } from './glb';

// Each breed's dog-<breed>.glb (exported by blender/scripts/build_dog.py) against what features/dog/world.ts counts
// on: the names it finds the model's parts by, the same for every breed, and roughly the size and shape of
// dog the office was laid out for.

const BONES = [
  'root', 'hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'eye_L', 'eye_R', 'ear_L', 'ear_tip_L', 'ear_R', 'ear_tip_R',
  'tail_1', 'tail_2', 'tail_3',
  ...['front_upper', 'front_lower', 'front_paw', 'back_upper', 'back_lower', 'back_paw'].flatMap((b) => [`${b}_L`, `${b}_R`]),
];

const SOCKETS = { socket_head: 'head', socket_back: 'spine', socket_nose: 'head', socket_neck: 'neck' };

const models = Object.fromEntries(DOG_BREEDS.map((b) => [b, openModel(`dog-${b}`)])) as Record<DogBreed, ReturnType<typeof openModel>>;

for (const breed of DOG_BREEDS) {
  const dog = models[breed];
  const { gltf, nodes, byName } = dog;
  const at = (name: string) => dog.placed(byName(name)).at;

  test(`${breed}: one skeleton with every bone the code and the clips know, named with underscores`, () => {
    assert.equal(gltf.skins?.length, 1, 'one armature');
    const joints = (gltf.skins?.[0]?.joints ?? []).map((j) => nodes[j].name);
    for (const b of BONES) assert.ok(joints.includes(b), `a bone called ${b}`);
  });

  test(`${breed}: the costume sockets sit on their bones, turned like the dog, where the costumes go`, () => {
    for (const [name, bone] of Object.entries(SOCKETS)) {
      const i = byName(name);
      assert.ok(i >= 0, `a node called ${name}`);
      assert.equal(dog.parentName(i), bone, `${name} is a child of ${bone}`);
      const { turn } = dog.placed(i);
      assert.ok(Math.abs(turn.w) > 0.999, `${name} isn't turned in the rest pose (${turn.toArray().map((v) => v.toFixed(3))})`);
    }
    const box = dog.bounds();
    // The nose out at the front, the collar behind and below the head, the wings' spot on the back behind that.
    assert.ok(box.max.z - at('socket_nose').z < 0.05, `the nose socket is at the front (${at('socket_nose').z.toFixed(3)} of ${box.max.z.toFixed(3)})`);
    assert.ok(at('socket_head').z < at('socket_nose').z, 'the head socket is behind the nose');
    assert.ok(at('socket_neck').z < at('socket_head').z && at('socket_neck').y < at('socket_head').y, 'the collar is behind and below the head');
    assert.ok(at('socket_back').z < at('socket_neck').z, 'the back socket is behind the collar');
    // The hat and antlers are tuned to sit 15 cm over socket_head: that's the crown, under the top of the dog.
    assert.ok(at('socket_head').y + 0.15 <= box.max.y + 0.01, 'the crown is under the top of the dog');
  });

}

test("every floor's dog starts as 不理, the long-haired red and white corgi", () => {
  for (let i = 0; i < 20; i++) {
    const d = dogDefaults(`floor-${i}`);
    assert.deepEqual(d, { name: '不理', coat: 7, breed: 'corgi_long' });
  }
  assert.equal(dogBreed(undefined), 'pup', 'an office that sends no breed has the pup');
  assert.equal(dogBreed('wolf'), 'pup', "a breed this page doesn't know is the pup");
  assert.equal(dogBreed('corgi'), 'corgi');
});
