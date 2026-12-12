import { tr } from '../../i18n';
import type { Ctx } from '../../core/context';
import { hintTitle, key, onE } from '../../core/hint';
import { noOutline } from '../../core/outline';
import { store } from '../../state';
import { feelingKey, feelingParts } from '../petmood/words';
import { Cat } from './world';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    cat: true;
  }
}

/** The floor's cat, 卡皮: it sleeps up on desks, sills and the couch, comes down for a wander, and E pets it. */
export function installCat(ctx: Ctx): Cat {
  const cat = new Cat(ctx.sound);
  ctx.scene.add(cat.root);
  noOutline(cat.root);
  // The cat climbs about on its own, not on the building: it's there to aim at by itself.
  ctx.usables.add({ usable: () => cat.interactables, pickable: () => cat.root });
  store.on('cat', () => {
    cat.sync(store.cat, store.catStart);
    // The cat lives in the office: on a map of its own it stays home.
    if (!ctx.inOffice()) cat.root.visible = false;
  });
  ctx.ticks.add('others', ({ dt }) => {
    if (ctx.inOffice()) cat.update(dt);
  });
  ctx.interactions.define('cat', {
    reach: 3.4,
    hint: () => {
      const doing = cat.doing((id) => store.workers.get(id)?.name);
      return { k: `${cat.name}|${doing}|${feelingKey(store.cat?.feeling)}`, parts: [hintTitle(cat.name), ...feelingParts(store.cat?.feeling, doing), key('E', tr("Pet"))] };
    },
    use: onE(() => ctx.net.send({ t: 'cat.pet' })),
  });
  return cat;
}
