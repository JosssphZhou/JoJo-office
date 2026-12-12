import * as THREE from 'three';
import { OFFLINE_ROBOT, ROBOT, type RobotState } from '../../../shared/robot';
import { loadModel, model, paintModel, palette } from '../../world/models';
import { mesh, roundedBox, toon, toonUnique } from '../../world/toon';
import type { Collider, Interactable } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';

export interface RobotView {
  group: THREE.Group;
  collider: Collider;
  it: Interactable;
  ready: Promise<void>;
  apply(state: RobotState): void;
}
declare module '../../world/types' {
  interface OfficeHandles { robot?: RobotView }
}

/** The desk in the office's wood, as the reception desk is: its top and sides, and its drawer handles. */
const DESK_COLORS = { wood: '#c98b5a', metal: '#8a5a3b' };

/**
 * The desk: Kenney's desk, the reception desk's model (features/reception), turned so its long side runs along
 * z and sized to the desk's box, its drawers toward the room. A plain wooden block when it couldn't load.
 */
function desk(): THREE.Object3D {
  const loaded = model('reception-desk');
  if (!loaded) return mesh(roundedBox(ROBOT.width, ROBOT.deskY, ROBOT.depth, .04), toon(DESK_COLORS.wood), 0, ROBOT.deskY / 2, 0);
  const prop = loaded.scene;
  const bounds = new THREE.Box3().setFromObject(prop);
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  prop.position.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z));
  const root = new THREE.Group();
  root.add(prop);
  // The model's long side is its x, which the turn puts along z.
  root.scale.set(ROBOT.depth / size.x, ROBOT.deskY / size.y, ROBOT.width / size.z);
  root.rotation.y = Math.PI / 2;
  paintModel(root, palette(DESK_COLORS));
  return root;
}

/** The robot on its desk by the west wall's north window, north of the machine room, facing into the room. */
export const robot: Fixture<'robot'> = () => {
  const group = new THREE.Group();
  group.position.set(ROBOT.x, 0, ROBOT.z);
  group.add(desk());
  const it: Interactable = { kind: 'robot', x: ROBOT.x + Math.sin(ROBOT.rotY) * .8, z: ROBOT.z + Math.cos(ROBOT.rotY) * .8, radius: 2.4 };
  group.userData.interact = it;
  const collider: Collider = { minX: ROBOT.x - ROBOT.width/2, maxX: ROBOT.x + ROBOT.width/2, minZ: ROBOT.z - ROBOT.depth/2, maxZ: ROBOT.z + ROBOT.depth/2, top: ROBOT.deskY };
  let state: RobotState = OFFLINE_ROBOT;
  let head: THREE.Object3D | undefined;
  const eyes = toonUnique('#7a8792');
  const paint = palette({ RobotShell: '#fff3dc', RobotInk: '#253447', RobotScreen: '#101d2b', RobotServo: '#547897', RobotMetal: '#bdc8d0', RobotAccent: '#ef9862' });
  const apply = (s: RobotState) => {
    state = s;
    const online = s.gateway && s.device.connected;
    // Fold forward over the servo when the physical robot is asleep/offline.
    if (head) head.rotation.x = online ? 0 : 1.13;
    eyes.color.set(!online ? '#7a8792' : s.audio.tts_active ? '#ffd166' : s.wake_gate.state === 'listening' || s.wake_gate.state === 'awake' ? '#74dccc' : '#b3e78b');
    eyes.emissive.copy(eyes.color);
    eyes.emissiveIntensity = online ? .3 : 0;
  };
  const ready = loadModel('robot-cores3').then(loaded => {
    loaded.scene.position.y = ROBOT.deskY;
    // Built facing +z: turned the way it faces on its desk.
    loaded.scene.rotation.y = ROBOT.rotY;
    loaded.scene.traverse(o => {
      if (o instanceof THREE.Mesh) {
        const materials = Array.isArray(o.material) ? o.material : [o.material];
        const painted = materials.map(m => m.name === 'RobotEye' ? eyes : paint(m.name));
        o.material = Array.isArray(o.material) ? painted : painted[0];
        o.castShadow = true;
      }
    });
    head = loaded.scene.getObjectByName('robot_head');
    group.add(loaded.scene);
    apply(state);
  }).catch(() => { /* Keep the desk available if a model download fails. */ });
  return { group, colliders: [collider], handle: { robot: { group, collider, it, ready, apply } } };
};
