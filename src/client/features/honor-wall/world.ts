import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HONOR_STAND, HONOR_WALL, HONOR_WEEKS, type HonorWall } from '../../../shared/honor-wall';
import { model } from '../../world/models';
import { mergeByColor, mesh, toon, toonUnique } from '../../world/toon';
import { SCENE } from '../../world/scene-text';
import { PALETTE } from '../../world/office/materials';
import type { Interactable } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';
import { FACE_PX, PLACES, paintFace, slots } from './paint';

// The lobby's honor wall (shared/honor-wall.ts) on the east wall's north end: a dark board the size of the wall with
// its face painted on a canvas (paint.ts), a wooden shelf across it with a trophy on it for each week someone topped,
// and a frame round each milestone plaque, gold once the building has got there and dark copper till then. Built
// facing +z with its back on z = 0, then turned to face into the room (-x); across the wall is +x here, north to
// south. Shown in the lobby only (index.ts).

/** How thick the board is, and how far the plaques' frames stand out from its face. */
const BOARD_D = 0.04;
const FRAME = { width: 0.035, out: 0.025 };
/** The shelf: how thick, how deep. A trophy stands in the middle of it, `TROPHY_H` tall. */
const SHELF = { thick: 0.04, deep: 0.2 };
const TROPHY_H = 0.42;
/** Where the shelf's brackets are, across the wall: in the gaps between the first two plates and the last two. */
const BRACKETS = [(PLACES.trophies[0] + PLACES.trophies[1]) / 2, (PLACES.trophies[2] + PLACES.trophies[3]) / 2];
/** A plaque's frame lit (and how much it glows) and dark. */
const FRAME_LIT = { color: '#f2c14e', glow: 0.22 };
const FRAME_DARK = '#6b4a35';
/** How long a plaque flashes when the building has just got to it (s). */
const FLASH_S = 1.6;

export interface HonorWallModel {
  group: THREE.Group;
  /** Walk up and press E. Put away (`off`) on the floors it doesn't hang on. */
  interactable: Interactable;
  /** Paints what the wall shows and stands a trophy for each week someone topped (null: nothing yet, an empty wall). */
  show(wall: HonorWall | null): void;
  /** Lights plaque `i` up for a moment: the building has just got there. */
  flash(i: number): void;
  update(t: number, dt: number): void;
}

/** Across the wall (m from its north end) to x in the wall's own frame (0 at its middle). */
const across = (m: number) => m - HONOR_WALL.width / 2;

/**
 * The trophy's geometry with its base's middle at the origin, `TROPHY_H` tall and facing +z (its name plate to the
 * room), and its material: the model's own colors (one small swatch texture) with the office's toon shading. A plain
 * gold cup if the model didn't load.
 */
function trophyParts(): { geometry: THREE.BufferGeometry; material: THREE.Material } {
  const loaded = model('honor-trophy');
  const found = loaded && (loaded.scene.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined);
  if (!loaded || !found) {
    const foot = new THREE.CylinderGeometry(0.07, 0.08, 0.16, 16).translate(0, 0.08, 0);
    const cup = new THREE.CylinderGeometry(0.1, 0.03, 0.26, 16).translate(0, 0.29, 0);
    return { geometry: mergeGeometries([foot, cup]), material: toon('#e3b448') };
  }
  loaded.scene.updateMatrixWorld(true);
  const geometry = found.geometry.clone().applyMatrix4(found.matrixWorld);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const middle = box.getCenter(new THREE.Vector3());
  geometry.translate(-middle.x, -box.min.y, -middle.z);
  const scale = TROPHY_H / (box.max.y - box.min.y);
  geometry.scale(scale, scale, scale);
  const material = (toon('#ffffff') as THREE.MeshToonMaterial).clone();
  material.map = (found.material as THREE.MeshStandardMaterial).map ?? null;
  // Its own colors glowing a little too, so the gold reads as gold against the dark board in the lobby's light.
  material.emissiveMap = material.map;
  material.emissive = new THREE.Color('#ffffff');
  material.emissiveIntensity = 0.35;
  return { geometry, material };
}

/** A plaque's frame: four thin bars round a `w` by `h` plaque, standing out from the board's face. */
function plaqueFrame(w: number, h: number, mat: THREE.Material): THREE.Mesh {
  const bars = new THREE.Group();
  const { width: f, out } = FRAME;
  for (const [bw, bh, x, y] of [[w + 2 * f, f, 0, (h + f) / 2], [w + 2 * f, f, 0, -(h + f) / 2], [f, h, -(w + f) / 2, 0], [f, h, (w + f) / 2, 0]] as const) {
    bars.add(mesh(new THREE.BoxGeometry(bw, bh, out), toon('#ffffff'), x, y, out / 2, false));
  }
  const merged = mergeByColor(bars).children[0] as THREE.Mesh;
  merged.material = mat;
  return merged;
}

export function buildHonorWall(): HonorWallModel {
  const { x, z, width: W, bottom, top } = HONOR_WALL;
  const H = top - bottom;
  const group = new THREE.Group();
  group.name = 'honor-wall';

  // The board and the shelf never change: one mesh per color.
  const fixed = new THREE.Group();
  fixed.add(mesh(new THREE.BoxGeometry(W, H, BOARD_D), toon(SCENE.signSide), 0, bottom + H / 2, BOARD_D / 2));
  const shelfY = PLACES.shelfTop - SHELF.thick / 2;
  fixed.add(mesh(new THREE.BoxGeometry(PLACES.shelfWidth, SHELF.thick, SHELF.deep), toon(PALETTE.wood), 0, shelfY, BOARD_D + SHELF.deep / 2));
  // Two brackets under it, in the gaps between the plates either side of the middle ones.
  for (const m of BRACKETS) fixed.add(mesh(new THREE.BoxGeometry(0.035, 0.14, SHELF.deep * 0.8), toon(PALETTE.wood), across(m), shelfY - 0.09, BOARD_D + SHELF.deep * 0.4, false));
  group.add(mergeByColor(fixed));

  // The face, painted on a canvas just in front of the board.
  const canvas = document.createElement('canvas');
  canvas.width = FACE_PX.w;
  canvas.height = FACE_PX.h;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.02, H - 0.02), new THREE.MeshBasicMaterial({ map: texture }));
  face.position.set(0, bottom + H / 2, BOARD_D + 0.002);
  group.add(face);

  // The plaques' frames, each with a material of its own so it can light up and flash by itself, and over each a
  // warm glow that is only there while it flashes.
  const frames = PLACES.plaques.map((m) => {
    const mat = toonUnique(FRAME_DARK);
    mat.emissive = new THREE.Color(FRAME_LIT.color);
    mat.emissiveIntensity = 0;
    const frame = plaqueFrame(PLACES.plaque.w, PLACES.plaque.h, mat);
    frame.position.set(across(m), PLACES.plaqueY, BOARD_D + 0.002);
    group.add(frame);
    const glowMat = new THREE.MeshBasicMaterial({ color: '#ffe7a3', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(PLACES.plaque.w + 0.16, PLACES.plaque.h + 0.16), glowMat);
    glow.position.set(across(m), PLACES.plaqueY, BOARD_D + FRAME.out + 0.004);
    glow.visible = false;
    group.add(glow);
    return { mat, glow, glowMat, lit: false, flash: Infinity };
  });

  // A trophy on the shelf for each week someone topped: one mesh, drawn once for every trophy standing.
  const trophy = trophyParts();
  const trophies = new THREE.InstancedMesh(trophy.geometry, trophy.material, HONOR_WEEKS);
  trophies.castShadow = true;
  trophies.receiveShadow = true;
  trophies.count = 0;
  group.add(trophies);
  const at = new THREE.Matrix4();

  group.position.set(x, 0, z);
  group.rotation.y = -Math.PI / 2;
  const interactable: Interactable = { kind: 'honor', x: HONOR_STAND[0], z: HONOR_STAND[1], radius: HONOR_WALL.reach };
  group.userData.interact = interactable;

  let shown: HonorWall | null = null;
  const paint = () => {
    paintFace(canvas, shown);
    texture.needsUpdate = true;
  };
  // Canvas text only picks up the office's font once it has loaded.
  void document.fonts.ready.then(paint).catch(() => {});

  return {
    group,
    interactable,
    show(wall) {
      shown = wall;
      paint();
      let n = 0;
      slots(wall).forEach((week, i) => {
        if (!week?.top) return;
        at.makeTranslation(across(PLACES.trophies[i]), PLACES.shelfTop, BOARD_D + SHELF.deep / 2);
        trophies.setMatrixAt(n++, at);
      });
      trophies.count = n;
      trophies.instanceMatrix.needsUpdate = true;
      trophies.computeBoundingSphere();
      PLACES.plaques.forEach((_, i) => {
        const lit = !!wall?.milestones[i]?.reached;
        frames[i].lit = lit;
        frames[i].mat.color.set(lit ? FRAME_LIT.color : FRAME_DARK);
        frames[i].mat.emissiveIntensity = lit ? FRAME_LIT.glow : 0;
      });
    },
    flash(i) {
      if (frames[i]) frames[i].flash = 0;
    },
    update(_t, dt) {
      for (const f of frames) {
        if (f.flash > FLASH_S) continue;
        f.flash += dt;
        const left = Math.max(0, 1 - f.flash / FLASH_S);
        // Three quick pulses that die away, then the steady glow of a lit plaque.
        const pulse = left * Math.abs(Math.sin((f.flash / FLASH_S) * 3 * Math.PI));
        f.mat.emissiveIntensity = (f.lit ? FRAME_LIT.glow : 0) + 1.2 * pulse;
        f.glowMat.opacity = 0.75 * pulse;
        f.glow.visible = f.flash <= FLASH_S;
      }
    },
  };
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The lobby's honor wall: its trophies, plates and milestone plaques (shown in the lobby only, see index.ts). */
    honorWall: HonorWallModel;
  }
}

/** The honor wall, on the east wall's north end where the services board hangs on other floors. */
export const honorWall: Fixture<'honorWall'> = (site) => {
  const built = buildHonorWall();
  site.wall('east', HONOR_WALL.z, (HONOR_WALL.bottom + HONOR_WALL.top) / 2, HONOR_WALL.width + 0.1, HONOR_WALL.top - HONOR_WALL.bottom + 0.1);
  return { group: built.group, interactables: [built.interactable], handle: { honorWall: built }, update: (t, dt) => built.update(t, dt) };
};
