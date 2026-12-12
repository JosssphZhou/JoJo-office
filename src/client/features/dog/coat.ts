import type * as THREE from 'three';
import { DOG_COATS, DOG_COAT_GLOW } from '../../../shared/dog';
import { toonUnique } from '../../world/toon';

const gradients = new WeakMap<THREE.MeshToonMaterial, THREE.MeshToonMaterial>();

/** The long coat stores actual red/white RGB in COLOR_0. Remap that blend to the
 * selected coat without changing shared geometry or any other breed's materials. */
export function longCoat(base: THREE.MeshToonMaterial, light: THREE.MeshToonMaterial, ear: boolean): THREE.MeshToonMaterial {
  const cached = gradients.get(base);
  if (cached) return cached;
  const mat = toonUnique('#ffffff');
  mat.vertexColors = true;
  const original = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    original.call(mat, shader, renderer);
    Object.assign(shader.uniforms, {
      longCoatBase: { value: base.color }, longCoatLight: { value: light.color },
      longCoatGlow: { value: base.emissive }, longCoatLightGlow: { value: light.emissive },
    });
    shader.fragmentShader = `uniform vec3 longCoatBase, longCoatLight, longCoatGlow, longCoatLightGlow;\n${shader.fragmentShader}`;
    // Blue separates orange-red from ivory. Constants are the exported linear RGB.
    const low = ear ? '0.02315337' : '0.02842604';
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      float longWhite = clamp((vColor.b - ${low}) / (0.88792312 - ${low}), 0.0, 1.0);
      diffuseColor.rgb *= mix(longCoatBase, longCoatLight, longWhite);
    `).replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      totalEmissiveRadiance += mix(longCoatGlow, longCoatLightGlow, longWhite);
    `);
  };
  mat.customProgramCacheKey = () => `dog-long-coat-${ear ? 'ear' : 'fur'}-v1`;
  gradients.set(base, mat);
  return mat;
}

/** Paints the dog's three coat materials (see Dog's coatMats) in coat `n`, the white one glowing a little so it stays white at dusk. */
export function paintCoat(mats: readonly THREE.MeshToonMaterial[], n: number) {
  const coat = n % DOG_COATS.length;
  DOG_COATS[coat].forEach((c, i) => {
    mats[i].color.set(c);
    mats[i].emissive.set(c).multiplyScalar(DOG_COAT_GLOW[coat] ?? 0);
  });
}

/** Private coats are breed-bound; public coat settings never recolor the companions. */
export function privateCoat(mats: readonly THREE.MeshToonMaterial[], breed: string) {
  const colors = breed === 'golden' ? ['#d69a43', '#f4cc7c', '#b97b30']
    : breed === 'mameshiba' ? ['#20232b', '#d6ae76', '#161922'] : undefined;
  colors?.forEach((c, i) => { mats[i].color.set(c); mats[i].emissive.set(c).multiplyScalar(.08); });
}
