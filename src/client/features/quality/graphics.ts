import type * as THREE from 'three';
import { renderPolicy, RENDER_POLICY, TERMINAL_MODE } from '../../render-policy';
import type { Quality } from '../../graphics-quality';

export interface GraphicsStage {
  renderer: Pick<THREE.WebGLRenderer, 'shadowMap' | 'setPixelRatio'>;
  effect: { enabled: boolean };
  scene: THREE.Scene;
}

/** Release old GPU targets before changing shadow resolution or turning shadows off. */
export function applyQuality(stage: GraphicsStage, quality: Quality, dpr: number) {
  const policy = renderPolicy(TERMINAL_MODE, quality);
  Object.assign(RENDER_POLICY, policy);
  stage.renderer.setPixelRatio(Math.min(dpr, policy.pixelRatio));
  stage.effect.enabled = policy.outlines;
  const enabled = policy.shadowSize > 0;
  const changed = stage.renderer.shadowMap.enabled !== enabled;
  stage.renderer.shadowMap.enabled = enabled;
  stage.scene.traverse((object) => {
    const light = object as THREE.DirectionalLight;
    if (light.shadow) {
      const shadow = light.shadow;
      if (!enabled || shadow.mapSize.x !== policy.shadowSize || shadow.mapSize.y !== policy.shadowSize) {
        shadow.map?.dispose();
        shadow.map = null;
        shadow.mapPass?.dispose();
        shadow.mapPass = null;
        shadow.mapSize.set(policy.shadowSize || 1, policy.shadowSize || 1);
        shadow.needsUpdate = true;
      }
    }
    const mesh = object as THREE.Mesh;
    if (changed && mesh.material) {
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.needsUpdate = true;
    }
  });
  stage.renderer.shadowMap.needsUpdate = true;
}
