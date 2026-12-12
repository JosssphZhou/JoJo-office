import * as THREE from 'three';
import { model, paintModel, palette, type ModelName } from '../../world/models';

// Kenney's Furniture Kit (CC0; models/kenney/License.txt) cut to the boss's desk: the pieces are small
// flat-coloured low-poly props, so each is stretched to the size it should have here and painted with the
// office's own toon materials, by the names the kit gives its materials.

/** What each material name of the kit is painted. */
const COLORS: Record<string, string> = {
  wood: '#a8754a',
  woodDark: '#6b4423',
  metal: '#adb5bd',
  metalMedium: '#3d405b',
  metalDark: '#2b2d42',
  carpet: '#b5303f',
  carpetDarker: '#8e2432',
  carpetWhite: '#fffaf0',
  carpetBlue: '#4361ee',
  plant: '#5fb760',
  lamp: '#ffe9a8',
  _defaultMat: '#fffaf0',
};

export interface Fit {
  /** Target size in meters; a side left out follows the others, so the piece keeps its shape. */
  w?: number;
  h?: number;
  d?: number;
  /** Paints, over COLORS. */
  colors?: Record<string, string>;
}

/**
 * A copy of the kit's `name` stretched to `fit`, standing on y = 0 with its middle at x = z = 0, or null if it
 * didn't load. The kit's pieces have their corner at the origin, so they're moved to the middle here.
 */
export function fitted(name: ModelName, fit: Fit): THREE.Group | null {
  const m = model(name);
  if (!m) return null;
  paintModel(m.scene, palette({ ...COLORS, ...fit.colors }));
  const box = new THREE.Box3().setFromObject(m.scene);
  const size = box.getSize(new THREE.Vector3());
  const sx = fit.w ? fit.w / size.x : undefined;
  const sy = fit.h ? fit.h / size.y : undefined;
  const sz = fit.d ? fit.d / size.z : undefined;
  const any = sx ?? sy ?? sz ?? 1;
  m.scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  const g = new THREE.Group();
  g.add(m.scene);
  g.scale.set(sx ?? any, sy ?? any, sz ?? any);
  return g;
}
