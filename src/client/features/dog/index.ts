import { tr } from '../../i18n';
import type { Ctx } from '../../core/context';
import { hintTitle, key } from '../../core/hint';
import { noOutline } from '../../core/outline';
import { store } from '../../state';
import { feelingKey, feelingParts } from '../petmood/words';
import { Dog } from './world';
import { createCompanions } from './pack';
import { keepUpWith } from './lively';
import { dogTalk } from './talk';
import { touchOnly } from '../../ui/litesuggest';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    dog: true;
  }
}

/** The floor's dog, the office's own: it walks about, barks at workers waiting on someone, and E pets it. */
export function installDog(ctx: Ctx): Dog {
  // The floor's dog. It goes quiet once someone has the terminal of the worker it's barking at open.
  const dog = new Dog(ctx.sound, (id) => (store.workers.get(id)?.viewers.length ?? 0) > 0);
  ctx.scene.add(dog.root);
  noOutline(dog.root);
  // The dog walks about on its own, not on the building: it's there to aim at by itself.
  ctx.usables.add({ usable: () => dog.interactables, pickable: () => dog.root });
  store.on('dog', () => {
    dog.sync(store.dog, store.dogStart);
    // The dog lives in the office: on a map of its own it stays home.
    if (!ctx.inOffice()) dog.root.visible = false;
  });
  ctx.ticks.add('others', ({ dt }) => {
    // The dog is the office's: on a map of its own it stays at home, quiet.
    if (!ctx.inOffice()) return;
    dog.update(dt);
    keepUpWith(ctx, [dog]);
  });
  const companions = createCompanions(ctx, dog);
  ctx.interactions.define('dog', {
    reach: 3.2,
    hint: (it) => {
      const companion = companions.find(it);
      const pet = companion?.dog ?? dog;
      const doing = pet.doing(
        (id) => store.workers.get(id)?.name,
        (id) => (id === store.you ? tr("you") : store.peers.get(id)?.name),
      );
      const feeling = companion ? undefined : store.dog?.feeling;
      // Only the floor's own dog talks (features/buli-chat), and never to a visitor.
      const talks = !companion && !!dogTalk();
      return { k: `${pet.name}|${doing}|${feelingKey(feeling)}|${talks}`, parts: [hintTitle(pet.name), ...feelingParts(feeling, doing), key('E', tr("Pet")), ...(talks ? [key('P', tr("Talk"))] : [])] };
    },
    use: (it, k) => {
      const companion = companions.find(it);
      if (k === 'E') ctx.net.send({ t: 'dog.pet', ...(companion ? { id: companion.id } : {}) });
      // P talks to it; on a phone, with no keys, the tap that pets it does too.
      if (!companion && (k === 'P' || (k === 'E' && touchOnly()))) dogTalk()?.open();
    },
  });
  return dog;
}
