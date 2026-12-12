import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AnimationMixer, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const bytes = readFileSync(new URL('../src/client/models/dog-corgi_long.glb', import.meta.url));
const dog = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');

// The previous corgi has hard material patches and no exported vertex gradient.
// Exercise the actual exported skin, including every new lock, at multiple times per clip.
test('不理 keeps finite skin weights and grounded poses across all nine existing actions', () => {
  const mixer = new AnimationMixer(dog.scene);
  const point = new Vector3();
  assert.deepEqual(dog.animations.map((c) => c.name).sort(), ['bark', 'lie', 'nap', 'run', 'sit', 'sniff', 'stand', 'wag', 'walk']);
  for (const clip of dog.animations) {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    for (let frame = 0; frame < 12; frame++) {
      mixer.setTime(clip.duration * frame / 12);
      dog.scene.updateMatrixWorld(true);
      let floor = Infinity;
      dog.scene.traverse((o) => {
        if (!(o instanceof SkinnedMesh)) return;
        o.skeleton.update();
        const p = o.geometry.getAttribute('position');
        const w = o.geometry.getAttribute('skinWeight');
        for (let i = 0; i < p.count; i++) {
          const sum = w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i);
          assert.ok(Math.abs(sum - 1) < .001, 'normalised weights');
          o.getVertexPosition(i, point).applyMatrix4(o.matrixWorld);
          assert.ok(point.toArray().every(Number.isFinite), 'no invalid posed vertices');
          floor = Math.min(floor, point.y);
        }
      });
      assert.ok(floor > -.01, `${clip.name} at ${frame}/12: lowest surface ${floor.toFixed(4)} m`);
      if (['lie', 'nap', 'sit', 'stand'].includes(clip.name)) assert.ok(floor < .01, `${clip.name} touches the floor`);
    }
  }
});
