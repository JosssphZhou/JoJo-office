import * as THREE from 'three';
import { toonUnique } from '../toon';

/** GLB parts are authored at the same pivots as PersonRig, without a second animation skeleton. */
export const KING_PARTS = ['crown', 'face', 'torso', 'collar', 'skirt', 'cape', 'sleeve_right', 'sleeve_left', 'scepter'] as const;
export type KingParts = Record<(typeof KING_PARTS)[number], THREE.Group>;
let pending: Promise<THREE.Group> | undefined;

/** No loader import, URL fetch or parse until a KingOutfit is actually constructed. */
export async function loadKingModel(): Promise<THREE.Group> {
  pending ??= import('three/examples/jsm/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(new URL('../../models/king-regalia.glb', import.meta.url).href);
    for (const name of KING_PARTS) if (!gltf.scene.getObjectByName(name)) throw new Error(`King model missing ${name}`);
    return gltf.scene;
  }).catch((error) => {
    pending = undefined; // A later dressing can retry; keep the current fallback intact.
    throw error;
  });
  return pending;
}

/**
 * Clone geometry for the cape's deformation; keep the cached template immutable across previews. `colors`
 * paints the materials by name (the suffix aside, see KingStyle.paint), and the cape gets its own, so it
 * can be painted another colour than the sleeves and the crown's cap that share its velvet.
 */
export function kingModelParts(source: THREE.Group, skin?: THREE.Material, hair?: THREE.Material, colors: Partial<Record<string, string>> = {}, shiny = true): KingParts {
  for (const name of KING_PARTS) if (!source.getObjectByName(name)) throw new Error(`King model missing ${name}`);
  const parts = {} as KingParts;
  const shared = new Map<THREE.Material, THREE.Material>();
  for (const name of KING_PARTS) {
    const materials = name === 'cape' ? new Map<THREE.Material, THREE.Material>() : shared;
    const original = source.getObjectByName(name)!;
    original.updateWorldMatrix(true, true);
    const pivot = new THREE.Vector3().setFromMatrixPosition(original.matrixWorld);
    const inverse = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
    const part = new THREE.Group();
    part.name = `king_${name}`;
    original.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const paint = (m: THREE.MeshStandardMaterial): THREE.Material => {
        if (m.name === 'Skin__no_outline' && skin) return skin;
        if (m.name === 'Hair__no_outline' && hair) return hair;
        let fresh = materials.get(m);
        if (!fresh) {
          const painted = colors[m.name.replace(/__no_outline$/, '')];
          const color = painted ?? m.color;
          // Phong supplies a direct-light highlight even when the office has no environment map; silver glints white.
          fresh = shiny && m.name.startsWith('Gold')
            ? new THREE.MeshPhongMaterial({ color, specular: painted ? new THREE.Color(painted).lerp(new THREE.Color('#fffaf0'), 0.6) : '#fff0bd', shininess: 65 })
            : toonUnique(color);
          fresh.name = m.name;
          fresh.userData.kingOwned = true;
          fresh.userData.outlineParameters = m.name.endsWith('__no_outline')
            ? { visible: false } : {};
          materials.set(m, fresh);
        }
        return fresh;
      };
      const transform = inverse.clone().multiply(o.matrixWorld);
      // Keep the portrait's morph deltas in their authored coordinates.
      const geometry = o.geometry.clone();
      if (name !== 'face') geometry.applyMatrix4(transform);
      const material = Array.isArray(o.material) ? o.material.map((m) => paint(m)) : paint(o.material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = o.name;
      if (name === 'face') mesh.applyMatrix4(transform);
      if (o.morphTargetDictionary) mesh.morphTargetDictionary = { ...o.morphTargetDictionary };
      if (o.morphTargetInfluences) mesh.morphTargetInfluences = [...o.morphTargetInfluences];
      // Shared skin/hair paint stays untouched; the exported detail marker belongs to this mesh.
      const sourcePaint = Array.isArray(o.material) ? o.material : [o.material];
      if (sourcePaint.every((m) => m.name.endsWith('__no_outline'))) mesh.userData.outline = false;
      mesh.castShadow = true;
      // Keep the portrait readable under the wide crown, like the office's painted faces.
      mesh.receiveShadow = name !== 'face';
      part.add(mesh);
    });
    parts[name] = part;
  }
  return parts;
}
