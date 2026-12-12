// The overview: the office from above, to watch rather than walk around in. Opened with ?overview
// in the address (the herdr launcher opens it so), for a pane beside a terminal.
//
// The camera stays put up high, looking down over the desks; the ceiling and the floors above are
// cut away so it can see in. Nothing you press does anything; the HUD is down to the floor's name.
// The frame rate is capped (8 a second by default, 8 while the page isn't focused) so a pane that's always
// open costs little, and the switch to the 2D view for slow frames is off (see main.ts).

import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import { BOARDS, DESK_BY_ID, ELEVATOR, FLOOR, WALL_HEIGHT } from '../../../shared/layout';
import { store } from '../../state';
import { lobbyFrame, projectFrame } from './framing';
import './ui.css';

const params = new URLSearchParams(location.search);
export const OVERVIEW = params.has('overview');

// Before main.ts reads them: no character to pick, a quiet office, and the lobby to start on.
if (OVERVIEW) {
  try {
    if (!localStorage.getItem('agent-office.profile')) {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Guest', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    }
    const s = JSON.parse(localStorage.getItem('agent-office.settings') ?? '{}');
    localStorage.setItem('agent-office.settings', JSON.stringify({ ...s, view: 'third', muted: true, notify: false, needsYouSound: 'off', hud: { ...(s.hud ?? {}), chat: false } }));
    if (params.get('floor')) localStorage.setItem('agent-office.floor', params.get('floor')!);
    else if (!localStorage.getItem('agent-office.floor')) localStorage.setItem('agent-office.floor', 'herdr-all');
  } catch {
    // storage blocked: the office asks as it always does
  }
  document.documentElement.classList.add('overview');
}

/** The most frames a second: `fps` in the address, else 8; `blurfps`, else 8, while the page isn't focused. */
const FPS = Math.min(30, Number(params.get('fps') ?? 8));
const BLUR_FPS = Math.min(10, Number(params.get('blurfps') ?? 8));
let focused = document.hasFocus();
addEventListener('focus', () => (focused = true));
addEventListener('blur', () => (focused = false));
/** The cap on frames a second right now, or 0 for none (see frameLoop in core/loop.ts). */
export const frameCap = (): number => (!OVERVIEW ? 0 : document.hidden ? 1 : focused ? FPS : BLUR_FPS);

/** Where the camera looks from and at: over the desks from the south, high enough to see them all. */
const LOOK_AT = new THREE.Vector3(...lobbyFrame.target);
const VIEW = { fov: 34, pitch: THREE.MathUtils.degToRad(56), yaw: THREE.MathUtils.degToRad(-8) };
/** Width and depth of floor to keep in view (the desks and the bean bags nearest them). */
const SPAN = lobbyFrame.span;
/** How much bigger the labels over people's heads are, seen from up here. */
const LABEL_SCALE = 1.7;

export function installOverview(ctx: Ctx) {
  if (!OVERVIEW) return;
  const camera = ctx.camera;
  // zoom=<name> in the address: close in on that worker's desk (its laptop's screen is readable).
  const zoom = params.get('zoom');
  const place = () => {
    let at = LOOK_AT;
    let span = SPAN;
    // The lobby keeps the default frame (it includes the boss's office); project floors frame their own rows.
    if (store.floor !== 'herdr-all' && store.floors.find(f => f.id === store.floor)?.addedBy === 'herdr') {
      const frame = projectFrame(store.workers.values());
      if (frame) { at = new THREE.Vector3(frame.x, 0, frame.z); span = frame.span; }
    }
    if (zoom) {
      const w = [...store.workers.values()].find((x) => x.name === zoom);
      const desk = w && DESK_BY_ID.get(w.deskId);
      if (desk) {
        at = new THREE.Vector3(desk.x, 0.8, desk.z);
        span = { x: 3.2, z: 2.6 };
      }
    }
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // Far enough back that the span fits across and, foreshortened, up and down.
    const across = span.x / 2 / (tan * camera.aspect);
    const upDown = (span.z * Math.sin(VIEW.pitch)) / 2 / tan;
    const d = Math.max(across, upDown) * 1.05;
    camera.position.set(at.x + Math.sin(VIEW.yaw) * Math.cos(VIEW.pitch) * d, at.y + Math.sin(VIEW.pitch) * d, at.z + Math.cos(VIEW.yaw) * Math.cos(VIEW.pitch) * d);
    camera.lookAt(at);
  };
  ctx.view.add({ fov: () => VIEW.fov, update: place, covers: () => true });
  // Always on: the camera is its own, no hands, and every key stops here.
  ctx.activities.add({
    id: 'overview',
    active: () => true,
    stop() {},
    key: () => true,
    takesCamera: true,
    hidesHands: true,
  });
  ctx.player.enabled = false;
  // You (this browser's own character) wait in the elevator, out of the way of the desks.
  ctx.ticks.add('pre', () => {
    ctx.player.pos.set(ELEVATOR.x, 0, FLOOR.minZ + 1);
  });

  // Cut away what's over the room (its ceiling, the floors above, the roof), and make the labels
  // readable from up here; again every so often, for whatever's been built or drawn since.
  let n = 0;
  const box = new THREE.Box3();
  const tidy = () => {
    // The tower merges multiple storeys into meshes; their bounds straddle this floor.
    // Hide the outside stack as a whole so upper storeys cannot cover project floors.
    const tower = ctx.scene.getObjectByName('office-tower');
    if (tower) tower.visible = false;
    ctx.scene.updateMatrixWorld();
    ctx.scene.traverse((o) => {
      const s = o as THREE.Sprite;
      if (s.isSprite) {
        // The names are sized by features/label-layout, which keeps them readable at any distance.
        if (s.userData.fixedScale || s.name === 'worker-name') return;
        if (s.userData.overviewScale !== s.scale.x) {
          s.scale.multiplyScalar(LABEL_SCALE);
          s.userData.overviewScale = s.scale.x;
        }
        return;
      }
      const m = o as THREE.Mesh;
      // Something that flies about (the owl) and is only over the room now and then: drawn wherever it is.
      if (!m.isMesh || !m.visible || !m.geometry || m.userData.overviewKeep) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      const small = box.max.x - box.min.x < 1.2 && box.max.z - box.min.z < 1.2;
      // The ceiling and everything over it; the lamps hanging over the desks, which hide them from up here.
      if (box.min.y >= WALL_HEIGHT - 0.05 || (small && box.min.y > 3.5)) m.visible = false;
      // The GitHub boards and their names, which there's nothing to show on (the floors are herdr's).
      else if (m.material instanceof THREE.MeshBasicMaterial && m.material.map && nearBoard(box)) m.visible = false;
    });
    for (const face of Object.values(ctx.office.boardMeshes ?? {})) if (face?.parent) face.parent.visible = false;
    // The board agents' kiosks by the north wall, and the agents waiting at them.
    for (const desk of ctx.office.desks.values()) if (desk.def.station) desk.group.visible = false;
  };
  const centre = new THREE.Vector3();
  const nearBoard = (b: THREE.Box3) => {
    b.getCenter(centre);
    return Object.values(BOARDS).some((d) => Math.abs(centre.x - d.x) < d.width / 2 + 0.5 && Math.abs(centre.z - d.z) < 1 && centre.y > d.y);
  };
  ctx.ticks.add('world', () => {
    if (n++ % 20 === 0) tidy();
  });
}
