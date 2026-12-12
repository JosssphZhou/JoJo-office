/** The lobby's showcase wall (world.ts): up in the lobby, where the north wall's boards come down (features/lobby-boards), and on no other floor. */
import { showcaseOn } from '../../../shared/lobby-boards';
import type { Ctx } from '../../core/context';
import { store } from '../../state';

export function installShowcaseWall(ctx: Ctx) {
  const { group } = ctx.office.showcase;
  const update = () => {
    const on = showcaseOn(store.floor);
    if (group.visible !== on) group.visible = on;
  };
  update();
  ctx.ticks.add('world', update);
}
