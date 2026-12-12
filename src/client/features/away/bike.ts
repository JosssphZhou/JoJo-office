import * as THREE from 'three';
import { toonUnique } from '../../world/toon';

// Jeremy's CC-BY 3.0 road bike; normalization and measured contact points are in models/road-bike/SOURCES.md.
export const BIKE_SCALE = 1;
export const SADDLE = { x: -0.105, y: 0.943 } as const;
export const BARS = { x: 0.662, y: 0.893, width: 0.239 } as const;
export const BRACKET = { x: 0.080218, y: 0.335575 } as const;
const WHEEL_R = 0.344893;
/** The author's pedal centers relative to the bottom bracket, and each foot's standing surface. */
const PEDALS = [{ x: 0.078017, y: -0.001138, z: 0.115697 }, { x: -0.081569, y: -0.001138, z: -0.091397 }];
let pending: Promise<THREE.Group> | undefined;

function load(): Promise<THREE.Group> {
  return pending ??= import('three/examples/jsm/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(new URL('../../models/road-bike/road-bike.glb', import.meta.url).href);
    const paints = new Map<THREE.Material, THREE.Material>();
    scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const paint = (m: THREE.MeshStandardMaterial) => {
        let p = paints.get(m);
        if (!p) { p = toonUnique(m.color); p.userData.outlineParameters = { visible: false }; paints.set(m, p); }
        return p;
      };
      o.material = Array.isArray(o.material) ? o.material.map(paint) : paint(o.material);
      o.castShadow = true;
    });
    return scene;
  });
}

/** One pedal's contact in the rider's frame (+z forward, saddle directly under their hips). */
export function pedalContact(index: number, crank: number): THREE.Vector3 {
  const p = PEDALS[index];
  const x = p.x * Math.cos(crank) - p.y * Math.sin(crank);
  const y = p.x * Math.sin(crank) + p.y * Math.cos(crank);
  return new THREE.Vector3(-p.z, BRACKET.y + y + 0.006, BRACKET.x + x - SADDLE.x);
}

/** The downloaded bike's wheels and crank follow distance; the original pedals remain level. */
export class RidingBike {
  readonly group = new THREE.Group();
  private wheels: THREE.Object3D[] = [];
  private cranks: THREE.Object3D | undefined;
  private pedals: THREE.Object3D[] = [];
  private meters = 0;

  constructor() {
    this.group.name = 'road-bike';
    void load().then(source => {
      const scene = source.clone(true);
      this.wheels = ['wheel-rear', 'wheel-front'].map(n => scene.getObjectByName(n)!);
      this.cranks = scene.getObjectByName('cranks')!;
      this.pedals = ['pedal-0', 'pedal-1'].map(n => scene.getObjectByName(n)!);
      this.group.add(scene);
      this.group.userData.loaded = true;
      this.roll(0);
    }).catch(error => { this.group.userData.loaded = false; console.error('Road bike could not load', error); });
  }

  roll(meters: number): number {
    this.meters += meters;
    const wheel = -this.meters / WHEEL_R;
    const crank = wheel / 2.6;
    for (const w of this.wheels) w.rotation.z = wheel;
    if (this.cranks) this.cranks.rotation.z = crank;
    this.pedals.forEach((o, i) => {
      const p = PEDALS[i];
      o.position.set(BRACKET.x + p.x * Math.cos(crank) - p.y * Math.sin(crank), BRACKET.y + p.x * Math.sin(crank) + p.y * Math.cos(crank), p.z);
    });
    return crank;
  }
}

export function roadBike(): THREE.Group {
  const { group } = new RidingBike();
  group.rotation.x = -0.1;
  return group;
}
