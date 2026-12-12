import test from 'node:test';
import assert from 'node:assert/strict';
import { CAT, clipName } from '../src/client/features/cat/breeds';
import { openModel } from './glb';

// The office cat's model (CAT in features/cat/breeds.ts: cat-toastie.glb, built by
// blender/scripts/build_cat_toastie.py) against what features/cat/world.ts counts on: a clip for everything the
// cat does, each one setting its whole pose, and the head bone its bubbles float over, with the hat socket on it.

const cat = openModel(CAT.model);
const joints = cat.gltf.skins?.[0]?.joints ?? [];
const clips = (cat.gltf as unknown as { animations: { name: string; channels: { target: { node: number; path: string } }[] }[] }).animations;

test('a clip for everything the cat does, each one turning every bone', () => {
  assert.equal(cat.gltf.skins?.length, 1, 'one armature');
  for (const [look, name] of Object.entries(CAT.clips)) {
    const clip = clips.find((c) => clipName(c.name) === name);
    assert.ok(clip, `${look} plays ${name}, which the model doesn't have`);
    // A bone a clip leaves alone keeps whatever the clip before it did: a sit's folded legs under a walk.
    const turned = new Set(clip.channels.filter((c) => c.target.path === 'rotation').map((c) => c.target.node));
    for (const j of joints) assert.ok(turned.has(j), `${name} leaves ${cat.nodes[j].name} as the clip before it had it`);
  }
});

test('the head bone, with the hat socket on it, above where the head turns', () => {
  const head = cat.byName(CAT.head);
  assert.ok(joints.includes(head), `a bone called ${CAT.head}`);
  const socket = cat.byName('socket_head');
  assert.ok(socket >= 0, 'a node called socket_head');
  let up = cat.parentOf.get(socket);
  while (up !== undefined && up !== head) up = cat.parentOf.get(up);
  assert.equal(up, head, 'socket_head hangs from the head');
  assert.ok(cat.placed(socket).at.y > cat.placed(head).at.y + 0.05, 'socket_head is up on the crown');
});
