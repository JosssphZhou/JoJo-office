import * as THREE from 'three';
import { REVIEW_DESK, REVIEW_SCREEN, REVIEW_SEATS, REVIEW_STAND } from '../../../shared/review-desk';
import { deskSeat } from '../../../shared/layout';
import { mesh, roundedBox, toon } from '../toon';
import type { Interactable } from '../types';
import type { Fixture } from './fixture';
import { PALETTE, box } from './materials';
import { buildMeetingSeat } from './meeting-room';

// The review desk (shared/review-desk.ts): a desk in the info band with two meeting chairs facing the
// wall, and a low screen on a stand on its far edge facing back into the room. Built on every floor and
// put away until features/meeting/room.ts shows it (the project floors while the office watches herdr).

export interface ReviewDesk {
  /** Everything of it you can see: hidden where the floor has no reviews. */
  group: THREE.Group;
  /** The screen's face, which shows the review at the desk. */
  screen: THREE.Mesh;
  /** What E is pressed at: off while it's put away. */
  use: Interactable;
}

declare module '../types' {
  interface OfficeHandles {
    /** The project floors' review desk, where their reviewers sit (features/meeting/room.ts). */
    reviewDesk: ReviewDesk;
  }
}

export const reviewDesk: Fixture<'reviewDesk'> = (site) => {
  const D = REVIEW_DESK;
  const group = new THREE.Group();
  group.name = 'review-desk';
  group.visible = false;
  site.group.add(group);
  group.add(mesh(roundedBox(D.width, 0.06, D.depth, 0.05), toon(PALETTE.wood), D.x, D.height - 0.03, D.z));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) group.add(mesh(box(0.06, D.height - 0.06, 0.06), toon(PALETTE.deskLeg), D.x + sx * (D.width / 2 - 0.08), (D.height - 0.06) / 2, D.z + sz * (D.depth / 2 - 0.08), false));
  }
  // The screen's stand, and the screen on it in a dark bezel.
  const s = REVIEW_SCREEN;
  const bottom = s.y - s.height / 2;
  group.add(mesh(box(0.08, bottom - D.height, 0.06), toon(PALETTE.ink), s.x, (bottom + D.height) / 2, s.z - 0.04, false));
  group.add(mesh(roundedBox(0.5, 0.03, 0.24, 0.02), toon(PALETTE.ink), s.x, D.height + 0.015, s.z - 0.04, false));
  group.add(mesh(roundedBox(s.width + 0.08, s.height + 0.08, 0.05, 0.03), toon(PALETTE.ink), s.x, s.y, s.z - 0.03, false));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(s.width, s.height), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  screen.position.set(s.x, s.y, s.z);
  group.add(screen);
  site.colliders.push({ minX: D.x - D.width / 2, maxX: D.x + D.width / 2, minZ: D.z - D.depth / 2, maxZ: D.z + D.depth / 2, top: D.height });
  const use: Interactable = { kind: 'review', x: REVIEW_STAND[0], z: REVIEW_STAND[1] - 0.4, radius: 2.2, off: true };
  site.interactables.push(use);
  // The whole desk takes E (the chairs keep their own): the screen sits low, under where you look.
  group.userData.interact = use;
  REVIEW_SEATS.forEach((def, i) => {
    const view = buildMeetingSeat(def, i + 1);
    view.group.name = def.id;
    group.add(view.group);
    site.desks.set(def.id, view);
    const at = deskSeat(def, 1.2);
    const it: Interactable = { kind: 'desk', deskId: def.id, ...at, radius: 1 };
    site.interactables.push(it);
    view.group.userData.interact = it;
  });
  return { handle: { reviewDesk: { group, screen, use } } };
};
