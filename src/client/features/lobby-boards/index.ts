/** What the lobby leaves off its walls (shared/lobby-boards.ts): the 🚧 Room to grow sign, the services board and the machine monitor, and the north wall's whiteboard and work boards, where the showcase wall hangs (features/showcase-wall). */
import { showcaseOn, statusBoardsOn } from '../../../shared/lobby-boards';
import type { Ctx } from '../../core/context';
import { store } from '../../state';

export function installLobbyBoards(ctx: Ctx) {
  const { servicesBoard, machineMonitor, wing, northBoards, whiteboard } = ctx.office;

  /** Up on every other floor; in the lobby put away, with nothing to press E at. */
  let shown: boolean | undefined;
  const setShown = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    servicesBoard.group.visible = on;
    servicesBoard.interactable.off = !on;
    machineMonitor.visible = on;
    wing.sign.group.visible = on;
    wing.sign.interactable.off = !on;
  };
  /** The north wall's boards: up on every other floor, and taken down in the lobby for the showcase. */
  let north: boolean | undefined;
  const setNorth = (on: boolean) => {
    if (on === north) return;
    north = on;
    northBoards.group.visible = on;
    for (const it of northBoards.interactables) it.off = !on;
    whiteboard.hanger.visible = on;
    whiteboard.interactable.off = !on;
  };
  const update = () => {
    setShown(statusBoardsOn(store.floor));
    setNorth(!showcaseOn(store.floor));
  };
  update();
  ctx.ticks.add('world', update);
}
