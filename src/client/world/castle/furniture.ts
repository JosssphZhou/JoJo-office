import * as THREE from 'three';
import { loadModel, paintModel, palette } from '../models';
import { toon } from '../toon';
import type { CASTLE_FURNITURE_MODELS } from './furniture-assets';

const colors = { Iron: '#434954', Steel: '#89939d', Gold: '#c49951', Velvet: '#9b303d', Wood: '#956039', WoodLight: '#b17a47', WoodDark: '#593b2c', Cloth: '#2f5d8a' };

/** Keep the original meshes until a complete model is ready; no interaction or collider changes.
 * Each copy owns its geometry because a castle disposes its meshes when the map is rebuilt.
 */
export function furnish(fallback: THREE.Group, name: keyof typeof CASTLE_FURNITURE_MODELS, configure: (root: THREE.Object3D) => void = () => {}, cloth?: string, tones: Partial<typeof colors> = {}) {
  const old = [...fallback.children];
  return loadModel(name).then(({ scene }) => {
    // A map or a flag may have gone away while its file was downloading.
    if (fallback.userData.disposed || !fallback.parent) return;
    configure(scene);
    scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry = o.geometry.clone(); });
    const paint = palette({ ...colors, ...tones });
    paintModel(scene, (material) => material === 'Cloth' && cloth ? toon(cloth) : paint(material));
    scene.name = name;
    fallback.add(scene);
    for (const o of old) o.visible = false;
    fallback.userData.furniture = 'model';
  }).catch(() => { fallback.userData.furniture = 'fallback'; });
}

/** Resize the independent tabletop and benches without moving any worker's seat. */
export function fitTable(root: THREE.Object3D, width: number, length: number, sides: readonly number[]) {
  root.getObjectByName('table')!.scale.set(width / 1.5, 1, length / 10);
  for (const [name, side] of [['bench_left', -1], ['bench_right', 1]] as const) {
    const bench = root.getObjectByName(name)!;
    bench.position.x = side * (width / 2 + .52);
    bench.scale.z = (length - .2) / 9.8;
    bench.visible = sides.includes(side);
  }
}

/** The cells' bars and door in black iron, as torchlight finds them, the lock dull brass rather than gold. */
export const JAIL_IRON = { Iron: '#24262b', Steel: '#34383f', Gold: '#6e5a36' };

/** The same GLB supplies the fixed bars and the door, attached to the old animated hinge. */
export function fitBars(root: THREE.Object3D, width: number, door: boolean) {
  for (const child of [...root.children]) {
    if ((child.name === 'cell_door') !== door) child.removeFromParent();
  }
  if (door) root.getObjectByName('cell_door')!.position.x = 0;
  else for (const name of ['bars_left', 'bars_right']) root.getObjectByName(name)!.scale.x = (width / 2 - .55) / 1.45;
}
