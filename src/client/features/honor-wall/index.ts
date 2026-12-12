import { tr } from '../../i18n';
/**
 * The lobby's honor wall (world.ts, shared/honor-wall.ts): each week's trophy for whoever merged the most, under the
 * task name over their head, and the building's milestone plaques. It shows what the office says (honor.wall) and
 * E at it opens this week's ranking. It hangs in the real office's lobby only, where the services board was: not on
 * other floors and not in the visitor office. A plaque that lights up while you're in the lobby flashes and rings.
 */
import { HONOR_MILESTONES, HONOR_WALL, honorWallHangs, type HonorWall } from '../../../shared/honor-wall';
import type { Ctx } from '../../core/context';
import { hintTitle, key, onE } from '../../core/hint';
import { store } from '../../state';
import { visiting } from '../../shared/visitor';
import { openHonorWall } from './ui';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    honor: true;
  }
}

/** The plaques the building has got to, by their goal. */
const reachedIn = (wall: HonorWall | null) => new Set(wall?.milestones.filter((m) => m.reached).map((m) => m.goal) ?? []);

export function installHonorWall(ctx: Ctx) {
  const wall = ctx.office.honorWall;

  ctx.interactions.define('honor', {
    reach: 3.5,
    hint: () => ({ k: '', parts: [hintTitle(tr('Honor wall')), key('E', tr('This week’s ranking'))] }),
    use: onE(() => openHonorWall()),
  });

  /** In the lobby of the real office it hangs, painted with what the office last said; on every other floor, and in the visitor office, it's put away. */
  let shown: boolean | undefined;
  const update = () => {
    const on = honorWallHangs(store.floor) && !visiting();
    if (on === shown) return;
    shown = on;
    wall.group.visible = on;
    wall.interactable.off = !on;
    if (on) wall.show(store.honorWall);
  };
  update();
  ctx.ticks.add('world', update);
  store.on('honorWall', () => {
    if (shown) wall.show(store.honorWall);
  });

  /** The plaques lit when you came in, or since: one the office lights while you're in the lobby flashes, with one ring for all of them. */
  let lit = reachedIn(store.honorWall);
  const arrived = () => (lit = reachedIn(store.honorWall));
  ctx.messages.on('welcome', arrived);
  ctx.messages.on('floor.enter', arrived);
  ctx.messages.on('honor.wall', (msg) => {
    const now = reachedIn(msg.wall);
    const fresh = HONOR_MILESTONES.flatMap((goal, i) => (now.has(goal) && !lit.has(goal) ? [i] : []));
    lit = now;
    if (!shown || !fresh.length) return;
    for (const i of fresh) wall.flash(i);
    ctx.sound.honorMilestone({ x: HONOR_WALL.x - 0.5, y: 2.6, z: HONOR_WALL.z });
  });
}
