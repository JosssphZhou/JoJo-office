import { tr, trf } from '../../i18n';
import * as THREE from 'three';
import { SERVER_ROOM, serverRoomBox, type GpuLevel, type LampState, type RoomLights } from '../../../shared/serverroom';
import { mesh, roundedBox, textPlane, toon, toonUnique } from '../../world/toon';
import type { Collider } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';
import { sceneFont, sceneText } from '../../world/scene-text';

// The Windows machine room: four racks on a rubber mat against the west wall, in the 3 m between two windows (see
// SERVER_ROOM), the way the cartoon furniture next to them is made (rounded boxes, ink-dark trim, lit parts in flat
// bright colors). The first rack's meter and beacon are the graphics card's work, the second's meter is its video
// memory, and the third's and fourth's beacons are the narration services (speech and transcription). Their sign
// hangs on the wall over them with the room's name and the card's numbers, and a red rope on two brass posts runs
// across in front of them. It is only drawn on floor one (see index.ts).

const INK = '#2b2d42';
const BODY = '#4a5078';
const PANEL = '#2b2d42';
const OFF = '#262b40';
const GREEN = '#4ade80';
const AMBER = '#ffd166';
const ORANGE = '#ff6a3d';
const RED = '#ff3b4a';
const GREY = '#8d99ae';
const CYAN = '#5bc0eb';

const RACKS = SERVER_ROOM.racks;
const SEGMENTS = 8;

/** The sign on the wall: how wide and tall it is, frame and all, and how high its bottom edge is (over the beacons on the racks). */
const SIGN = { width: 2.9, height: 1.1, bottom: 2.35 } as const;
/** The frame round its face. */
const FRAME = 0.07;
/** The face's canvas in pixels, in the face's proportions. */
const SIGN_PX = { w: 880, h: Math.round((880 * (SIGN.height - 2 * FRAME)) / (SIGN.width - 2 * FRAME)) };
/** The rope: how high it hangs at its posts, and how far its middle sags below that. */
const ROPE = { y: 0.82, sag: 0.1 } as const;

const GPU_COLOR: Record<GpuLevel, string | null> = { off: null, idle: GREEN, busy: AMBER, heavy: ORANGE };
const LAMP_COLOR: Record<LampState, string> = { up: GREEN, down: RED, unknown: GREY };

/** A flat bright part that can be switched on in a color, or off. */
function light(color: string | null = null) {
  const m = toonUnique(OFF);
  // The colors mean something (green, amber, red), so the renderer's tone mapping must not bleach them.
  m.toneMapped = false;
  const set = (c: string | null, k = 1) => {
    m.color.set(c ?? OFF);
    m.emissive.set(c ?? '#000000');
    m.emissiveIntensity = c ? 0.95 * k : 0;
  };
  set(color);
  return { m, set };
}

let glowTexture: THREE.CanvasTexture | undefined;
/** A soft round glow, white, for tinting. */
function glow(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

/** A dome beacon on a short base, with a glow over it. Returns where it stands in the rack's frame. */
function beacon(parent: THREE.Object3D, y: number) {
  const l = light();
  const g = new THREE.Group();
  g.position.y = y;
  g.add(mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.07, 16), toon(INK), 0, 0.035, 0, false));
  const dome = mesh(new THREE.SphereGeometry(0.16, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), l.m, 0, 0.07, 0, false);
  g.add(dome);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo.scale.set(1.1, 1.1, 1);
  halo.position.y = 0.16;
  halo.renderOrder = 8;
  halo.userData.fixedScale = true;
  g.add(halo);
  parent.add(g);
  return {
    set(color: string | null, k = 1) {
      l.set(color, k);
      halo.material.color.set(color ?? '#ffffff');
      halo.material.opacity = color ? 0.55 * k : 0;
    },
  };
}

/** A column of `SEGMENTS` bars on a rack's front, bottom one first. */
function meter(parent: THREE.Object3D, y0: number) {
  const bars = Array.from({ length: SEGMENTS }, (_, i) => {
    const l = light();
    parent.add(mesh(new THREE.BoxGeometry(0.46, 0.085, 0.035), l.m, 0, y0 + i * 0.135, 0.5, false));
    return l;
  });
  return (lit: number, color: string | null) => bars.forEach((b, i) => b.set(i < lit ? color : null));
}

/** The plate under a rack's meter or lamp saying what it is. */
function plate(parent: THREE.Object3D, text: string, y: number) {
  const p = textPlane(text, { bg: '#fffaf3', size: 44, border: INK });
  p.scale.multiplyScalar(0.36);
  p.position.set(0, y, 0.505);
  parent.add(p);
}

function rack(index: number): THREE.Group {
  const { rackW: w, rackH: h, rackD: d } = SERVER_ROOM;
  const g = new THREE.Group();
  g.add(mesh(roundedBox(w, h - 0.06, d, 0.08), toon(BODY), 0, (h - 0.06) / 2, 0));
  g.add(mesh(roundedBox(w + 0.05, 0.07, d + 0.05, 0.09), toon('#6b73a6'), 0, h - 0.035, 0));
  g.add(mesh(roundedBox(w - 0.1, h - 0.4, 0.05, 0.05), toon(PANEL), 0, 1.0, d / 2 - 0.02, false));
  g.add(mesh(roundedBox(w + 0.04, 0.08, d + 0.04, 0.06), toon(INK), 0, 0.04, 0));
  // A colored stripe under the cap, so the four racks can be told apart from the front and from above.
  g.add(mesh(roundedBox(w - 0.12, 0.07, 0.03, 0.03), toon(['#4ade80', '#5bc0eb', '#f7aef8', '#ffb400'][index % 4]), 0, h - 0.2, d / 2 + 0.005, false));
  // Vents low on the front, a cable bundle up the side.
  for (let i = 0; i < 5; i++) g.add(mesh(new THREE.BoxGeometry(0.5, 0.025, 0.03), toon(OFF), 0, 0.2 + i * 0.065, d / 2 + 0.005, false));
  g.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, h - 0.5, 6), toon(index % 2 ? '#ffd166' : '#ef476f'), -w / 2 - 0.005, 1.05, -d / 2 + 0.12, false));
  return g;
}

export interface ServerRoomView {
  group: THREE.Group;
  /** Sets every light for `lights`. */
  apply(lights: RoomLights): void;
  update(t: number, dt: number): void;
}

export function buildServerRoom(): { view: ServerRoomView; collider: Collider } {
  const { x, z, rotY, rackW, rackD, gap, front } = SERVER_ROOM;
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = rotY;

  // The mat they stand on, with a yellow edge: from under them to 0.7 m out in front.
  const matW = RACKS * (rackW + gap) + 0.3;
  const matD = 0.5 + 0.7;
  const matZ = rackD / 2 - 0.5 + matD / 2;
  group.add(mesh(roundedBox(matW, 0.03, matD, 0.12), toon('#59607e'), 0, 0.015, matZ, false));
  for (const [sx, sz, w, d] of [
    [0, matD / 2 - 0.05, matW - 0.12, 0.07],
    [0, -matD / 2 + 0.05, matW - 0.12, 0.07],
    [-matW / 2 + 0.05, 0, 0.07, matD - 0.12],
    [matW / 2 - 0.05, 0, 0.07, matD - 0.12],
  ] as const)
    group.add(mesh(new THREE.BoxGeometry(w, 0.012, d), toon(AMBER), sx, 0.033, matZ + sz, false));

  const racks = Array.from({ length: RACKS }, (_, i) => {
    const r = rack(i);
    r.position.x = (i - (RACKS - 1) / 2) * (rackW + gap);
    group.add(r);
    return r;
  });
  const [gpuRack, memRack, ttsRack, asrRack] = racks;

  const util = meter(gpuRack, 0.62);
  plate(gpuRack, tr("GPU"), 0.42);
  const gpuBeacon = beacon(gpuRack, SERVER_ROOM.rackH);

  const mem = meter(memRack, 0.62);
  plate(memRack, tr("VRAM"), 0.42);
  // A little fan on top, which turns faster the harder the card works.
  const fan = new THREE.Group();
  fan.position.set(0, SERVER_ROOM.rackH + 0.01, 0);
  fan.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20), toon(INK), 0, 0.015, 0, false));
  for (let i = 0; i < 4; i++) {
    const blade = mesh(new THREE.BoxGeometry(0.34, 0.012, 0.09), toon('#c9d6ff'), 0, 0.04, 0, false);
    blade.rotation.y = (i * Math.PI) / 2 + 0.3;
    fan.add(blade);
  }
  memRack.add(fan);

  const service = (r: THREE.Group, label: string) => {
    plate(r, label, 0.42);
    const top = beacon(r, SERVER_ROOM.rackH);
    // The same lamp on the front, big, for anyone looking at the racks rather than down on them.
    const front = light();
    const disc = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20), front.m, 0, 1.3, 0.5, false);
    disc.rotation.x = Math.PI / 2;
    r.add(disc);
    const ring = mesh(new THREE.TorusGeometry(0.21, 0.025, 8, 24), toon(INK), 0, 1.3, 0.5, false);
    r.add(ring);
    // A speaker grille for the voice, a row of bars for the transcript.
    for (let i = 0; i < 4; i++) r.add(mesh(new THREE.BoxGeometry(0.4, 0.03, 0.03), toon(OFF), 0, 0.78 + i * 0.1, 0.5, false));
    return {
      set(c: string, k: number) {
        top.set(c, k);
        front.set(c, k);
      },
    };
  };
  const tts = service(ttsRack, tr("Speech"));
  const asr = service(asrRack, tr("Transcription"));

  // The sign, on the wall over them between the windows: the room's name and the card's numbers, nothing else
  // (the services' lamps are on their racks). Redrawn when what it says changes.
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_PX.w;
  canvas.height = SIGN_PX.h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const sign = new THREE.Group();
  // Its back on the wall, which the racks' backs are against.
  sign.position.set(0, SIGN.bottom, -rackD / 2);
  sign.add(mesh(roundedBox(SIGN.width, 0.06, SIGN.height, 0.08).rotateX(Math.PI / 2), toon(INK), 0, SIGN.height / 2, 0.03, false));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(SIGN.width - 2 * FRAME, SIGN.height - 2 * FRAME), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  face.position.set(0, SIGN.height / 2, 0.065);
  sign.add(face);
  group.add(sign);
  let drawn = '';
  const draw = (l: RoomLights) => {
    const key = JSON.stringify([l.online, l.gpu, l.gpuText]);
    if (key === drawn) return;
    drawn = key;
    const g = canvas.getContext('2d')!;
    const font = (weight: number, px: number) => sceneFont(Math.min(weight, 700), px);
    const { w, h } = SIGN_PX;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#fffaf3';
    g.strokeStyle = INK;
    g.lineWidth = 9;
    g.beginPath();
    g.roundRect(6, 6, w - 12, h - 12, 44);
    g.fill();
    g.stroke();
    g.textBaseline = 'middle';
    // Left: the card, big, and its memory under it; a word in their place when there are no numbers.
    g.textAlign = 'left';
    const [pct, rest] = l.online && l.gpu !== 'off' ? l.gpuText.split(/\s{2,}/) : ['', ''];
    if (pct) {
      g.fillStyle = l.gpu === 'busy' ? '#c98a00' : l.gpu === 'idle' ? '#1f9d55' : '#e8541e';
      g.font = font(900, 112);
      g.fillText(trf("GPU {0}", pct), 44, h / 2 - 50, 520);
      g.fillStyle = INK;
      g.font = font(800, 52);
      g.fillText(trf("VRAM {0}", rest), 44, h / 2 + 64, 520);
    } else {
      g.fillStyle = l.online ? INK : '#7a8199';
      g.font = font(900, 104);
      sceneText(g, l.gpuText === '离线' ? tr("Offline") : l.gpuText === '显卡无读数' ? tr("No GPU reading") : l.gpuText, 44, h / 2, 520);
    }
    // Right: the room's name, a word to a line.
    g.strokeStyle = '#d9d4c8';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(596, 40);
    g.lineTo(596, h - 40);
    g.stroke();
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.font = font(800, 56);
    const words = tr("Windows room").split(' ');
    words.forEach((word, i) => g.fillText(word, 733, h / 2 + (i - (words.length - 1) / 2) * 76, 236));
    tex.needsUpdate = true;
  };

  let lights: RoomLights | undefined;
  const view: ServerRoomView = {
    group,
    apply(l) {
      lights = l;
      const gc = GPU_COLOR[l.gpu];
      util(l.utilSegments, gc);
      mem(l.memSegments, l.memSegments >= 7 ? AMBER : CYAN);
      gpuBeacon.set(gc ?? GREY, gc ? 1 : 0.15);
      tts.set(LAMP_COLOR[l.tts], l.tts === 'unknown' ? 0.35 : 1);
      asr.set(LAMP_COLOR[l.asr], l.asr === 'unknown' ? 0.35 : 1);
      draw(l);
    },
    update(t, dt) {
      fan.rotation.y += dt * (lights && lights.gpu !== 'off' ? 1.5 + lights.utilSegments * 1.1 : 0.2);
      // A service that is down blinks, so it catches the eye from across the room.
      for (const [s, lamp] of [
        [lights?.tts, tts],
        [lights?.asr, asr],
      ] as const)
        if (s === 'down') lamp.set(RED, 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 6)));
    },
  };
  view.apply({ online: false, gpu: 'off', utilSegments: 0, memSegments: 0, tts: 'unknown', asr: 'unknown', gpuText: tr("Offline") });

  // The rope across in front of them, `front` out, on a brass post a little past each end of the row: the
  // floor kept clear ends there. It sags a little between them.
  const reach = (RACKS * (rackW + gap)) / 2 + 0.1;
  const brass = toon('#d9a441');
  for (const sx of [-1, 1]) {
    const post = new THREE.Group();
    post.position.set(sx * reach, 0, front);
    post.add(mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.04, 20), brass, 0, 0.02, 0));
    post.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, ROPE.y + 0.04, 10), brass, 0, (ROPE.y + 0.04) / 2, 0));
    post.add(mesh(new THREE.SphereGeometry(0.055, 14, 10), brass, 0, ROPE.y + 0.07, 0));
    group.add(post);
  }
  const rope = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-reach, ROPE.y, front), new THREE.Vector3(0, ROPE.y - 2 * ROPE.sag, front), new THREE.Vector3(reach, ROPE.y, front));
  group.add(mesh(new THREE.TubeGeometry(rope, 32, 0.025, 8), toon('#c8102e')));

  // The racks, and the floor in front of them up to the rope.
  const collider: Collider = { ...serverRoomBox(), top: SERVER_ROOM.rackH };
  return { view, collider };
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The Windows machine room's racks on floor one. */
    /** Missing unless the machine room is on (see shared/features.ts). */
    serverRoom?: ServerRoomView & { collider: Collider };
  }
}

/** The racks on the west wall, under the machine's load monitor. */
export const serverRoom: Fixture<'serverRoom'> = (site) => {
  const { view, collider } = buildServerRoom();
  // The wall behind the racks and their sign, from the floor up past the sign's top.
  site.wall('west', SERVER_ROOM.z, 1.75, RACKS * (SERVER_ROOM.rackW + SERVER_ROOM.gap) + 0.4, 3.5);
  return { group: view.group, colliders: [collider], update: (t, dt) => view.update(t, dt), handle: { serverRoom: Object.assign(view, { collider }) } };
};
