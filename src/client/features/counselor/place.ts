import * as THREE from 'three';
import { COUNSELOR_BOXES, COUNSELOR_PIECES, COUNSELOR_PLACE } from '../../../shared/counselor-place';
import { mesh, roundedBox, toon } from '../../world/toon';
import type { Collider } from '../../world/types';
export { COUNSELOR_PLACE, COUNSELOR_BOXES };

const cushion = toon('#b5c4ae');
const wood = toon('#a37851');

/** Her armchair (and the visitor's, the same one; the lobby's boss's corner has one too): facing +z, its middle at the origin. */
export function armchair() {
  const chair = new THREE.Group();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, material = cushion) =>
    chair.add(mesh(roundedBox(w, h, d, .055), material, x, y, z));
  box(.88, .14, .64, 0, .40, -.10);
  box(.92, .65, .17, 0, .80, -.43);
  for (const x of [-.47, .47]) {
    box(.18, .34, .88, x, .63, -.01);
    for (const z of [-.32, .31]) box(.08, .51, .08, x, .255, z, wood);
  }
  return chair;
}

/** Called only by the gated lobby feature. Pass its model root to seat it at the shared location. */
export function placeCounselor(character: THREE.Object3D) {
  const group = new THREE.Group();
  group.name = 'counselor-corner';
  group.position.set(COUNSELOR_PLACE.x, 0, COUNSELOR_PLACE.z);
  group.rotation.y = COUNSELOR_PLACE.rotY;
  group.add(character, armchair());
  const { visitor, table, plant } = COUNSELOR_PIECES;
  const guest = armchair();
  guest.position.set(visitor.at[0], 0, visitor.at[1]);
  guest.rotation.y = visitor.rot;
  group.add(guest);
  // A round rug under both chairs and the table; it never changes walking height.
  const rug = mesh(new THREE.CylinderGeometry(1, 1, .012, 48), toon('#e5d4b7'), -.2, .013, visitor.at[1] / 2);
  rug.scale.set(1.45, 1, 1.75); group.add(rug);
  const [tx, tz] = table.at;
  group.add(mesh(new THREE.CylinderGeometry(.36, .36, .07, 32), wood, tx, .645, tz));
  group.add(mesh(new THREE.CylinderGeometry(.07, .11, .60, 12), wood, tx, .30, tz));
  group.add(mesh(new THREE.CylinderGeometry(.24, .27, .055, 24), wood, tx, .032, tz));
  group.add(mesh(new THREE.CylinderGeometry(.075, .065, .105, 20), toon('#f7ede0'), tx, .734, tz));
  group.add(mesh(new THREE.CylinderGeometry(.068, .068, .005, 20), toon('#73503a'), tx, .789, tz));
  // A small rubber plant by the window on her other side.
  const [px, pz] = plant.at;
  group.add(mesh(new THREE.CylinderGeometry(.22, .16, .30, 24), toon('#c88967'), px, .15, pz));
  group.add(mesh(new THREE.CylinderGeometry(.019, .026, .77, 8), toon('#687551'), px, .67, pz));
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    const leaf = mesh(new THREE.SphereGeometry(1, 12, 8), toon(i % 2 ? '#658963' : '#8aa176'), px + Math.sin(a) * .13, .50 + i * .085, pz + Math.cos(a) * .13);
    leaf.scale.set(.10, .055, .22);
    leaf.rotation.set(.35, a, .3);
    group.add(leaf);
  }
  const colliders: Collider[] = COUNSELOR_BOXES.map((b) => ({ ...b }));
  return { group, colliders, stand: COUNSELOR_PLACE.stand };
}
