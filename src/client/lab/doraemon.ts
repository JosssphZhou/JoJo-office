// The Courier lab, for checking him by eye (Vite dev only, it isn't built: http://localhost:5173/lab/doraemon.html).
// One of him, lit and outlined like the office, from one of the fixed shots the iterations were scored on.
// Query params:
//   look=<json>    changes to his look (model.ts's Look), e.g. {"shell":"#e78e32"}
//   act=<doing>    stand (default), walk, sit, eat, gadget, fly, sleep, pocket
//   t=<seconds>    how far into it (walking: steps taken)
//   gadget=<name>  what he holds up: copter (default), door, light
//   wave=<0..1>    how far into a wave; offer=<0..1> into holding out a cookie
//   cam=<shot>     front, side (his left), right (his right), back, backq (three-quarter from behind on his
//                  left), tp (third person, the game's default camera), top (the overview's), near (his face
//                  from the side), face (his face head on)
//   still=1        his head straight ahead and his eyes front (standing, he otherwise looks about)
//   expr=<name>    his expression (face.ts): smile, laugh, eat, surprise; by default the one the act gives him
//   scale=<n>      how much bigger than life he is drawn (the overview draws him bigger)
// Once it has drawn, window.__ready is set (see stage.ts).

import * as THREE from 'three';
import { attachFace, type Expression } from '../features/doraemon/face';
import { buildCourier, cookie, LOOK, type Look } from '../features/doraemon/model';
import type { DoraemonGadget } from '../../shared/doraemon';
import { pose, type Motion } from '../features/doraemon/motion';
import { gadgets, copterHat } from '../features/doraemon/props';
import { ready, stage } from './stage';

const q = new URLSearchParams(location.search);
const look: Look = { ...LOOK, ...(JSON.parse(q.get('look') ?? '{}') as Partial<Look>) };
const act = (q.get('act') ?? 'stand') as Motion;
const t = Number(q.get('t') ?? 0.4);
const cam = q.get('cam') ?? 'front';

const { effect, scene, camera } = stage(document.getElementById('c') as HTMLCanvasElement);
try {
  const rig = buildCourier(look);
  const food = cookie();
  rig.hand.add(food);
  const held = gadgets();
  for (const g of Object.values(held)) rig.hand.add(g);
  const hat = copterHat();
  hat.position.y = 0.33;
  rig.head.add(hat);
  rig.root.scale.setScalar(Number(q.get('scale') ?? 1));
  scene.add(rig.root);
  const num = (k: string) => Number(q.get(k) ?? 0);
  const cue = pose(rig, { doing: act, t, clock: t, steps: t, pace: 1, gadget: (q.get('gadget') ?? 'copter') as DoraemonGadget, wave: num('wave'), offer: num('offer'), look: null }, { food, gadgets: held, hat });
  const still = q.get('still') === '1';
  if (still) rig.head.rotation.set(0, 0, 0);
  const face = attachFace(rig.head);
  face.set((q.get('expr') as Expression | null) ?? cue.expr);
  face.look(still ? 0 : cue.x, still ? 0 : cue.y);
  face.update(1);
  const shots: Record<string, { fov: number; at: [number, number, number]; look: [number, number, number] }> = {
    front: { fov: 30, at: [0, 0.7, 3.4], look: [0, 0.6, 0] },
    side: { fov: 30, at: [3.4, 0.7, 0], look: [0, 0.6, 0] },
    right: { fov: 30, at: [-3.4, 0.7, 0], look: [0, 0.6, 0] },
    back: { fov: 30, at: [0, 0.9, -3.4], look: [0, 0.6, 0] },
    backq: { fov: 30, at: [2.4, 0.9, -2.4], look: [0, 0.6, 0] },
    // Standing 2.5 m in front of him, with the game's default third-person camera: 7.5 m back, pitched 0.42.
    tp: { fov: 55, at: [0, 1.5 + 7.5 * Math.sin(0.42), 2.5 + 7.5 * Math.cos(0.42)], look: [0, 1.5, 2.5] },
    // The overview's: 34 degrees, looking down at 56 degrees from about 24.7 m.
    top: { fov: 34, at: [0, 24.7 * Math.sin((56 * Math.PI) / 180), 24.7 * Math.cos((56 * Math.PI) / 180)], look: [0, 0, 0] },
    near: { fov: 30, at: [0.55, 1.0, 1.6], look: [0, 0.8, 0] },
    face: { fov: 30, at: [0, rig.headY + 0.02, 1.5], look: [0, rig.headY, 0] },
  };
  const s = shots[cam] ?? shots.front;
  camera.fov = s.fov;
  camera.position.set(...s.at);
  camera.lookAt(...s.look);
  camera.updateProjectionMatrix();
  effect.render(scene, camera);
  document.getElementById('info')!.textContent = `${cam} ${act} t=${t} ${q.get('expr') ?? cue.expr}`;
  ready({ ok: true });
} catch (err) {
  console.error(err);
  ready({ ok: false, error: String(err) });
}
