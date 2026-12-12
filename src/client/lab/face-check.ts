import * as THREE from 'three';
import { stage } from './stage';
import { attachFace, type Expression } from '../features/doraemon/face';
import { buildCourier } from '../features/doraemon/model';

// A manual preview of the production rig and Face interface, under the office's lighting.
const rig = buildCourier();
const view = stage(document.querySelector('canvas')!);
view.scene.add(rig.root);
view.camera.position.set(0, rig.headY, 2);
view.camera.lookAt(0, rig.headY, 0);
view.camera.fov = 25;
view.camera.updateProjectionMatrix();
const face = attachFace(rig.head);
const render = () => view.render();
let frame = 0;
let remaining = 0;
let last = 0;
const stop = () => { cancelAnimationFrame(frame); remaining = 0; };
function animate() {
  stop();
  remaining = 0.15;
  last = performance.now();
  function tick(now: number) {
    const dt = Math.min((now - last) / 1000, remaining);
    last = now;
    remaining = Math.max(0, remaining - dt);
    face.update(dt);
    render();
    if (remaining > 0) frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
}
function set(expr: Expression) {
  face.set(expr);
  face.look(0, 0);
  animate();
}
document.querySelectorAll<HTMLButtonElement>('[data-expr]').forEach((button) => {
  button.onclick = () => set(button.dataset.expr as Expression);
});
document.querySelector<HTMLButtonElement>('#blink')!.onclick = () => { face.blink(); animate(); };
for (const [id, x] of [['left', -1], ['right', 1], ['front', 0]] as const) {
  document.querySelector<HTMLButtonElement>(`#${id}`)!.onclick = () => {
    face.look(x, 0);
    animate();
  };
}
addEventListener('resize', render);
addEventListener('pagehide', stop, { once: true });
// Only this lab page exposes controls for deterministic close-up evidence.
Object.assign(window, { check: { rig, view, face, render, set, stop, animating: () => remaining > 0, attachFace, THREE }, __ready: true });
render();
