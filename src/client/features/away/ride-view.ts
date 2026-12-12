import type { Ctx } from '../../core/context';
import { aimCamera } from '../../player/camera';
import type { BossShow } from './show';

/** Register the boss's departure view through away's owning entry point, continuing onto each road lap. */
export function rideView(ctx: Ctx, show: BossShow, mine: () => boolean) {
  const active = () => mine() && ctx.inOffice() && show.actor.active && ['ride-off', 'ride-loop', 'ride-back'].includes(show.actor.beat);
  ctx.view.add({
    covers: active,
    update() {
      if (!active()) return;
      const p = ctx.player, actor = show.actor;
      // Use the office's camera collision rules, including its low garage ceiling and tunnel roof.
      aimCamera(ctx.camera, {
        view: 'third', pos: actor.position, facing: actor.person.root.rotation.y,
        camYaw: actor.person.root.rotation.y + Math.PI - 0.9, camPitch: 0.25, camDist: 5,
        lookPitch: 0, stepOffset: 0, room: p.room, wing: p.wing, rig: null,
        riding: true, colliders: p.colliders, street: p.street,
      }, 0, 0.2, true);
    },
  });
}
