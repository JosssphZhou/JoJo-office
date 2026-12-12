// The cat lab, for checking 卡皮 by eye (Vite dev only, it isn't built: http://localhost:5173/lab/cat.html).
// One real Cat for each thing it does, side by side, lit and outlined like the office. Query params:
//   act=<act>      just that one, close up: sleep, sit, groom, stretch, purr, sniff (standing), walk, jump
//   face=<rad>     which way they face: 0 looks at the camera, the default is three-quarters
//   t=<seconds>    steps every cat to t at 60 fps and draws one frame, for screenshots
//   top=1          looks down from above, like the overview
//   up=<meters>    puts a block of that height under them (a desk is 0.78), to see one up high
// Once it has drawn, window.__ready is set (see stage.ts).

import * as THREE from 'three';
import type { CatState } from '../../shared/cat';
import { Cat } from '../features/cat/world';
import { toon } from '../world/toon';
import { ready, stage } from './stage';

const ACTS = ['sleep', 'sit', 'groom', 'stretch', 'purr', 'sniff', 'walk', 'jump'] as const;
type Act = (typeof ACTS)[number];

const q = new URLSearchParams(location.search);
const only = ACTS.find((a) => a === q.get('act'));
const face = q.has('face') ? Number(q.get('face')) : 0.9;
const stepTo = q.has('t') ? Number(q.get('t')) : null;
const up = Number(q.get('up') ?? 0);
const SPACING = 1.5;
const across = only ? 1 : ACTS.length;

const { effect, scene, camera } = stage(document.getElementById('c') as HTMLCanvasElement, q.get('floor') !== '0');
function aim() {
  camera.aspect = innerWidth / innerHeight;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const d = across === 1 ? 2.6 : Math.max(0.9 / tan, (across * SPACING) / 2 / (tan * camera.aspect));
  const y = 0.4 + up * 0.6;
  if (q.get('top') === '1') camera.position.set(0.001, y + d * 0.95, d * 0.3);
  else camera.position.set(0, y + d * 0.2, d);
  camera.lookAt(0, y, 0);
  camera.updateProjectionMatrix();
}
aim();
addEventListener('resize', aim);

function legFor(act: Act, x: number, z: number): CatState {
  const at: [number, number] = [x, z];
  const name = across > 1 ? act : '卡皮';
  if (act === 'walk') return { name, speed: 0.9, elapsed: 0, act: 'sniff', path: [at, [x + Math.sin(face) * 1e4, z + Math.cos(face) * 1e4]], fromY: 0, toY: 0 };
  // Mid-jump: a leg up onto a block that is just landing.
  if (act === 'jump') return { name, speed: 1, elapsed: 0, act: 'sniff', path: [[x - Math.sin(face) * 0.8, z - Math.cos(face) * 0.8], at], face, fromY: 0, toY: Math.max(up, 0.78) };
  return { name, speed: 0, elapsed: 0, act, path: [at], face, fromY: up, toY: up };
}

try {
  const cats = (only ? [only] : ACTS).map((act, i) => {
    const x = (i - (across - 1) / 2) * SPACING;
    const cat = new Cat({ meow() {} });
    const leg = legFor(act, x, 0);
    cat.sync(leg, performance.now() - (act === 'jump' ? 330 : 0));
    cat.update(0);
    scene.add(cat.root);
    if (up > 0 && act !== 'walk' && act !== 'jump') {
      const block = new THREE.Mesh(new THREE.BoxGeometry(1.3, up, 1.0), toon('#d9a066'));
      block.position.set(x, up / 2, 0);
      block.receiveShadow = true;
      block.castShadow = true;
      scene.add(block);
    }
    return { cat, act, x, leg };
  });
  await Promise.all(cats.map((c) => c.cat.ready));
  let clock = 0;
  const step = (dt: number) => {
    clock += dt;
    for (const c of cats) {
      // The walker keeps on its (very long) leg; the jumper repeats its jump.
      if (c.act === 'walk') c.cat.sync(c.leg, performance.now() - clock * 1000);
      if (c.act === 'jump') c.cat.sync(c.leg, performance.now() - 330);
      c.cat.update(dt);
    }
  };
  document.getElementById('info')!.textContent = [across > 1 ? 'all' : only, up && `up ${up}`, stepTo !== null && `t=${stepTo}s`].filter(Boolean).join('  ');
  if (stepTo !== null) {
    for (let i = 0; i < Math.round(stepTo * 60); i++) step(1 / 60);
    effect.render(scene, camera);
    ready({ ok: true });
  } else {
    let last = performance.now();
    const frame = (now: number) => {
      step(Math.min((now - last) / 1000, 0.1));
      last = now;
      effect.render(scene, camera);
      requestAnimationFrame(frame);
    };
    frame(last);
    ready({ ok: true });
  }
} catch (err) {
  console.error(err);
  ready({ ok: false, error: String(err) });
}
