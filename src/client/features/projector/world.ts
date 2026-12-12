import * as THREE from 'three';
import { PROJECTOR, PROJECTOR_USE } from '../../../shared/flow';
import { LOFT } from '../../../shared/layout';
import { mesh, roundedBox, toon } from '../../world/toon';
import type { Interactable } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';

// The projector screen: a screen pulled down from the meeting room's ceiling against its east wall, past
// the end of the table, with the projector hung from the ceiling over the table, facing it (PROJECTOR in
// shared/flow.ts). What is on the screen is put on by index.ts.

const INK = '#2b2d42';
/** The meeting room's ceiling: the underside of the loft's floor (see world/office/loft.ts). */
const CEILING = LOFT.y - 0.25;
/** The pulled-down screen, 16:9: its top a little under the roller case at the ceiling. */
export const SCREEN = { width: PROJECTOR.width, height: (PROJECTOR.width * 9) / 16, top: CEILING - 0.2 } as const;
/**
 * How far out from the screen the projector hangs (over the table's east end, past the light set in the
 * ceiling there: see world/office/meeting-room.ts), and how far under the ceiling its lens is.
 */
const HANG = { out: 2.5, drop: 0.42 } as const;

export interface Projector {
  group: THREE.Group;
  /** The screen's picture: index.ts puts what it shows on its material. */
  screen: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  interactable: Interactable;
  /** Lights the beam while a film is playing. */
  setBeam(on: boolean): void;
  update(t: number, dt: number): void;
}

export function buildProjector(): Projector {
  const group = new THREE.Group();
  const w = SCREEN.width;
  const h = SCREEN.height;
  const ink = toon(INK);
  const white = toon('#eef0f6');

  // The roller case across the top, held up to the ceiling by a bracket at each end.
  const caseY = CEILING - 0.1;
  group.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, w + 0.3, 14).rotateZ(Math.PI / 2), white, 0, caseY, 0.02));
  for (const sx of [-1, 1]) {
    group.add(mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 14).rotateZ(Math.PI / 2), ink, sx * (w / 2 + 0.17), caseY, 0.02, false));
    group.add(mesh(new THREE.BoxGeometry(0.05, CEILING - caseY, 0.05), ink, sx * (w / 2 + 0.05), (CEILING + caseY) / 2, 0.02, false));
  }
  // The cloth coming down out of it, black at its edges, with a weighted bar along the bottom and a pull cord.
  const bottom = SCREEN.top - h;
  const cloth = mesh(new THREE.PlaneGeometry(w + 0.12, caseY - bottom + 0.06), toon('#f4f4f2'), 0, (caseY + bottom - 0.06) / 2, 0.005, false);
  group.add(cloth);
  group.add(mesh(new THREE.PlaneGeometry(w + 0.12, 0.05), ink, 0, SCREEN.top + 0.03, 0.008, false));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: '#f4f4f2', toneMapped: false }));
  screen.position.set(0, bottom + h / 2, 0.012);
  group.add(screen);
  group.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, w + 0.16, 10).rotateZ(Math.PI / 2), ink, 0, bottom - 0.08, 0.01, false));
  group.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.22, 4), ink, 0, bottom - 0.2, 0.02, false));
  group.add(mesh(new THREE.SphereGeometry(0.022, 8, 6), ink, 0, bottom - 0.32, 0.02, false));

  // The projector, hung under the ceiling over the table on a rod, its lens toward the screen.
  const proj = new THREE.Group();
  const lensY = CEILING - HANG.drop;
  proj.position.set(0, lensY, HANG.out);
  proj.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, HANG.drop - 0.05, 8), ink, 0, (HANG.drop - 0.05) / 2 + 0.06, 0.05, false));
  proj.add(mesh(roundedBox(0.4, 0.06, 0.4, 0.02), ink, 0, HANG.drop - 0.02, 0.05, false));
  proj.add(mesh(roundedBox(0.46, 0.17, 0.34, 0.06), toon('#f4f1ea'), 0, 0, 0.05));
  proj.add(mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.1, 12).rotateX(Math.PI / 2), ink, 0, 0, -0.15, false));
  proj.add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 12).rotateX(Math.PI / 2), toon('#bde0fe', { emissive: '#7fd1ff' }), 0, 0, -0.21, false));
  group.add(proj);

  // The beam: a pyramid from the lens (a point) to the screen's rectangle.
  const beamMat = new THREE.MeshBasicMaterial({ color: '#cfe9ff', transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false });
  const beamGeo = new THREE.BufferGeometry();
  const from = new THREE.Vector3(0, lensY, HANG.out - 0.21);
  const cy = bottom + h / 2;
  const corners = [
    new THREE.Vector3(-w / 2, cy - h / 2, 0.02),
    new THREE.Vector3(w / 2, cy - h / 2, 0.02),
    new THREE.Vector3(w / 2, cy + h / 2, 0.02),
    new THREE.Vector3(-w / 2, cy + h / 2, 0.02),
  ];
  const verts: number[] = [];
  for (let i = 0; i < 4; i++) verts.push(...from.toArray(), ...corners[i].toArray(), ...corners[(i + 1) % 4].toArray());
  beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.visible = false;
  beam.renderOrder = 2;
  group.add(beam);

  group.position.set(PROJECTOR.x, 0, PROJECTOR.z);
  group.rotation.y = PROJECTOR.rotY;
  // You use it from in front, between the screen and the end of the table.
  const out = { x: Math.sin(PROJECTOR.rotY), z: Math.cos(PROJECTOR.rotY) };
  const interactable: Interactable = { kind: 'projector', x: PROJECTOR.x + out.x * PROJECTOR_USE, z: PROJECTOR.z + out.z * PROJECTOR_USE, radius: 2.4 };
  group.userData.interact = interactable;

  let playing = false;
  return {
    group,
    screen,
    interactable,
    setBeam(on) {
      playing = on;
      beam.visible = on;
    },
    update(t) {
      if (playing) beamMat.opacity = 0.05 + 0.015 * Math.sin(t * 3);
    },
  };
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The projector screen on the meeting room's east wall. Missing unless the projector is on (see shared/features.ts). */
    projector?: Projector;
  }
}

/** The projector screen, on the meeting room's east wall. */
export const projector: Fixture<'projector'> = (site) => {
  const built = buildProjector();
  // The screen, from the ceiling down to its pull cord: nothing else is hung on the wall there.
  const low = SCREEN.top - SCREEN.height - 0.35;
  site.wall('east', PROJECTOR.z, (CEILING + low) / 2, PROJECTOR.width + 0.5, CEILING - low);
  return { group: built.group, interactables: [built.interactable], update: (t, dt) => built.update(t, dt), handle: { projector: built } };
};
