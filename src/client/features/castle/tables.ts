/**
 * The castle's long tables (shared/castle.ts): a flag at the north end of each side's tables with the name of
 * the machine whose employees sit there, and a hanging 离线 sign under it while that machine's herdr isn't
 * answering. Only down in the castle; a side with no machine has no flag.
 */
import * as THREE from 'three';
import { castlePlan } from '../../../shared/castle';
import type { Ctx } from '../../core/context';
import { tr } from '../../i18n';
import { store } from '../../state';
import { mesh, textPlane, toon } from '../../world/toon';
import { furnish } from '../../world/castle/furniture';

const POLE_H = 3.4;
const CLOTH = { w: 1.5, h: 1.05 };

function flag(name: string, color: string): { group: THREE.Group; offline: THREE.Object3D } {
  const group = new THREE.Group();
  const furniture = new THREE.Group();
  group.add(furniture);
  const iron = toon('#2f2a26');
  furniture.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, POLE_H, 10), iron, 0, POLE_H / 2, 0));
  furniture.add(mesh(new THREE.SphereGeometry(0.09, 12, 8), toon('#c9a227'), 0, POLE_H + 0.05, 0));
  furniture.add(mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), iron, 0, 0.04, 0));
  // The cloth hangs off a crossbar, both faces showing the machine's name.
  furniture.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, CLOTH.w + 0.2, 8).rotateZ(Math.PI / 2), iron, CLOTH.w / 2, POLE_H - 0.12, 0));
  const cloth = mesh(new THREE.PlaneGeometry(CLOTH.w, CLOTH.h), new THREE.MeshToonMaterial({ color, side: THREE.DoubleSide }), CLOTH.w / 2, POLE_H - 0.12 - CLOTH.h / 2, 0);
  furniture.add(cloth);
  void furnish(furniture, 'castle-flag', undefined, color);
  for (const side of [1, -1]) {
    const text = textPlane(name, { bg: color, color: '#fff7e6', size: 56 });
    text.scale.multiplyScalar(0.9);
    text.position.set(CLOTH.w / 2, POLE_H - 0.12 - CLOTH.h / 2, side * 0.085);
    if (side < 0) text.rotation.y = Math.PI;
    group.add(text);
  }
  // 离线: a board hung under the cloth on two chains.
  const offline = new THREE.Group();
  const sign = textPlane(tr('Castle machine offline'), { bg: '#efe3c2', color: '#7a1f1f', size: 60, border: '#6b4526' });
  const back = sign.clone();
  back.rotation.y = Math.PI;
  back.position.z = -0.012;
  offline.add(sign, back);
  offline.position.set(CLOTH.w / 2, POLE_H - CLOTH.h - 0.75, 0);
  for (const dx of [-0.35, 0.35]) offline.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.42, 4), iron, dx, 0.42, 0, false));
  group.add(offline);
  return { group, offline };
}

export function castleTables(ctx: Ctx) {
  const plan = castlePlan();
  const group = new THREE.Group();
  group.visible = false;
  ctx.scene.add(group);
  /** Each side's flag, by the machine's flag name it shows. */
  let shown = '';
  const sides = new Map<string, { group: THREE.Group; offline: THREE.Object3D }>();

  /** The north end of a side's tables, a little past the bench. */
  function headOf(side: 'east' | 'west'): THREE.Vector3 {
    const tables = plan.tables.filter((t) => (side === 'west' ? t.x < 0 : t.x > 0));
    const north = tables.reduce((a, b) => (b.z - b.length / 2 < a.z - a.length / 2 ? b : a), tables[0]);
    return new THREE.Vector3(north.x, 0, north.z - north.length / 2 - 0.9);
  }

  function sync() {
    const machines = store.castle?.machines ?? [];
    const k = JSON.stringify(machines.map((m) => [m.flag, m.side]));
    if (k !== shown) {
      shown = k;
      for (const s of sides.values()) s.group.removeFromParent();
      sides.clear();
      for (const m of machines) {
        const f = flag(m.flag, m.side === 'east' ? '#2f5d8a' : '#8a2f3b');
        f.group.position.copy(headOf(m.side));
        // The cloth flies toward the middle of the hall; its name is on both faces.
        if (m.side === 'east') f.group.rotation.y = Math.PI;
        group.add(f.group);
        sides.set(m.flag, f);
      }
    }
    for (const m of machines) {
      const s = sides.get(m.flag);
      if (s) s.offline.visible = !m.online;
    }
    group.visible = store.inCastle;
  }
  store.on('castle', sync);
  store.on('map', sync);
}
