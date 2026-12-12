import * as THREE from 'three';
import { model, paintModel, palette } from '../models';
import type { Fixture } from '../office/fixture';
import { PROP_SPOTS } from './layout';

const COLORS = {
  wood: '#c98b5a', woodDark: '#8a5a3b', plant: '#52a878',
  metal: '#d5dedb', metalMedium: '#4c6264', lamp: '#ffe0a1',
  carpet: '#8ecac3', carpetDarker: '#ba6251', carpetWhite: '#fff3dc',
  glass: '#a9d6d0', _defaultMat: '#fff3dc',
};

/** Optional, static scenery. Loaded through the model registry and built through the fixture list. */
export const officeProps: Fixture = () => {
  const group = new THREE.Group();
  group.name = 'office-props';
  const colliders: THREE.Box3[] = [];
  for (const spot of PROP_SPOTS) {
    if (spot.support && !model(spot.support)) continue;
    const loaded = model(spot.model);
    if (!loaded) continue;
    const prop = loaded.scene;
    const bounds = new THREE.Box3().setFromObject(prop);
    const size = bounds.getSize(new THREE.Vector3());
    if (bounds.isEmpty() || size.y <= 0) continue;
    // The source models have different origins and units. Preserve their proportions.
    const scale = spot.height / size.y;
    const centre = bounds.getCenter(new THREE.Vector3());
    const root = new THREE.Group();
    root.name = spot.model;
    prop.position.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z));
    root.add(prop);
    root.scale.setScalar(scale);
    root.rotation.y = spot.yaw ?? 0;
    root.position.set(spot.x, spot.y, spot.z);
    const colors = { ...COLORS };
    if (spot.accent) {
      if (spot.model === 'prop-rugRound') {
        colors.carpet = spot.accent;
        colors.carpetDarker = '#639e98';
      } else colors.wood = spot.accent;
    }
    paintModel(root, palette(colors), spot.model !== 'prop-rugRound');
    group.add(root);
    if (spot.solid) colliders.push(new THREE.Box3().setFromObject(root));
  }
  return {
    group,
    colliders: colliders.map((b) => ({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, top: b.max.y })),
  };
};
