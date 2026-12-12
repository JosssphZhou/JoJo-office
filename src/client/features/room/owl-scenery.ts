import type { Ctx } from '../../core/context';
import { HOME_SCALE } from '../owl/call';
import { OwlModel } from '../owl/model';
import { PERCH_SPOT, perchStand } from '../owl/world';

/** The public perch is scenery, not a fabricated employee or a handle for the owner's main terminal. */
export function installOwlScenery(ctx: Ctx) {
  const owl = new OwlModel(0.8);
  const stand = perchStand();
  owl.root.position.copy(PERCH_SPOT.at);
  owl.root.rotation.y = PERCH_SPOT.yaw;
  owl.root.scale.setScalar(HOME_SCALE);
  ctx.scene.add(owl.root, stand);
  ctx.ticks.add('world', ({ dt }) => {
    const visible = ctx.inOffice() && !ctx.upTop();
    owl.root.visible = stand.visible = visible;
    if (visible) owl.update(dt);
  });
}
