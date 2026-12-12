import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FramePacer } from '../src/client/framerate';
import { renderPolicy } from '../src/client/render-policy';
import { SceneChanges } from '../src/client/core/scene-changes';
import { drawVisibleFrame, scheduleFrames, type FrameHost } from '../src/client/core/frame-scheduler';
import { Ticks, View } from '../src/client/core/registry';

test('a static scene reuses its picture, but transforms, textures, lights and removal redraw it', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const texture = new THREE.Texture();
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const light = new THREE.DirectionalLight();
  scene.add(mesh, light);
  const changes = new SceneChanges();
  const check = () => changes.changed(scene, camera);
  assert.equal(check(), true);
  assert.equal(check(), false);
  for (const mutate of [
    () => { mesh.position.x++; },
    () => { material.color.set('red'); },
    () => { texture.needsUpdate = true; },
    () => { light.intensity++; },
    () => { camera.fov++; camera.updateProjectionMatrix(); },
    () => { scene.remove(mesh); },
  ]) {
    mutate();
    assert.equal(check(), true);
    assert.equal(check(), false);
  }
  changes.invalidate();
  assert.equal(check(), true);
  assert.equal(check(), false);
});

test('shader uniforms, vertex uploads and video frames keep the picture fresh', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const material = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 } } });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  scene.add(mesh);
  const changes = new SceneChanges();
  changes.changed(scene, camera);
  assert.equal(changes.changed(scene, camera), false);
  material.uniforms.time.value++;
  assert.equal(changes.changed(scene, camera), true);
  assert.equal(changes.changed(scene, camera), false);
  mesh.geometry.attributes.position.needsUpdate = true;
  assert.equal(changes.changed(scene, camera), true);
  assert.equal(changes.changed(scene, camera), false);
  const video = new THREE.Texture();
  Object.assign(video, { isVideoTexture: true });
  mesh.material = new THREE.MeshBasicMaterial({ map: video }) as unknown as THREE.ShaderMaterial;
  assert.equal(changes.changed(scene, camera), true);
  assert.equal(changes.changed(scene, camera), true);
});

test('240 Hz paints stay capped, and an overview cannot request more than 60 fps', () => {
  const pacer = new FramePacer(renderPolicy(false));
  let draws = 0;
  for (let i = 0; i < 2400; i++) {
    const now = i * 1000 / 240;
    if (pacer.due(now, pacer.interval(now, false, true, true, 240))) draws++;
  }
  assert.ok(draws >= 598 && draws <= 602, `${draws} draws in ten seconds`);
  assert.ok(renderPolicy(false, 'high').pixelRatio <= 1.5);
  assert.equal(renderPolicy(true, 'high').pixelRatio, 1);
});

test('blur keeps 60/30 cadence; minimized and switched tabs keep ticking without painting and resume once', () => {
  for (const battery of [false, true]) {
    let now = 0, hidden = false, focused = true, ticks = 0, paints = 0;
    let next: (() => void) | undefined;
    const phases = new Ticks();
    const view = new View();
    let filterBegins = 0;
    view.add({ filter: { begin: () => { filterBegins++; return true; }, end: () => {} } });
    phases.add('others', () => { ticks++; });
    phases.add('render', (f) => drawVisibleFrame(hidden, view, f, () => { paints++; }));
    const host: FrameHost = {
      now: () => now,
      hidden: () => hidden,
      focused: () => focused,
      moving: () => false,
      sceneFps: () => 0,
      probing: () => false,
      tick: () => phases.run({ now, t: now / 1000, dt: 1 / 60, delta: 1 / 60 }),
      paint: (fn) => { next = fn; return 1; },
      cancelPaint: () => { next = undefined; },
      later: (fn) => { next = fn; return 1; },
      cancelLater: () => { next = undefined; },
    };
    const pacer = new FramePacer(renderPolicy(false));
    pacer.battery = battery;
    const loop = scheduleFrames(host, pacer);
    const advance = (ms: number) => {
      const end = now + ms;
      for (; now < end; now += 1000 / 240) { const fn = next; next = undefined; fn?.(); }
    };
    loop.frame();
    focused = false;
    const before = paints;
    advance(3000);
    assert.ok(Math.abs(paints - before - (battery ? 90 : 180)) <= 2);
    for (const reason of ['minimized', 'another tab']) {
      hidden = true;
      loop.wake(false);
      const painted = paints, updated = ticks, filtered = filterBegins;
      advance(3000);
      assert.equal(paints, painted, reason);
      assert.equal(filterBegins, filtered, `${reason}: filters cannot paint either`);
      assert.ok(ticks - updated >= 2 && ticks - updated <= 4, `${reason}: state ticks continue`);
      hidden = false;
      loop.wake(false);
      advance(1000);
      assert.ok(Math.abs(paints - painted - (battery ? 30 : 60)) <= 2, reason);
    }
  }
});
