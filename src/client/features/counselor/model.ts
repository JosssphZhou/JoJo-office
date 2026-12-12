import * as THREE from 'three';
import { toonUnique } from '../../world/toon';

export type CounselorMode = 'idle' | 'talking' | 'thinking';
let pending: Promise<THREE.Group> | undefined;
function load(): Promise<THREE.Group> {
  return pending ??= import('three/examples/jsm/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(new URL('../../models/counselor.glb', import.meta.url).href);
    for (const name of ['body', 'head', 'page']) if (!scene.getObjectByName(name)) throw new Error(`Counselor missing ${name}`);
    return scene;
  }).catch((error) => { pending = undefined; throw error; });
}

/** Stable pivots exist immediately; ready resolves false on a failed asset download. */
export function buildCounselor() {
  const root = new THREE.Group();
  root.name = 'counselor';
  const breath = new THREE.Group();
  const head = new THREE.Group();
  head.position.y = 1.29;
  const page = new THREE.Group();
  page.position.set(0, .79, .27);
  root.add(breath);
  breath.add(head, page);
  const ready = load().then((source) => {
    const scene = source.clone(true);
    const paints = new Map<THREE.Material, THREE.Material>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const paint = (m: THREE.MeshStandardMaterial) => {
        let p = paints.get(m);
        if (!p) {
          p = toonUnique(m.color);
          p.name = m.name;
          p.userData.outlineParameters = { visible: false };
          paints.set(m, p);
        }
        return p;
      };
      o.material = Array.isArray(o.material) ? o.material.map(paint) : paint(o.material);
      o.castShadow = true;
    });
    for (const [name, target] of [['body', breath], ['head', head], ['page', page]] as const) {
      const part = scene.getObjectByName(name)!;
      // Authored children are already local to these matching pivots.
      target.add(...[...part.children]);
    }
    root.userData.loaded = true;
    return true;
  }).catch(() => { root.userData.loaded = false; return false; });
  let t = 0;
  const local = new THREE.Vector3();
  return {
    root, head, ready,
    update(dt: number, mode: CounselorMode, lookAt?: THREE.Vector3) {
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, .1)) : 0;
      t += step;
      breath.position.y = Math.sin(t * 1.8) * .007;
      let yaw = 0;
      let pitch = mode === 'thinking' ? .22 : Math.sin(t * .65) * .025;
      if (mode === 'talking' && lookAt) {
        root.updateWorldMatrix(true, false);
        local.copy(lookAt);
        root.worldToLocal(local);
        yaw = THREE.MathUtils.clamp(Math.atan2(local.x, local.z), -.75, .75);
        pitch = THREE.MathUtils.clamp(-Math.atan2(local.y - 1.29, Math.hypot(local.x, local.z)), -.22, .25);
      }
      const blend = 1 - Math.exp(-step * 5);
      head.rotation.y += (yaw - head.rotation.y) * blend;
      head.rotation.x += (pitch - head.rotation.x) * blend;
      const phase = t % 11;
      const flip = mode === 'idle' && phase > 8 && phase < 9.5 ? Math.sin((phase - 8) / 1.5 * Math.PI) * 2.6 : 0;
      page.rotation.z += (flip - page.rotation.z) * (1 - Math.exp(-step * 12));
    },
  };
}
