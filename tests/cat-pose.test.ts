import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AnimationMixer, Box3, SkinnedMesh, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CAT, clipName, type Look } from '../src/client/features/cat/breeds';

// How the office cat (CAT in features/cat/breeds.ts) moves: about the size the office was laid out for, it stands,
// sits and lies on the floor and never through it, and walking, a paw on the floor stays put while the cat goes
// forward at the pace world.ts plays the walk for (CAT.stride), so it never slides.

/** The model as three reads it, its texture left out: node has nothing to decode the image with. */
function withoutImages(bytes: Buffer): ArrayBuffer {
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials ?? []) delete m.pbrMetallicRoughness?.baseColorTexture;
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const head = Buffer.alloc(20);
  const bin = bytes.subarray(20 + length);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + Buffer.byteLength(text) + bin.length, 8);
  head.writeUInt32LE(Buffer.byteLength(text), 12);
  head.write('JSON', 16);
  const out = Buffer.concat([head, Buffer.from(text), bin]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

const gltf = await new GLTFLoader().parseAsync(withoutImages(readFileSync(new URL(`../src/client/models/${CAT.model}.glb`, import.meta.url))), '');
const model: Object3D = gltf.scene;
const mixer = new AnimationMixer(model);
const clips = new Map(gltf.animations.map((c) => [clipName(c.name), c]));
const skins: SkinnedMesh[] = [];
model.traverse((o) => {
  if (o instanceof SkinnedMesh) skins.push(o);
});

/** The cat `t` seconds into what it plays for `look`. */
function pose(look: Look, t: number) {
  const clip = clips.get(CAT.clips[look]);
  assert.ok(clip, `the model has ${CAT.clips[look]}`);
  mixer.stopAllAction();
  mixer.clipAction(clip).play();
  mixer.setTime(t);
  model.updateMatrixWorld(true);
  return clip;
}

/** Where every vertex of its skin is now. */
function skin(): Vector3[] {
  const out: Vector3[] = [];
  for (const s of skins) {
    s.skeleton.update();
    const n = s.geometry.getAttribute('position').count;
    for (let i = 0; i < n; i++) out.push(s.getVertexPosition(i, new Vector3()).applyMatrix4(s.matrixWorld));
  }
  return out;
}

test('a cat about the size the office was laid out for, standing on the floor and facing +z', () => {
  pose('stand', 0);
  const box = new Box3().setFromPoints(skin());
  const size = box.getSize(new Vector3());
  assert.ok(size.z > 0.6 && size.z < 0.85, `nose to tail ${size.z.toFixed(2)} m`);
  assert.ok(size.y > 0.5 && size.y < 0.8, `${size.y.toFixed(2)} m tall`);
  assert.ok(Math.abs(box.min.y) < 0.004, `its paws are on the floor: ${box.min.y.toFixed(4)} m`);
  const head = model.getObjectByName(CAT.head);
  assert.ok(head, `a bone called ${CAT.head}`);
  assert.ok(head.getWorldPosition(new Vector3()).z > box.getCenter(new Vector3()).z, 'its head is at the front');
});

test('standing, sitting, asleep, washing, stretching and sniffing, it rests on the floor and never goes through it', () => {
  for (const look of ['stand', 'sit', 'sleep', 'groom', 'stretch', 'sniff'] as const) {
    const length = pose(look, 0).duration;
    for (let i = 0; i < 16; i++) {
      pose(look, (length * i) / 16);
      const low = Math.min(...skin().map((p) => p.y));
      assert.ok(low > -0.004 && low < 0.03, `${look}, ${i}/16 of the way through: its lowest point is ${low.toFixed(4)} m`);
    }
  }
});

test('walking, every bit of paw on the floor moves back under it at its stride, so in the office it stays put', () => {
  const length = pose('walk', 0).duration;
  const steps = 96;
  const dt = length / steps;
  const at: Vector3[][] = [];
  for (let i = 0; i <= steps + 1; i++) {
    pose('walk', dt * i);
    at.push(skin());
  }
  const speeds: number[] = [];
  // On the floor a moment before, now and a moment after: planted, not touching down or lifting off.
  for (let i = 1; i <= steps; i++)
    for (let v = 0; v < at[i].length; v++)
      if (at[i - 1][v].y < 0.003 && at[i][v].y < 0.003 && at[i + 1][v].y < 0.003) speeds.push((at[i - 1][v].z - at[i + 1][v].z) / (2 * dt));
  assert.ok(speeds.length > 100, `paws on the floor through the stride: ${speeds.length} samples`);
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  assert.ok(Math.abs(mean - CAT.stride) < CAT.stride * 0.08, `planted paws go back at ${mean.toFixed(3)} m/s, the cat forward at ${CAT.stride} m/s`);
  const off = speeds.filter((s) => Math.abs(s - CAT.stride) > CAT.stride * 0.25).length;
  assert.ok(off < speeds.length * 0.05, `${off} of ${speeds.length} planted samples slide`);
});
