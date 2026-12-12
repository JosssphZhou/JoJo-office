import * as THREE from 'three';
import { BOOTH_NORTH, BOOTH_SOUTH, WARDROBE_BOOTH, WARDROBE_BOXES, WARDROBE_FURNITURE, WARDROBE_MIRROR, WARDROBE_STAND } from '../../../shared/wardrobe-room';
import { tr } from '../../i18n';
import { model, paintModel, palette, type ModelName } from '../../world/models';
import type { Fixture } from '../../world/office/fixture';
import { mergeByColor, mesh, textPlane, toon } from '../../world/toon';
import type { Collider, Interactable } from '../../world/types';
import { Curtain } from './curtain';
import { buildMirror, type Mirror } from './mirror';

// The lobby's dressing corner against the west wall (shared/wardrobe-room.ts has where everything is). The
// fitting booth: two wooden panels out from the wall with a post at the front of each, a beam across their
// tops with 「更衣室」 on a wooden sign over the curtain, the curtain on a brass rail across the front, and
// the full-length mirror on the wall at its back. North of it a Kenney wardrobe, outside its south-east
// post the coat rack (a cape and a top hat on it), and a round rug in front of the wardrobe. What doesn't
// move is merged into a few meshes by color; the curtain and the mirror are their own. It casts no light of
// its own. Built on every floor and shown only where it stands (see index.ts).

const WOOD = '#c98b5a';
const WOOD_DARK = '#8a5a3b';
const BRASS = '#d9a441';

export interface WardrobeRoom {
  /** All of it: hidden on every floor but the one it stands on. */
  group: THREE.Group;
  /** What you bump into in it: added to the floor's while it stands there. */
  colliders: Collider[];
  /** E at the mirror, or standing in or in front of the booth. Off where it doesn't stand. */
  interactable: Interactable;
  curtain: Curtain;
  mirror: Mirror;
}

/** A box from (x0, y0, z0) to (x1, y1, z1). */
function slab(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.Material): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

/**
 * One of the Kenney models, painted, as big as fits in `w` across, `d` deep and `h` high (keeping its
 * proportions), standing on the floor with its middle at (x, z) turned `yaw`. Null if it didn't load.
 */
function prop(name: ModelName, colors: Record<string, string>, fit: { w: number; d: number; h: number }, x: number, z: number, yaw = 0): THREE.Object3D | null {
  const loaded = model(name);
  if (!loaded) return null;
  const inner = loaded.scene;
  const bounds = new THREE.Box3().setFromObject(inner);
  const size = bounds.getSize(new THREE.Vector3());
  if (bounds.isEmpty() || size.y <= 0) return null;
  const centre = bounds.getCenter(new THREE.Vector3());
  inner.position.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z));
  const root = new THREE.Group();
  root.add(inner);
  root.scale.setScalar(Math.min(fit.h / size.y, fit.w / size.x, fit.d / size.z));
  root.rotation.y = yaw;
  root.position.set(x, 0, z);
  paintModel(root, palette(colors));
  return root;
}

/** The booth: its panels with a cap along each, the posts, the beam and the sign on it, the curtain's rail, and the mirror's frame. */
function booth(decor: THREE.Group): THREE.Mesh {
  const b = WARDROBE_BOOTH;
  const wood = toon(WOOD);
  const dark = toon(WOOD_DARK);
  const front = b.frontX + b.post / 2;
  for (const [z0, z1] of [[b.panelZ, BOOTH_NORTH], [BOOTH_SOUTH, b.maxZ]]) {
    decor.add(slab(b.minX, front, 0, b.height, z0, z1, wood));
    decor.add(slab(b.minX, front + 0.02, b.height, b.height + 0.04, z0 - 0.02, z1 + 0.02, dark));
  }
  // A post at the front of each panel, a little proud of it, and the beam across their tops.
  for (const z of [(b.panelZ + BOOTH_NORTH) / 2, (BOOTH_SOUTH + b.maxZ) / 2]) decor.add(slab(b.frontX - b.post / 2, front + 0.01, 0, b.height, z - b.post / 2 - 0.005, z + b.post / 2 + 0.005, dark));
  const beam = { y0: b.height - 0.06, y1: b.height + 0.04 };
  decor.add(slab(b.frontX - b.post / 2, front + 0.02, beam.y0, beam.y1, b.panelZ - 0.02, b.maxZ + 0.02, dark));
  const rail = mesh(new THREE.CylinderGeometry(0.018, 0.018, BOOTH_SOUTH - BOOTH_NORTH, 10), toon(BRASS), b.frontX, b.rail, (BOOTH_NORTH + BOOTH_SOUTH) / 2);
  rail.rotation.x = Math.PI / 2;
  decor.add(rail);
  // The sign over the curtain, standing on the beam: a board, and the corner's name on its floor side.
  const board = { w: b.maxZ - b.panelZ - 0.06, h: 0.32, d: 0.05 };
  const mid = (b.panelZ + b.maxZ) / 2;
  const y = beam.y1 + board.h / 2 - 0.02;
  const x = front + 0.02 - board.d / 2;
  decor.add(slab(x - board.d / 2, x + board.d / 2, y - board.h / 2, y + board.h / 2, mid - board.w / 2, mid + board.w / 2, dark));
  const sign = textPlane(tr('Dressing room'), { bg: WOOD_DARK, color: '#fff6e0', size: 56, border: '#f2cf91' });
  const { width, height } = sign.geometry.parameters;
  sign.scale.setScalar(Math.min((board.w - 0.08) / width, (board.h - 0.04) / height));
  sign.position.set(x + board.d / 2 + 0.004, y, mid);
  sign.rotation.y = Math.PI / 2;
  // The mirror's frame: a dark wooden border standing proud of the wall, a brass crest on top.
  const m = WARDROBE_MIRROR;
  const bar = 0.06;
  const out = 0.045;
  const [z0, z1] = [m.z - m.width / 2, m.z + m.width / 2];
  decor.add(slab(m.x, m.x + out, m.y0 - bar, m.y0, z0 - bar, z1 + bar, dark));
  decor.add(slab(m.x, m.x + out, m.y1, m.y1 + bar, z0 - bar, z1 + bar, dark));
  for (const z of [z0 - bar / 2, z1 + bar / 2]) decor.add(slab(m.x, m.x + out, m.y0, m.y1, z - bar / 2, z + bar / 2, dark));
  const crest = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.035, 20, 1, false, 0, Math.PI), toon(BRASS), m.x + out / 2, m.y1 + bar, m.z);
  crest.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  decor.add(crest);
  return sign;
}

/** The wardrobe north of the booth, the coat rack outside it, and the rug. */
function furniture(decor: THREE.Group) {
  const { wardrobe: w, coatRack: c, rug: g } = WARDROBE_FURNITURE;
  // Its doors face the floor: the model's front (+z) turned to +x.
  const it = prop('prop-bookcaseClosedDoors', { wood: WOOD, metal: BRASS }, { w: w.width, d: w.depth, h: w.height }, w.x, w.z, Math.PI / 2);
  if (it) {
    // Its doors a shade darker than its body, their handles still brass.
    const body = toon(WOOD);
    it.traverse((o) => {
      const m = o as THREE.Mesh;
      let door = false;
      for (let p: THREE.Object3D | null = o; p && p !== it; p = p.parent) door ||= /door/i.test(p.name);
      if (m.isMesh && door && m.material === body) m.material = toon('#a86b40');
    });
    decor.add(it);
  }
  // The coat rack, a cape hung from a hook below its top on the floor's side and a top hat on the top.
  const rack = prop('prop-coatRackStanding', { wood: WOOD_DARK }, { w: c.size, d: c.size, h: c.height }, c.x, c.z);
  if (rack) {
    decor.add(rack);
    const top = new THREE.Box3().setFromObject(rack).max.y;
    const cape = mesh(new THREE.ConeGeometry(0.17, 0.62, 14, 1, true), toon('#7b1e3a'), c.x + 0.1, top - 0.42, c.z + 0.04);
    cape.rotation.x = -0.1;
    decor.add(cape);
    decor.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.015, 18), toon('#1d1d1d'), c.x, top - 0.01, c.z));
    decor.add(mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.16, 18), toon('#1d1d1d'), c.x, top + 0.075, c.z));
  }
  const rug = prop('prop-rugRound', { carpet: '#c2577a', carpetDarker: '#93405d' }, { w: g.radius * 2, d: g.radius * 2, h: 1 }, g.x, g.z);
  if (rug) {
    rug.position.y = 0.012;
    rug.traverse((o) => ((o as THREE.Mesh).castShadow = false));
    decor.add(rug);
  }
}

export function buildWardrobeRoom(): WardrobeRoom {
  const group = new THREE.Group();
  group.name = 'wardrobe-room';
  const decor = new THREE.Group();
  const sign = booth(decor);
  furniture(decor);
  // What never moves, a few meshes by color.
  group.add(mergeByColor(decor), sign);
  // The boxes made here are merged now; the Kenney models' geometry (a level down) is shared with every copy, and stays.
  for (const o of decor.children) if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
  const curtain = new Curtain();
  group.add(curtain.group);
  const mirror = buildMirror();
  group.add(mirror.group);
  // Standing anywhere from the booth out across the floor in front of it (third person); aiming at the mirror is what counts in first.
  const interactable: Interactable = { kind: 'wardrobe', x: WARDROBE_BOOTH.frontX, z: WARDROBE_STAND[1], radius: 1.6, off: true };
  mirror.mesh.userData.interact = interactable;
  group.visible = false;
  const colliders: Collider[] = WARDROBE_BOXES.map(({ minX, maxX, minZ, maxZ, top }) => ({ minX, maxX, minZ, maxZ, top }));
  return { group, colliders, interactable, curtain, mirror };
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The lobby's dressing corner: there in the lobby only, while no long table is set out (see features/wardrobe). */
    wardrobe: WardrobeRoom;
  }
}

/** The dressing corner, against the west wall: built on every floor, shown only in the lobby (see index.ts). */
export const wardrobeRoom: Fixture<'wardrobe'> = (site) => {
  const room = buildWardrobeRoom();
  // The mirror and its frame on the building's wall: no picture is hung over them.
  const m = WARDROBE_MIRROR;
  site.wall('west', m.z, (m.y0 + m.y1) / 2, m.width + 0.2, m.y1 - m.y0 + 0.2);
  return { group: room.group, interactables: [room.interactable], handle: { wardrobe: room } };
};
