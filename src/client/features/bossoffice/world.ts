import * as THREE from 'three';
import { LOFT } from '../../../shared/layout';
import { BOSS_COMPUTER } from '../../../shared/boss-loft';
import { loadProfile } from '../../state/persist';
import { tr } from '../../i18n';
import type { Fixture } from '../../world/office/fixture';
import { mesh, roundedBox, toon } from '../../world/toon';
import type { Interactable } from '../../world/types';
import { fitted } from './kenney';
import { idleScreen, posterTexture, type IdleScreen } from './screen';

// The boss's desk upstairs on the loft (world/office/loft.ts builds the desk and its monitor; this adds to it): a
// brass name plate with the name of whoever is looking (their profile name, BOSS if they have none), a gold
// trophy, a keyboard and a few books on the desk, and the jester card framed on the loft's south wall. The monitor
// gets a card table to show while Balatro is on offer; features/bossoffice/index.ts says when. Aiming at the
// monitor or the desk is aiming at the computer (kind 'bossoffice').

const INK = '#2b2d42';
const WALNUT_DARK = '#5e3b22';
const GOLD = '#ffd166';
const BRASS = '#d4a017';

/** The desk's top, in the desk's own space (loft.ts: its slab is 0.1 thick, centered at 0.78). */
const TOP = 0.83;

export interface BossDesk {
  /** The monitor's picture, which loft.ts built and features/arcade gave Minesweeper. */
  screen: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** The card table the monitor shows when it isn't showing Minesweeper. */
  idle: IdleScreen;
  /** The computer: the monitor and the desk are it, and so is the floor in front of the desk. */
  interactable: Interactable;
}

/** A canvas texture of the name plate: brass, with the name engraved big and 「BOSS」 under it. */
function namePlateTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 144;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 144);
  grad.addColorStop(0, '#f6d365');
  grad.addColorStop(0.5, '#e0a82e');
  grad.addColorStop(1, '#b8801a');
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(4, 4, 376, 136, 22);
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = '#5e3b22';
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(16, 16, 352, 112, 14);
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#4a2c12';
  g.font = '900 78px Nunito, "PingFang SC", ui-rounded, system-ui, sans-serif';
  const name = loadProfile()?.name.trim().slice(0, 6);
  g.fillText(name || tr('BOSS'), 192, 72);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function namePlate(): THREE.Group {
  const plate = new THREE.Group();
  plate.add(mesh(roundedBox(0.36, 0.04, 0.14, 0.015), toon(WALNUT_DARK), 0, 0.02, 0, false));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.1275), new THREE.MeshBasicMaterial({ map: namePlateTexture(), toneMapped: false }));
  face.position.set(0, 0.1, 0.02);
  face.rotation.x = -0.3;
  plate.add(face);
  plate.add(mesh(new THREE.BoxGeometry(0.34, 0.02, 0.04), toon(BRASS), 0, 0.045, 0.02, false));
  return plate;
}

function trophy(): THREE.Group {
  const g = new THREE.Group();
  const gold = toon(BRASS);
  g.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.05, 12), toon(WALNUT_DARK), 0, 0.025, 0, false));
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 10), gold, 0, 0.11, 0, false));
  g.add(mesh(new THREE.CylinderGeometry(0.1, 0.045, 0.14, 12), gold, 0, 0.24, 0, false));
  g.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), toon(GOLD), 0, 0.34, 0, false));
  return g;
}

function keyboard(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.54, 0.022, 0.18, 0.03), toon('#e9ecef'), 0, 0.011, 0, false));
  for (let r = 0; r < 3; r++) g.add(mesh(new THREE.BoxGeometry(0.46, 0.006, 0.03), toon('#adb5bd'), 0, 0.024, -0.05 + r * 0.05, false));
  g.add(mesh(roundedBox(0.07, 0.03, 0.11, 0.03), toon('#e9ecef'), 0.46, 0.015, 0, false));
  return g;
}

/** The jester card in a gold frame. */
function poster(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.6, 0.04, 0.82, 0.03).rotateX(Math.PI / 2), toon(GOLD), 0, 0, 0, false));
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.688), new THREE.MeshBasicMaterial({ map: posterTexture(), toneMapped: false }));
  picture.position.z = 0.025;
  g.add(picture);
  return g;
}

/** Where the poster hangs on the loft's south wall: between its window (shared/layout.ts WINDOWS) and the 「Boss Office」 sign (loft.ts). */
const POSTER = { x: LOFT.maxX - 4.95, y: LOFT.y + 1.55 } as const;

/** The loft desk's trimmings. It needs `bossScreen` (loft.ts) built first. */
export const bossDesk: Fixture<'bossDesk'> = (site) => {
  const screen = site.get('bossScreen') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  const desk = screen.parent as THREE.Group;
  // The monitor's stand pokes 5 mm through the picture's plane (loft.ts), over the bottom of the card table's prompt.
  screen.position.z += 0.015;

  const kb = keyboard();
  kb.position.set(0, TOP, 0.28);
  desk.add(kb);
  const plate = namePlate();
  plate.position.set(0.62, TOP, 0.42);
  desk.add(plate);
  const cup = trophy();
  cup.position.set(-1.0, TOP, -0.25);
  desk.add(cup);
  const books = fitted('kenney-books', { w: 0.34, colors: { carpetDarker: '#b5303f', plant: '#06d6a0' } });
  if (books) {
    books.position.set(-0.55, TOP, 0.2);
    books.rotation.y = 0.3;
    desk.add(books);
  }

  const art = poster();
  art.position.set(POSTER.x, POSTER.y, LOFT.maxZ - 0.06);
  art.rotation.y = Math.PI;
  site.group.getObjectByName('boss-office-loft')!.add(art);
  site.wall('south', POSTER.x, POSTER.y, 0.9, 1.1);

  // The computer: the desk's own space is where the loft's chair is too (it has its own, closer to the chair).
  const interactable: Interactable = { kind: 'bossoffice', ...BOSS_COMPUTER, radius: 1.3 };
  screen.userData.interact = interactable;
  desk.userData.interact = interactable;
  site.interactables.push(interactable);

  for (const x of [15.05, 15.7, 16.35]) {
    const cup = trophy();
    cup.scale.setScalar(1.35);
    cup.position.set(x, LOFT.y + 1.5, LOFT.minZ + 0.6);
    site.group.getObjectByName('boss-office-loft')!.add(cup);
  }

  const idle = idleScreen();
  return { handle: { bossDesk: { screen, idle, interactable } } };
};

declare module '../../world/types' {
  interface OfficeHandles {
    /** The computer on the boss's desk upstairs: its monitor's card table, and what you aim at to use it. Missing unless the boss's office is on (see shared/features.ts). */
    bossDesk?: BossDesk;
  }
}
