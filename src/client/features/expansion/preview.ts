import * as THREE from 'three';
import { DESKS, WING, WING_DESKS } from '../../../shared/layout';
import { buildDesk } from '../../world/office/seats';
import type { Interactable } from '../../world/types';

/** A non-solid, smaller preview on the existing floor, just inside the wall being opened. */
export class ExpansionPreview {
  readonly group = new THREE.Group();
  readonly ghosts = new THREE.Group();
  private readonly material = new THREE.MeshBasicMaterial({ color: '#a9ede0', transparent: true, opacity: 0.4, depthWrite: false });

  constructor(trim: THREE.Material, it: Interactable) {
    this.ghosts.name = 'expansion-preview';
    this.ghosts.visible = false;
    this.group.add(this.ghosts);
    const mid = (WING.minX + WING.maxX) / 2;
    for (const [i, def] of WING_DESKS.filter(d => d.wing === 1).entries()) {
      const desk = buildDesk(def, DESKS.length + WING_DESKS.indexOf(def), trim);
      desk.vacancy.removeFromParent();
      desk.chair.name = 'ghost-chair';
      desk.group.position.set(i ? 0.6 : -0.6, 0, 0);
      desk.group.rotation.y = 0;
      desk.group.scale.setScalar(0.45);
      // These are newly built private meshes; no live seat or shared material is changed.
      desk.group.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        o.material = this.material;
        o.castShadow = o.receiveShadow = false;
      });
      desk.group.userData.interact = it;
      this.ghosts.add(desk.group);
    }
    this.group.position.x = mid;
  }

  set(back: number) {
    this.group.position.z = back + 1.0;
    this.ghosts.visible = false;
  }

  update(t: number, dt: number, pos: { x: number; y: number; z: number }, it: Interactable, level: number, enabled: boolean) {
    const near = enabled && !it.off && Math.abs(pos.y) < 0.6 && pos.z >= it.z - 0.3 && Math.hypot(pos.x - it.x, pos.z - it.z) <= it.radius;
    // Without a wall sign to aim at, E belongs to this spot while the player is in reach.
    it.area = near ? { minX: it.x - it.radius, maxX: it.x + it.radius, minZ: it.z - it.radius, maxZ: it.z + it.radius } : undefined;
    this.ghosts.visible = near && level < WING.rows;
    if (this.ghosts.visible) this.ghosts.position.y += (0.13 + Math.sin(t * 2.5) * 0.025 - this.ghosts.position.y) * Math.min(1, dt * 9);
    else this.ghosts.position.y = 0;
  }
}
