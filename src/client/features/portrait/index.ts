/**
 * Portrait (player/portrait.ts): in a window taller than it is wide the lens grows taller, so the view still takes in
 * as much across, in first person and third, and your hands' own lens (world/hands.ts) grows with it so they stay
 * at the bottom corners. A view that has the screen to itself (the overview, the telescope, a game up close) keeps
 * its own. The camera's orbit is the third-person camera's (player/camera.ts), and the HUD's and the windows' places
 * are their stylesheets' `@media (aspect-ratio < 1)`. The renderer sets the camera's aspect on every resize, so
 * dragging a window narrower changes all of it as it goes.
 */
import type { Ctx } from '../../core/context';
import { FOV } from '../../core/scene';
import { portraitFov } from '../../player/portrait';

export function installPortrait(ctx: Ctx) {
  const hands = ctx.hands.camera;
  ctx.view.add({
    fov: (fov) => (ctx.view.covered() ? fov : portraitFov(fov, ctx.camera.aspect, ctx.player.view === 'first')),
    update: () => {
      const fov = portraitFov(FOV, ctx.camera.aspect, true);
      if (hands.fov === fov) return;
      hands.fov = fov;
      hands.updateProjectionMatrix();
    },
  });
}
