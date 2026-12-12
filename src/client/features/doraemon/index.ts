// The optional courier loads on demand. The legacy feature key is kept for existing installations.
import type * as THREE from 'three';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import type { Parts } from '../../core/parts';
import type { Person } from '../../world/character';

export interface DoraemonDeps {
  /** Goes to another floor as the floor list does (core/travel.ts), arriving where you stand. */
  switchFloor(floorId: string): void;
  /** Your own character, to wear the flight kit. */
  me(): Person;
  /** The workers on this floor and everyone else here, to keep out of the way of. */
  workers(): Iterable<THREE.Object3D>;
  peers(): Iterable<THREE.Object3D>;
}

export function installDoraemon(ctx: Ctx, parts: Pick<Parts, 'travel' | 'me' | 'views' | 'peers'>) {
  if (!features.doraemon) return;
  void import('./doraemon')
    .then((m) => m.startDoraemon(ctx, depsOf(parts)))
    .catch((err: unknown) => console.error("Courier didn't load", err));
}

/** What he needs of the rest of the office. */
function depsOf(parts: Pick<Parts, 'travel' | 'me' | 'views' | 'peers'>): DoraemonDeps {
  return {
    switchFloor: (id) => parts.travel.switchFloor(id),
    me: () => parts.me,
    workers: () => [...parts.views.workerViews.values()].map((v) => v.model.root),
    peers: () => [...parts.peers.remotes.values()].map((r) => r.person.root),
  };
}
