import * as THREE from 'three';
import type { DogPackId, DogState } from '../../../shared/dog';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { noOutline } from '../../core/outline';
import { store } from '../../state';
import type { Interactable } from '../../world/types';
import { Dog } from './world';
import { keepUpWith } from './lively';

/** Registered through installDog, sharing its interaction kind without touching the hint bar. */
export function createCompanions(ctx: Ctx, lead: Dog) {
  const dogs = new Map<DogPackId, Dog>();
  if (features.dogPack) {
    for (const id of ['dajiao', 'boluo'] as const) {
      const dog = new Dog(ctx.sound, () => true);
      dog.root.name = id;
      dog.root.visible = false;
      dogs.set(id, dog);
      ctx.scene.add(dog.root);
      noOutline(dog.root);
      ctx.usables.add({ usable: () => dog.interactables, pickable: () => dog.root });
    }
    store.on('dog', () => {
      const states = store.dog?.companions ?? [];
      for (const [id, dog] of dogs) {
        const s = states.find((s) => s.id === id) ?? null;
        dog.sync(s, performance.now() - (s?.elapsed ?? 0));
        if (!ctx.inOffice()) dog.root.visible = false;
      }
    });
    const at = new THREE.Vector3();
    ctx.ticks.add('others', ({ dt }) => {
      if (!ctx.inOffice()) return;
      for (const dog of dogs.values()) dog.update(dt);
      keepUpWith(ctx, dogs.values());
    });
    // For checking them from the console or a headless browser: each companion's pose and what it is doing.
    (window as unknown as Record<string, unknown>).__dogPack = dogs;
    // The existing basketball owns rendering and picking. Its holder can be a dog's nose socket.
    ctx.ticks.add('world', () => {
      if (!ctx.inOffice()) return;
      const holder = store.ball.holder;
      if (!holder?.startsWith('dog-pack-')) return;
      const id = holder.slice(9), dog = id === 'buli' ? lead : dogs.get(id as DogPackId);
      if (!dog) return;
      const ball = ctx.office.group.children.find(o => o.children.some(c => c.userData.interact?.kind === 'ball'));
      const nose = dog.root.getObjectByName('socket_nose');
      if (!ball || !nose) return;
      dog.root.updateMatrixWorld(true);
      nose.getWorldPosition(at);
      ball.position.copy(at).addScaledVector(new THREE.Vector3(Math.sin(dog.root.rotation.y), 0, Math.cos(dog.root.rotation.y)), .09);
      ball.visible = true;
    });
  }
  return {
    find(it: Interactable): { dog: Dog; id: DogPackId; state?: DogState } | undefined {
      for (const [id, dog] of dogs) if (it === dog.interactable) return { dog, id, state: store.dog?.companions?.find((s) => s.id === id) };
      return undefined;
    },
  };
}
