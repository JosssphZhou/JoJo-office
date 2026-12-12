import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { Parts } from '../src/client/core/parts';
import type { Frame, TickPhase } from '../src/client/core/registry';

test('register before the stage exists, then draw the first scene, arriving resources and resized canvas', async (t) => {
  const page = Object.assign(new EventTarget(), { hasFocus: () => true, hidden: false });
  const win = new EventTarget();
  for (const [key, value] of Object.entries({
    location: { search: '' }, document: page, window: win,
    addEventListener: win.addEventListener.bind(win),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key); });
  }
  const { createCtx } = await import('../src/client/core/ctx');
  const { installLoop } = await import('../src/client/core/loop');
  const { ToonOutline } = await import('../src/client/core/outline-effect');
  const parts = {} as Parts;
  const { ctx, core } = createCtx(parts);
  // Exactly the boot order in main.ts: register all phases before creating the stage. Retain the
  // actual render callback while leaving unrelated physics/audio phases outside this small scene.
  const phases = new Map<TickPhase, ((f: Frame) => void)[]>();
  ctx.ticks.add = (phase, fn) => {
    phases.set(phase, [...(phases.get(phase) ?? []), fn]);
    return () => {};
  };
  installLoop(ctx, core, parts);

  const canvas = Object.assign(new EventTarget(), { width: 800, height: 600 });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 4 / 3, 0.1, 100);
  camera.position.z = 6;
  const sun = new THREE.DirectionalLight();
  let picture: { size: number[]; meshes: string[] } | undefined;
  const renderer = {
    shadowMap: { enabled: false },
    render(shown: THREE.Scene, eye: THREE.Camera) {
      shown.updateMatrixWorld();
      eye.updateMatrixWorld();
      const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
      const meshes: string[] = [];
      shown.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh && frustum.intersectsObject(o)) meshes.push(o.name); });
      picture = { size: [canvas.width, canvas.height], meshes };
    },
  } as unknown as THREE.WebGLRenderer;
  const effect = new ToonOutline(renderer);
  effect.enabled = false;
  parts.stage = { canvas, scene, camera, sun, renderer, effect, sky: {} } as unknown as Parts['stage'];
  parts.player = { view: 'third' } as Parts['player'];
  const add = (name: string) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    box.name = name;
    scene.add(box);
  };
  const draw = () => {
    for (const fn of phases.get('render') ?? []) fn({ now: 5000, delta: 1 / 60, dt: 1 / 60, t: 5 });
  };
  add('office');
  draw();
  assert.deepEqual(picture, { size: [800, 600], meshes: ['office'] }, 'the first picture contains the office');
  const first = picture;
  draw();
  assert.equal(picture, first, 'an unchanged picture is reused');

  await Promise.resolve();
  add('loaded-model');
  draw();
  assert.deepEqual(picture?.meshes, ['office', 'loaded-model'], 'an asynchronously arriving model is drawn');
  // The change scanner may refresh its remaining cached objects on the next pass. Let it settle.
  draw();
  canvas.width = 1600;
  canvas.height = 1200;
  win.dispatchEvent(new Event('resize'));
  draw();
  assert.deepEqual(picture, { size: [1600, 1200], meshes: ['office', 'loaded-model'] });

  picture = undefined; // A restored context loses the old framebuffer even at the same dimensions.
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  draw();
  assert.deepEqual(picture, { size: [1600, 1200], meshes: ['office', 'loaded-model'] });
});
