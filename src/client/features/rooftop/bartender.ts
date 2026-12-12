import * as THREE from 'three';
import { tr } from '../../i18n';
import { Worker } from '../../world/character';
import { mesh } from '../../world/toon';

/**
 * The bartender at `x`, behind a bar `length` long centred on `z`, facing the counter. A worker is under a metre
 * tall and the counter is 1.1 m, so he stands on a duckboard at a grown-up's size: his head and shoulders show over it.
 */
export function buildBartender(bar: THREE.Group, wood: THREE.Material, x: number, z: number, length: number): Worker {
  const step = 0.45;
  bar.add(mesh(new THREE.BoxGeometry(0.9, step, length - 0.8), wood, x, step / 2, z));
  const bartender = new Worker(tr("Bartender"), '#e76f51');
  bartender.setStatus('idle', false);
  // Only the name: the bar's own hint bar has E and what it does.
  bartender.setTask({ name: tr("🍸 Bartender"), summary: '' });
  bartender.root.position.set(x, step, z);
  bartender.root.scale.setScalar(1.2);
  bartender.root.rotation.y = -Math.PI / 2;
  return bartender;
}
