// The wardrobe lab, for checking the wardrobe's pieces by eye (Vite dev only, it isn't built:
// http://localhost:5173/lab/wear.html). Someone wearing pieces, put on through their look the way the
// wardrobe does it (person-wear.ts), lit and outlined like the office. Query params:
//   wear=<id,id,...>   pieces from wear-catalog.ts, each in its own slot
//   who=king|plain     the king in his robes (default), or someone in their own clothes
//   style=<n>          their hair style (HAIR_STYLES in shared/avatar.ts; 3 is spiky)
//   suit=<id>          a suit from the wardrobe on them (wear-ids.ts), for someone not crowned
//   act=stand|walk     standing (default), or walking for t seconds
//   t=<seconds>        how long they've walked (1.29 is mid-stride, the arms furthest out)
//   cam=<shot>         front (default), side (their left), right, back, tq (three-quarters from the front),
//                      head and headside (their head close up, from the front and from their left)
//   visor=<radians>    how far the knight helmet's visor is turned down from where the model has it (up)
//   portrait=<sx,sy,sz,y>  another fit for what's on the king's modelled head, in place of PORTRAIT_HEAD.head
//   pfit=<scale,y>     another fit of its own there for each piece asked for (WearFit.portrait)
// Once it has drawn, window.__ready holds what each piece came in as (or why it didn't).

import * as THREE from 'three';
import { Person } from '../world/character';
import { KING, PORTRAIT_HEAD } from '../world/character/person-king';
import { WEAR_BY_ID } from '../world/character/wear-catalog';
import { loadModel } from '../world/models';
import type { Wear, WearSlot } from '../../shared/wear-ids';
import { ready, stage } from './stage';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('c') as HTMLCanvasElement;

/** Someone wearing `wear`, posed and shot as the query says. */
async function drawPerson() {
  if (q.has('portrait')) {
    const [sx, sy, sz, y] = q.get('portrait')!.split(',').map(Number);
    PORTRAIT_HEAD.head.scale.set(sx, sy, sz);
    (PORTRAIT_HEAD.head as unknown as { y: number }).y = y;
  }
  const view = stage(canvas);
  const wear: Wear = {};
  const asked = (q.get('wear') ?? '').split(',').filter(Boolean);
  const facts: Record<string, unknown> = {};
  for (const id of asked) {
    const entry = WEAR_BY_ID.get(id);
    if (!entry || entry.kind === 'suit') {
      facts[id] = 'not a piece in the wardrobe';
      continue;
    }
    wear[entry.kind as WearSlot] = id;
    if (q.has('pfit')) {
      const [scale, y] = q.get('pfit')!.split(',').map(Number);
      entry.fit = { ...entry.fit, portrait: { scale, y } };
    }
    // Fetched before they're put on, so they're all in when the frame is drawn.
    if (entry.model) await loadModel(entry.model).then(() => (facts[id] = 'loaded'), (e: unknown) => (facts[id] = `didn't load: ${String(e)}`));
  }
  const king = q.get('who') !== 'plain';
  const person = new Person('', '#3a86ff', { skin: 1, hair: 0, style: Number(q.get('style') ?? 0), wear, suit: q.get('suit') ?? undefined });
  person.showLabel(false);
  if (king) person.setKing(KING);
  view.scene.add(person.root);
  await (person.wardrobe as unknown as { king: { ready: Promise<boolean> } | null }).king?.ready;
  // A piece comes in a frame after its model has (see WornPieces.putOn).
  await new Promise((r) => setTimeout(r, 50));
  const visor = person.root.getObjectByName('visor');
  if (visor && q.has('visor')) visor.rotation.x = Number(q.get('visor'));
  const walk = q.get('act') === 'walk';
  const t = Number(q.get('t') ?? (walk ? 1.29 : 0.5));
  const steps = Math.round(t * 60);
  for (let i = 0; i < steps; i++) person.update(1 / 60, i / 60, walk, false);
  const cam = q.get('cam') ?? 'front';
  const dirs: Record<string, [number, number, number]> = {
    front: [0, 0.12, 1], side: [1, 0.12, 0], right: [-1, 0.12, 0], back: [0, 0.2, -1], tq: [0.7, 0.25, 1], head: [0.35, 0.15, 1],
    headside: [1, 0.15, 0.2],
  };
  const close = cam === 'head' || cam === 'headside';
  const look = new THREE.Vector3(0, close ? 1.5 : 1.05, 0);
  view.camera.position.copy(new THREE.Vector3(...(dirs[cam] ?? dirs.front)).normalize().multiplyScalar(close ? 2.6 : 5.2)).add(look);
  view.camera.lookAt(look);
  view.render();
  ready({ who: king ? 'king' : 'plain', wear, pieces: facts, cam, act: walk ? `walk ${t}s` : 'stand' });
}

drawPerson().catch((e: unknown) => ready({ error: String(e) }));
