import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { WARDROBE_MIRROR } from '../../../shared/wardrobe-room';
import type { PersonRig } from '../../world/character/rig';

// The booth's full-length mirror: three.js's Reflector, 512 pixels across. It draws what it reflects only
// when told to (see draw), never on its own while the office is drawn: there, in first person, your own
// head and arms are hidden so the camera isn't inside them (world/character/person-first.ts), and the
// mirror would show you without them. So it's drawn just before the office is, with your body as it is.

/** How many pixels across what it reflects is drawn (and so many down, for its shape). */
const ACROSS = 512;

export interface Mirror {
  /** The mirror, facing into the room (+x): what it reflects while it's drawn, a plain pane of glass while not. */
  readonly group: THREE.Group;
  /** What E is about, aiming at the mirror (its `userData.interact`). */
  readonly mesh: THREE.Mesh;
  /** Whether it reflects (and is drawn each frame, see draw): only while anyone could see themselves in it. */
  show(on: boolean): void;
  /**
   * Draws what it reflects for `camera` now. `firstPerson`: your body is stood back and slimmed for
   * the first-person view (see FirstPersonBody), and is put as it really is for this.
   */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, rig: PersonRig, firstPerson: boolean): void;
  /** How many times it has been drawn (for checks from the console). */
  readonly drawn: number;
}

export function buildMirror(): Mirror {
  const { x, z, width, y0, y1 } = WARDROBE_MIRROR;
  const height = y1 - y0;
  const glass = new Reflector(new THREE.PlaneGeometry(width, height), {
    textureWidth: ACROSS,
    textureHeight: Math.round((ACROSS * height) / width),
    // A touch cooler and darker than what it shows, as a mirror is.
    color: 0x7a8288,
    clipBias: 0.003,
  });
  // Just off the wall, behind the front of its frame.
  glass.position.set(x + 0.012, (y0 + y1) / 2, z);
  glass.rotation.y = Math.PI / 2;
  glass.name = 'wardrobe-mirror';
  (glass.material as THREE.Material).userData.outlineParameters = { visible: false };
  // Only ever drawn from draw() below: inside the office's own drawing it does nothing.
  const reflect = glass.onBeforeRender;
  glass.onBeforeRender = () => {};
  // Not reflecting: a pane of pale glass with a glint across it, as the office's windows are drawn.
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: '#c9dbe2' }));
  pane.position.copy(glass.position);
  pane.rotation.y = Math.PI / 2;
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(0.16, height * 0.7), new THREE.MeshBasicMaterial({ color: '#eef7fa' }));
  glint.position.set(0.001, 0.08, -0.12);
  glint.rotation.z = -0.5;
  pane.add(glint);
  const group = new THREE.Group();
  group.add(glass, pane);
  glass.visible = false;
  let drawn = 0;
  return {
    group,
    mesh: glass,
    show(on) {
      glass.visible = on;
      pane.visible = !on;
    },
    get drawn() {
      return drawn;
    },
    draw(renderer, scene, camera, rig, firstPerson) {
      const { body, torso, legL, legR } = rig;
      const was = { bx: body.position.x, bz: body.position.z, sx: torso.scale.x, sz: torso.scale.z, l: legL.position.z, r: legR.position.z };
      if (firstPerson) {
        body.position.x = body.position.z = 0;
        torso.scale.x = torso.scale.z = 1;
        legL.position.z = legR.position.z = 0;
      }
      camera.updateMatrixWorld();
      glass.updateWorldMatrix(true, false);
      reflect.call(glass, renderer, scene, camera, glass.geometry, glass.material as THREE.Material, null as never);
      drawn++;
      if (firstPerson) {
        body.position.x = was.bx;
        body.position.z = was.bz;
        torso.scale.x = was.sx;
        torso.scale.z = was.sz;
        legL.position.z = was.l;
        legR.position.z = was.r;
      }
    },
  };
}
