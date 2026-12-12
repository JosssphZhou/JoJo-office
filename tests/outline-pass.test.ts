import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ToonOutline } from '../src/client/core/outline-effect';

// The outline pass (core/outline-effect.ts) puts outline materials on what the scene pass just drew,
// rather than going over the whole scene every frame: what's out of view is left as it is, and what's
// added to the scene is outlined once it's in view.

type Pass = { outline: boolean; materials: Map<THREE.Mesh, THREE.Material | THREE.Material[]> };

/**
 * Stands in for three's WebGLRenderer as far as ToonOutline uses it: render() fills the scene's render
 * list with the visible meshes in the camera's view, as three's does, and notes every mesh's material
 * while it draws (the outline pass is the one with the scene's matrices frozen).
 */
function fakeRenderer() {
  const lists = new Map<THREE.Object3D, { opaque: { object: THREE.Object3D }[]; transmissive: { object: THREE.Object3D }[]; transparent: { object: THREE.Object3D }[] }>();
  const list = (scene: THREE.Object3D) => {
    let l = lists.get(scene);
    if (!l) lists.set(scene, (l = { opaque: [], transmissive: [], transparent: [] }));
    return l;
  };
  const passes: Pass[] = [];
  const renderer = {
    autoClear: true,
    shadowMap: { enabled: true },
    renderLists: { get: (scene: THREE.Object3D, depth: number) => (assert.equal(depth, 0), list(scene)) },
    getCurrentViewport: (v: THREE.Vector4) => v.set(0, 0, 800, 600),
    getPixelRatio: () => 2,
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const l = list(scene);
      l.opaque.length = 0;
      const pass: Pass = { outline: !scene.matrixWorldAutoUpdate, materials: new Map() };
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) pass.materials.set(m, m.material);
      });
      const project = (o: THREE.Object3D) => {
        if (!o.visible) return;
        if ((o as THREE.Mesh).isMesh && frustum.intersectsObject(o)) l.opaque.push({ object: o });
        for (const c of o.children) project(c);
      };
      project(scene);
      passes.push(pass);
    },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, passes };
}

const outlined = (m: THREE.Material | THREE.Material[] | undefined) => m instanceof THREE.ShaderMaterial && 'outlineWidth' in m.uniforms;

function stage() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 4 / 3, 0.1, 100);
  camera.position.set(0, 1, 6);
  camera.lookAt(0, 1, 0);
  camera.updateProjectionMatrix();
  const box = (x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshToonMaterial({ color: '#c96' }));
    m.position.set(x, 1, z);
    scene.add(m);
    return m;
  };
  const { renderer, passes } = fakeRenderer();
  const effect = new ToonOutline(renderer);
  const frame = () => effect.render(scene, camera);
  const lastOutline = () => passes.filter((p) => p.outline).at(-1)!;
  return { scene, box, frame, lastOutline, effect };
}

test('a mesh added to the scene is outlined in the outline pass once the scene pass has drawn it', () => {
  const { box, frame, lastOutline } = stage();
  box(-1, 0);
  frame();
  frame();
  const added = box(1, 0);
  const own = added.material;
  // A geometry is first looked at in one pass and outlined from the next (see ready in outline-effect.ts).
  frame();
  frame();
  assert.ok(outlined(lastOutline().materials.get(added)), 'the added box is drawn with an outline material');
  assert.equal(added.material, own, 'and has its own material back after the pass');
});

test('a mesh out of view keeps its own material through the outline pass', () => {
  const { box, frame, lastOutline } = stage();
  const seen = box(0, 0);
  const behind = box(0, 20);
  const own = behind.material;
  frame();
  frame();
  frame();
  assert.ok(outlined(lastOutline().materials.get(seen)), 'the box in view is outlined');
  assert.equal(lastOutline().materials.get(behind), own, 'the box behind the camera is left alone');
});

test('a static scene keeps drawing until deferred outlines have actually appeared', () => {
  const { box, frame, lastOutline, effect } = stage();
  const mesh = box(0, 0);
  frame();
  for (let i = 0; i < 5 && effect.pending; i++) frame();
  assert.ok(outlined(lastOutline().materials.get(mesh)), 'the picture is complete before reuse stops drawing');
});
