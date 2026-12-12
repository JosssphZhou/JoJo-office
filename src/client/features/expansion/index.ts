import { WING } from '../../../shared/layout';
import type { Ctx } from '../../core/context';
import { aside, key, onE } from '../../core/hint';
import { tr } from '../../i18n';
import { visiting } from '../../shared/visitor';
import { observing } from '../../shared/hiring';
import { store } from '../../state';
import { openExpand } from '../../ui/floorplan';

declare module '../../world/types' {
  interface InteractKinds {
    expand: true;
  }
}

/** Reveal the next pair only in reach, and keep the existing server-owned expansion plan. */
export function installExpansion(ctx: Ctx) {
  ctx.ticks.add('world', ({ t, dt }) => {
    ctx.office.wing.update(t, dt, ctx.player.pos, ctx.inOffice() && !ctx.upTop() && !ctx.trip() && !observing() && !visiting());
  });
  // Keep the existing shrink window available at partially built floors too.
  ctx.keys.add('emote', e => {
    if (e.code !== 'KeyE' || !e.shiftKey || e.repeat || !ctx.player.enabled || !ctx.inOffice() || ctx.upTop() || ctx.trip() || observing() || visiting()) return false;
    const it = ctx.office.wing.sign.interactable, p = ctx.player.pos;
    if (it.off || Math.abs(p.y) > 0.6 || Math.hypot(p.x - it.x, p.z - it.z) > it.radius) return false;
    openExpand(ctx.net);
    return true;
  });
  ctx.interactions.define('expand', {
    reach: 2.2,
    hint: () => {
      const level = store.floorPlan.wing;
      return level >= WING.rows
        ? { k: 'full', parts: [aside(tr('Full')), key('E', tr('Shrink −2 desks'))] }
        : { k: String(level), parts: [key('E', tr('Expand +2 desks')), ...(level ? [key('⇧E', tr('Shrink −2 desks'))] : [])] };
    },
    use: onE(() => {
      if (store.floorPlan.wing >= WING.rows) openExpand(ctx.net);
      else ctx.net.send({ t: 'floor.expand' });
    }),
  });
}
