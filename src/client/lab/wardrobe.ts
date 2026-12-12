// The wardrobe lab, for checking the wardrobe's suits by eye (Vite dev only, it isn't built:
// http://localhost:5173/lab/wardrobe.html). Each suit on a real Person, in each pose, on the office's own
// furniture: standing, walking, on the castle's throne, in the boss's chair, on the lounge couch, and
// smoking. One picture each, in a grid with the suits down the side. Query params:
//   rows=<a,b,…>   which suits (ROWS' names), in that order; all of them by default
//   poses=<a,b,…>  which poses (POSES' names), in that order; all of them by default (back is standing, seen from behind)
//   view=<radians> where the camera looks from, round them: 0 is straight in front (default 0.45, front left)
//   cell=<w>x<h>   each picture's size in CSS pixels (default 240x300)
//   title=<text>   a caption over the grid
// Once every picture is in, window.__ready says what's in the grid (see stage.ts).

import * as THREE from 'three';
import type { Look } from '../../shared/avatar';
import { furnish } from '../world/castle/furniture';
import { Person } from '../world/character';
import { KING, ROBE_COLORS, type KingStyle } from '../world/character/king-style';
import { loadKingModel } from '../world/character/person-king-model';
import { preloadModels } from '../world/models';
import { loungeCouch } from '../world/office';
import { chair } from '../world/office/seats';
import { ready, stage } from './stage';

/** A row: a suit (or a piece) on someone, crowned in `king` or not. */
interface Row {
  label: string;
  look?: Pick<Look, 'suit' | 'wear'>;
  king?: KingStyle;
}

const ROWS: Record<string, Row> = {
  king: { label: '国王（默认）', king: KING },
  'robe-black-gold': { label: '黑金袍', king: ROBE_COLORS['robe-black-gold'] },
  'robe-blue-silver': { label: '蓝银袍', king: ROBE_COLORS['robe-blue-silver'] },
  'robe-white-gold': { label: '白金袍', king: ROBE_COLORS['robe-white-gold'] },
  'robe-emerald': { label: '翡翠袍', king: ROBE_COLORS['robe-emerald'] },
  warlock: { label: '巫师袍', look: { suit: 'warlock' } },
  santa: { label: '圣诞老人', look: { suit: 'santa' } },
  doctor: { label: '博士', look: { suit: 'doctor' } },
  athlete: { label: '运动员', look: { suit: 'athlete' } },
  bathrobe: { label: '浴袍', look: { suit: 'bathrobe' } },
  dj: { label: 'DJ', look: { suit: 'dj' } },
  'cape-red': { label: '红披风', look: { wear: { back: 'cape-red' } } },
  'cape-black': { label: '黑披风', look: { wear: { back: 'cape-black' } } },
  'cape-blue': { label: '蓝披风', look: { wear: { back: 'cape-blue' } } },
  'cape-green': { label: '绿披风', look: { wear: { back: 'cape-green' } } },
  'king-cape-green': { label: '国王换绿披风', king: KING, look: { wear: { back: 'cape-green' } } },
  'doctor-cape-red': { label: '博士加红披风', look: { suit: 'doctor', wear: { back: 'cape-red' } } },
  'cat-ears': { label: '猫耳', look: { wear: { head: 'cat-ears' } } },
  'dog-ears': { label: '狗耳', look: { wear: { head: 'dog-ears' } } },
  'bunny-ears': { label: '兔耳', look: { wear: { head: 'bunny-ears' } } },
  'king-cat-ears': { label: '国王戴猫耳', king: KING, look: { wear: { head: 'cat-ears' } } },
  'king-bunny-ears': { label: '国王戴兔耳', king: KING, look: { wear: { head: 'bunny-ears' } } },
};

/**
 * A pose: where they are (on a seat `hips` up, `depth` in front of its middle), what they're doing, how
 * high to aim the camera, and from which side (`view`, see the query params; smoking, from their right,
 * where the cigarette is).
 */
interface Pose {
  label: string;
  seat?: 'throne' | 'chair' | 'sofa';
  hips?: number;
  depth?: number;
  walk?: boolean;
  smoke?: boolean;
  aim: number;
  view?: number;
}

const POSES: Record<string, Pose> = {
  stand: { label: '站立', aim: 1.05 },
  walk: { label: '走路', walk: true, aim: 1.05 },
  throne: { label: '坐王座', seat: 'throne', hips: 0.74, depth: 0.12, aim: 1.38 },
  chair: { label: '坐老板椅', seat: 'chair', hips: 0.66, depth: -0.05, aim: 1.3 },
  sofa: { label: '坐沙发', seat: 'sofa', hips: 0.5, depth: -0.05, aim: 1.15 },
  smoke: { label: '抽烟', smoke: true, aim: 1.1, view: -0.6 },
  back: { label: '背面', aim: 1.05, view: Math.PI - 0.5 },
};

const q = new URLSearchParams(location.search);
const pick = <T>(table: Record<string, T>, param: string) => (q.get(param)?.split(',').filter(Boolean) ?? Object.keys(table)).map((name) => {
  if (!table[name]) throw new Error(`No ${param} called ${name} (there's ${Object.keys(table).join(', ')})`);
  return [name, table[name]] as const;
});
const rows = pick(ROWS, 'rows');
const poses = pick(POSES, 'poses');
const view = Number(q.get('view') ?? 0.45);
const [cellW, cellH] = (q.get('cell') ?? '240x300').split('x').map(Number);

const canvas = document.getElementById('c') as HTMLCanvasElement;
const { scene, camera, renderer, render } = stage(canvas);
renderer.setSize(cellW, cellH, false);
camera.aspect = cellW / cellH;
camera.updateProjectionMatrix();

/** Someone of their own, a short-haired one in a teal shirt. */
const BASE: Look = { skin: 1, hair: 0, style: 0 };

async function seats(): Promise<Record<NonNullable<Pose['seat']>, THREE.Object3D>> {
  await preloadModels();
  // The castle's throne, as the castle furnishes it (its model, painted the castle's colours).
  const throne = new THREE.Group();
  scene.add(throne);
  await furnish(throne, 'castle-throne');
  // The boss's chair as the loft has it (1.2 times an office chair), turned to face the camera like the couch.
  const boss = chair('#2b2d42');
  boss.scale.setScalar(1.2);
  boss.rotation.y = Math.PI;
  const couch = loungeCouch();
  const all = { throne, chair: boss, sofa: couch };
  for (const seat of Object.values(all)) {
    seat.userData.interact = { kind: 'seat' };
    seat.removeFromParent();
  }
  return all;
}

/** Someone dressed as `row` has it, in `pose`, a moment into it, and a picture of them. */
async function shoot(row: Row, pose: Pose, furniture: Record<string, THREE.Object3D>): Promise<string> {
  const seat = pose.seat ? furniture[pose.seat] : null;
  if (seat) scene.add(seat);
  const look: Look = { ...BASE, ...row.look };
  const person = new Person('', '#4cc9f0', look);
  person.showLabel(false);
  scene.add(person.root);
  if (row.king) person.setKing(row.king);
  // The modelled robes and the pieces made in code come in a moment later (see KingOutfit and WornPieces).
  await new Promise((r) => setTimeout(r, 0));
  person.root.position.set(0, 0, pose.depth ?? 0);
  if (pose.hips) person.sit(pose.hips);
  if (pose.smoke) person.setSmoking(true);
  let t = 0;
  for (let i = 0; i < 90; i++) person.update(1 / 60, (t += 1 / 60), !!pose.walk, false);
  const at = new THREE.Vector3(0, pose.aim, 0);
  const round = q.has('view') ? view : (pose.view ?? view);
  camera.position.set(Math.sin(round) * 4.9, pose.aim + 0.5, Math.cos(round) * 4.9);
  camera.lookAt(at);
  render();
  const shot = renderer.domElement.toDataURL('image/png');
  scene.remove(person.root);
  seat?.removeFromParent();
  return shot;
}

try {
  await loadKingModel();
  const furniture = await seats();
  const grid = document.getElementById('grid') as HTMLTableElement;
  if (q.get('title')) grid.createCaption().textContent = q.get('title');
  const head = grid.insertRow();
  head.appendChild(document.createElement('th'));
  for (const [, pose] of poses) head.appendChild(Object.assign(document.createElement('th'), { textContent: pose.label }));
  for (const [, row] of rows) {
    const tr = grid.insertRow();
    tr.appendChild(Object.assign(document.createElement('th'), { className: 'row', textContent: row.label }));
    for (const [, pose] of poses) {
      const img = Object.assign(document.createElement('img'), { width: cellW, height: cellH, src: await shoot(row, pose, furniture) });
      tr.insertCell().appendChild(img);
    }
  }
  ready({ rows: rows.map(([name]) => name), poses: poses.map(([name]) => name) });
} catch (err) {
  ready({ error: String((err as Error)?.stack ?? err) });
}
