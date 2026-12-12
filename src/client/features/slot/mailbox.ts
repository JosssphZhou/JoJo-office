// The letter box on the dispatcher machine's left side (MAILBOX in shared/mailbox.ts): a cream post box with a
// cocoa trim, a slot in its front and a red flag. E at it opens the letter paper (letter.ts); a letter that went
// in sticks out of the slot until the owl, flying down from the loft, takes it (features/owl, the `collect`
// errand), and the flag stays up meanwhile. The box is a thing to use of its own, and the aim finds it before the
// machine it is bolted to.
// With the letter slot off (the visitor office, and any office without AGENT_OFFICE_MAILBOX) E only says so.
import * as THREE from 'three';
import { MAILBOX } from '../../../shared/mailbox';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { tr } from '../../i18n';
import { store } from '../../state';
import { toast } from '../../ui/dom';
import { mesh, roundedBox, toon } from '../../world/toon';
import type { Interactable } from '../../world/types';
import { DROP_AT, PHASES } from '../owl/flight';
import type { CabinetModel } from './world';
import { drawIdle, LOOK } from './look';
import { openLetter } from './letter';

// The kind of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    mailbox: true;
  }
}

/** How long a posted letter sticks out of the slot when no owl comes for it (ms). */
const UNFETCHED_MS = 20_000;

/** The box, built facing +z with its feet at 0, as wide, deep and tall as MAILBOX says. */
function buildBox(): { group: THREE.Group; letter: THREE.Group; flag: THREE.Group } {
  const { width: w, depth: d, height: h, slotY } = MAILBOX;
  const group = new THREE.Group();
  const cocoa = toon(LOOK.cocoa);
  // A short post, then the box with a rounded lid.
  group.add(mesh(new THREE.BoxGeometry(0.12, h - 0.62, 0.12), cocoa, 0, (h - 0.62) / 2, 0));
  group.add(mesh(roundedBox(w, 0.62, d, 0.06), toon(LOOK.cream), 0, h - 0.31, 0));
  group.add(mesh(roundedBox(w + 0.04, 0.07, d + 0.04, 0.03), cocoa, 0, h - 0.035, 0));
  group.add(mesh(roundedBox(w + 0.04, 0.05, d + 0.04, 0.02), cocoa, 0, h - 0.6, 0));
  // The slot: a cocoa lip round a dark mouth in the front.
  group.add(mesh(roundedBox(w * 0.74, 0.07, 0.02, 0.015), cocoa, 0, slotY, d / 2 + 0.005));
  group.add(mesh(new THREE.BoxGeometry(w * 0.6, 0.025, 0.022), toon('#1d120b'), 0, slotY, d / 2 + 0.008, false));
  // A plate under the slot, in the butter of the machine's screen, with a letter on it.
  group.add(mesh(roundedBox(w * 0.6, 0.12, 0.016, 0.02), toon(LOOK.butter), 0, slotY - 0.16, d / 2 + 0.004, false));
  group.add(mesh(new THREE.PlaneGeometry(w * 0.5, 0.1), new THREE.MeshBasicMaterial({ map: plate(), transparent: true }), 0, slotY - 0.16, d / 2 + 0.0135, false));
  // The flag on its right side: up while a letter waits in the slot.
  const flag = new THREE.Group();
  flag.position.set(w / 2 + 0.025, h - 0.32, -0.04);
  flag.add(mesh(new THREE.BoxGeometry(0.02, 0.3, 0.025), cocoa, 0, 0.15, 0, false));
  flag.add(mesh(new THREE.BoxGeometry(0.02, 0.1, 0.13), toon('#ef476f'), 0, 0.26, 0.065, false));
  group.add(flag);
  // The letter that sticks out of the slot once one is posted.
  const letter = new THREE.Group();
  letter.add(mesh(new THREE.BoxGeometry(w * 0.5, 0.012, 0.16), toon(LOOK.paper), 0, 0, 0, false));
  letter.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.006, 12), toon(LOOK.coral), 0, 0.008, 0.035, false));
  letter.position.set(0, slotY + 0.004, d / 2 + 0.05);
  letter.rotation.x = -0.25;
  letter.visible = false;
  group.add(letter);
  return { group, letter, flag };
}

/** The picture on the plate under the slot: a letter, the reels' idle one. */
function plate(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 200;
  c.height = 100;
  drawIdle(c.getContext('2d')!, 'letter', 100, 50, 120);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function addMailbox(ctx: Ctx, cab: CabinetModel) {
  const box = buildBox();
  box.group.position.set(MAILBOX.local.x, 0, MAILBOX.local.z);
  cab.group.add(box.group);
  const it: Interactable = { kind: 'mailbox', x: MAILBOX.x + Math.sin(MAILBOX.rotY) * 0.75, z: MAILBOX.z + Math.cos(MAILBOX.rotY) * 0.75, radius: 0.7 };
  box.group.traverse((o) => (o.userData.interact = it));
  ctx.usables.add({ usable: () => (ctx.inOffice() ? [it] : []), pickable: () => box.group });

  /** When the letter in the slot was posted (performance.now()), or null for none. */
  let posted: number | null = null;
  const post = () => {
    posted = performance.now();
  };
  // A letter posted by anyone on this floor (or where nobody knows) shows in the slot here too.
  ctx.messages.on('mailbox.posted', (m) => {
    if (!m.floor || m.floor === store.floor) post();
  });
  ctx.interactions.define('mailbox', {
    reach: 3,
    hint: () => ({ k: String(features.mailbox), parts: features.mailbox ? [hintTitle(tr('Letter slot')), aside(tr('Write to the main conversation')), key('E', tr('Write a letter'))] : [hintTitle(tr('Letter slot')), aside(tr('Visitors can’t dispatch work'))] }),
    use: onE(() => (features.mailbox ? openLetter({ floor: () => store.floor ?? '', posted: post }) : toast(tr('Visitors can’t dispatch work'), 'warn'))),
  });

  ctx.ticks.add('world', ({ now }) => {
    if (posted === null) {
      box.letter.visible = false;
    } else {
      // The owl has it once it has bowed to the slot on its `collect` errand.
      const trip = store.owl?.trip;
      const fetching = trip?.errand === 'collect' && store.owlStart >= posted - 1000;
      const taken = fetching && (now - store.owlStart) / 1000 >= PHASES.takeoff + PHASES.out + DROP_AT;
      if (taken || now - posted > UNFETCHED_MS) posted = null;
      box.letter.visible = posted !== null;
    }
    // Up while a letter waits, folded down otherwise.
    const want = box.letter.visible ? 0 : -Math.PI / 2;
    box.flag.rotation.x += (want - box.flag.rotation.x) * 0.15;
  });

  // For trying it from the console or a headless browser: __mailbox.post() puts a letter in the slot.
  (window as unknown as Record<string, unknown>).__mailbox = { post, box };
}
