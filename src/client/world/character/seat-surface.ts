import * as THREE from 'three';

/** Measurements in the seated character's frame, taken from the rendered furniture. */
export interface SeatSurface {
  height: number;
  front: number;
  back: number;
  backrest: boolean;
  /** Opt-in back plane: tilt from vertical and a surface point, both in the character frame. */
  recline?: { angle: number; point: [number, number, number] };
}

/** Ray-test only nearby seats, never the floor, a desk top or the character's own clothes. */
export function measureSeat(root: THREE.Object3D, hips: number): SeatSurface | null {
  let scene = root;
  while (scene.parent) scene = scene.parent;
  scene.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const origin = root.getWorldPosition(new THREE.Vector3());
  const meshes: THREE.Object3D[] = [];
  scene.traverseVisible(o => {
    if (o.userData.interact?.kind !== 'seat' && !o.userData.seatingSurface) return;
    const box = new THREE.Box3().setFromObject(o);
    if (box.distanceToPoint(origin.clone().add(new THREE.Vector3(0, hips, 0))) < .5) {
      o.traverseVisible(child => { if (child instanceof THREE.Mesh) meshes.push(child); });
    }
  });
  if (!meshes.length) return null;
  const ray = new THREE.Raycaster();
  const cast = (from: THREE.Vector3, direction: THREE.Vector3, length: number) => {
    ray.set(from.applyMatrix4(root.matrixWorld), direction.transformDirection(root.matrixWorld));
    ray.far = length;
    return ray.intersectObjects(meshes, false).map(hit => ({
      point: hit.point.clone().applyMatrix4(inverse),
      normal: hit.face?.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)),
      recline: hit.object.userData.reclineBack === true,
    }));
  };
  const surface = (z: number) => cast(new THREE.Vector3(0, hips + .24, z), new THREE.Vector3(0, -1, 0), .65)
    .find(hit => hit.normal && hit.normal.y > .65)?.point.y;
  const baseHeight = surface(0);
  if (baseHeight === undefined) return null;
  // Stop where the cushion ends, before reaching a lower plinth or a stool's foot ring.
  const edge = (sign: number) => {
    let z = 0;
    for (let n = 1; n <= 65; n++) {
      const next = n * .02 * sign, y = surface(next);
      if (y === undefined || Math.abs(y - baseHeight) > .09) break;
      z = next;
    }
    return z;
  };
  const front = edge(1), rear = edge(-1);
  const height = Math.max(baseHeight, surface(front / 2) ?? baseHeight);
  const backs = cast(new THREE.Vector3(0, height + .26, front), new THREE.Vector3(0, 0, -1), front - rear + .5);
  const back = backs.find(hit => hit.point.z <= front && hit.point.z >= rear - .2);
  const inclined = backs.find(hit => hit.recline && hit.normal);
  const normal = inclined?.normal?.clone().transformDirection(inverse);
  const recline = inclined && normal && normal.y > 0 && normal.z > 0
    ? { angle: Math.atan2(normal.y, normal.z), point: inclined.point.toArray() } : undefined;
  return { height, front, back: back?.point.z ?? rear, backrest: !!back, ...(recline ? { recline } : {}) };
}
