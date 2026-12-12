import * as THREE from 'three';
import type { Person } from '../../world/character';
import { mesh, roundedBox, toon, toonUnique } from '../../world/toon';

/** The escort only needs these four operations; it does not own the guard's appearance. */
export type SecurityPerson = Pick<Person, 'root' | 'reach' | 'holdOn' | 'update'> & { bow?(angle: number, greeting?: boolean): void };
let pending: Promise<THREE.Group> | undefined;
const PARTS = ['body', 'head', ...['left', 'right'].flatMap(s => ['leg_', 'upper_', 'fore_', 'palm_', 'fist_'].map(p => p + s))];

function load(): Promise<THREE.Group> {
  pending ??= import('three/examples/jsm/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const url = new URL('../../models/guard-generic.glb', import.meta.url);
    const { scene } = await new GLTFLoader().loadAsync(url.href);
    for (const name of PARTS) if (!scene.getObjectByName(name)) throw new Error(`Security model missing ${name}`);
    const paints = new Map<THREE.Material, THREE.Material>();
    scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const paint = (m: THREE.MeshStandardMaterial) => {
        let p = paints.get(m);
        if (!p) {
          p = toonUnique(m.color);
          p.vertexColors = m.vertexColors;
          p.name = m.name;
          p.userData.outlineParameters = { visible: false };
          paints.set(m, p);
        }
        return p;
      };
      o.material = Array.isArray(o.material) ? o.material.map(paint) : paint(o.material);
      o.castShadow = true;
    });
    return scene;
  }).catch(error => { pending = undefined; throw error; });
  return pending;
}

/** Blender pieces keep their authored pivot; each arm is posed from shoulder, elbow and wrist. */
export function createSecurityGuard(): SecurityPerson {
  const root = new THREE.Group();
  root.name = 'security-guard';
  const body = new THREE.Group();
  root.add(body);
  const parts = new Map<string, THREE.Object3D>();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const pivot = (name: string, position: THREE.Vector3) => {
    const g = new THREE.Group(); g.name = name; g.position.copy(position);
    body.add(g); parts.set(name, g); return g;
  };
  pivot('body', v(0, 0, 0));
  pivot('head', v(0, 1.39, 0));
  for (const [side, s] of [['right', -1], ['left', 1]] as const) {
    pivot('leg_' + side, v(s * .139, .565, 0));
    pivot('upper_' + side, v(s * .326, 1.024, 0));
    pivot('fore_' + side, v(s * .326, .754, 0));
    pivot('palm_' + side, v(s * .326, .505, 0));
    pivot('fist_' + side, v(s * .326, .505, 0));
  }
  // Bend at the waist, leaving both feet planted. Arms, torso and head share this pivot.
  const waist = new THREE.Group();
  waist.name = 'guard-waist'; waist.position.y = .62; body.add(waist);
  for (const [name, part] of parts) if (!name.startsWith('leg_')) {
    body.remove(part); part.position.y -= .62; waist.add(part);
  }
  // A visible generic silhouette while downloading, also retained if the model request fails.
  const skin = toon('#9d6950');
  parts.get('body')!.add(mesh(roundedBox(.51, .4, .34, .07), toon('#f5f2e9'), 0, .81, 0));
  parts.get('head')!.add(mesh(new THREE.SphereGeometry(.33, 16, 12), skin));
  for (const side of ['left', 'right']) {
    for (const name of ['upper_', 'fore_']) parts.get(name + side)!.add(mesh(new THREE.CapsuleGeometry(.10, .16, 4, 12), skin, 0, -.12, 0));
    parts.get('leg_' + side)!.add(mesh(new THREE.CapsuleGeometry(.10, .28, 4, 12), toon('#353841'), 0, -.23, 0));
  }
  root.userData.look = 'generic';
  load().then(source => {
    const scene = source.clone(true);
    for (const name of PARTS) {
      const target = parts.get(name)!;
      target.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      target.clear();
      target.add(...[...scene.getObjectByName(name)!.children]);
    }
    root.userData.loaded = true;
  }).catch(() => { root.userData.loaded = false; });

  const down = v(0, -1, 0);
  const direction = v(0, 0, 0);
  const rotation = new THREE.Quaternion();
  let bow = 0;
  let greeting = false;
  let warning = 0;
  let holding = false;
  let time = 0;
  let walk = 0;
  // Local metres. The tank front reaches z=.19; thick forearms need their own clearance beyond it.
  function arm(side: string, elbow: THREE.Vector3, wrist: THREE.Vector3, open: boolean, handX: number, handZ: number, blend: number) {
    const upper = parts.get('upper_' + side)!;
    const fore = parts.get('fore_' + side)!;
    fore.position.lerp(elbow.clone().addScaledVector(v(0, 1, 0), -.62), blend);
    const hand = parts.get('fist_' + side)!;
    hand.position.lerp(wrist.clone().addScaledVector(v(0, 1, 0), -.62), blend);
    // Solve both bones from the same interpolated joints. Independently blending rotations and
    // lengths leaves gaps (or drives an elbow through the torso) while changing poses.
    direction.subVectors(fore.position, upper.position);
    upper.scale.y = direction.length() / .270;
    rotation.setFromUnitVectors(down, direction.normalize());
    upper.quaternion.copy(rotation);
    direction.subVectors(hand.position, fore.position);
    fore.scale.y = direction.length() / .249;
    rotation.setFromUnitVectors(down, direction.normalize());
    fore.quaternion.copy(rotation);
    parts.get('palm_' + side)!.position.copy(hand.position);
    for (const kind of ['palm_', 'fist_']) {
      const hand = parts.get(kind + side)!;
      rotation.setFromEuler(new THREE.Euler(handX, 0, handZ));
      hand.quaternion.slerp(rotation, blend);
      hand.visible = kind === (open ? 'palm_' : 'fist_');
    }
  }
  const person: SecurityPerson = {
    root,
    bow(angle, active = false) { bow = angle; greeting = active; waist.rotation.x = angle; if (active || angle) warning = 0; },
    reach() { warning = 2.5; },
    holdOn(on) { holding = on; warning = 0; },
    update(dt, _t, moving, _working, pace = 1) {
      const step = Math.min(.1, Math.max(0, dt));
      time += step;
      warning = Math.max(0, warning - step);
      if (moving) walk += step * 9 * pace;
      const blend = 1 - Math.exp(-step * 14);
      const flex = !greeting && !bow && !moving && !holding && !warning && time % 17 > 13 && time % 17 < 15.4;
      root.userData.bowAngle = bow;
      root.userData.pose = bow ? 'bow' : holding ? 'escort' : warning ? 'stop' : moving ? 'walk' : flex ? 'flex' : 'stand';
      parts.get('head')!.rotation.x = bow * .25;
      body.position.y = greeting ? 0 : moving ? Math.abs(Math.sin(walk)) * .025 : Math.sin(time * 1.7) * .006;
      for (const [side, s] of [['right', -1], ['left', 1]] as const) {
        const leg = parts.get('leg_' + side)!;
        leg.rotation.x += ((moving ? Math.sin(walk) * .42 * s : 0) - leg.rotation.x) * blend;
        let elbow = v(s * .40, .80, s < 0 ? .27 : .32);
        let wrist = v(-s * .18, s < 0 ? .92 : .75, s < 0 ? .41 : .59);
        let open = false, handX = 0, handZ = -s * Math.PI / 2;
        if (!greeting && holding && s < 0) {
          elbow = v(-.40, 1.025, .30); wrist = v(-.21, 1.015, .62);
          open = true; handX = Math.PI / 2; handZ = 0;
        } else if (!greeting && warning && s < 0) {
          elbow = v(-.49, 1.07, .24); wrist = v(-.49, 1.35, .29);
          open = true; handZ = 0;
        } else if (flex) {
          elbow = v(s * .58, 1.02, .10); wrist = v(s * .60, 1.31, .11);
          handZ = -s * .2;
        } else if (greeting || bow || moving || holding || warning) {
          const swing = moving ? Math.sin(walk) * .11 * -s : 0;
          // Keep the lowered arm slightly forward so unfolding never sweeps through the belly.
          elbow = v(s * .44, .76, swing + .22); wrist = v(s * .44, .51, swing * 1.6 + .26);
          handZ = Math.PI;
        } else {
          // Rest the open upper hand on the opposite biceps; tuck the lower fist under its elbow.
          // Both forearms stay beyond the tank front, separated vertically at the crossing.
          elbow = s < 0 ? v(-.34, .94, .28) : v(.34, .81, .295);
          wrist = s < 0 ? v(.26, 1.13, .265) : v(-.31, .89, .26);
          open = s < 0;
          handZ = s * Math.PI / 2;
        }
        arm(side, elbow, wrist, open, handX, handZ, blend);
      }
    },
  };
  // Pose the pivots before the async asset arrives, so it never flashes a modelling pose.
  for (let i = 0; i < 15; i++) person.update(.1, 0, false, false);
  return person;
}
