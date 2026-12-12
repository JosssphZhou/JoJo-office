/**
 * The Windows machine room on floor one: racks whose lights show the Windows box's graphics card and its
 * two narration services (see world.ts). The server looks at the box over ssh (server/serverroom/); this
 * asks it for the latest look every 15 seconds while the room is in view, and paints the racks.
 */
import { OFFLINE_ROOM, SERVER_ROOM, SERVER_ROOM_FLOOR, roomLights, type ServerRoomState } from '../../../shared/serverroom';
import type { Ctx } from '../../core/context';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { OVERVIEW } from '../overview';

/** How often the page asks, and how soon it asks again while the server has not looked yet. */
const ASK_MS = 15_000;
const SOON_MS = 2_000;

export function installServerRoom(ctx: Ctx) {
  const room = ctx.office.serverRoom;
  if (!room) return;
  const { collider } = room;
  // Seen from the overview's height it is small: bigger, as the slot machine is there, and moved out by as much
  // as the racks grow, so their backs and their sign stay against the wall.
  if (OVERVIEW) {
    room.group.scale.setScalar(1.25);
    room.group.translateZ(0.25 * (SERVER_ROOM.rackD / 2));
  }
  const placed = { ...collider };
  let state: ServerRoomState = OFFLINE_ROOM;
  let shown = true;

  /** The room is there on floor one only: elsewhere it is hidden and not in the way. */
  const setShown = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    room.group.visible = on;
    // Walking round a floor without it: the collider moves out to where nobody goes.
    Object.assign(collider, on ? placed : { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 });
    if (on) void ask();
  };
  const paint = () => room.apply(roomLights(state, Date.now()));

  let timer: ReturnType<typeof setTimeout> | undefined;
  async function ask() {
    clearTimeout(timer);
    if (visiting()) return;
    let again = ASK_MS;
    if (shown && !document.hidden) {
      try {
        const res = await fetch('/serverroom/status', { cache: 'no-store' });
        if (res.ok) {
          state = (await res.json()) as ServerRoomState;
          // The server has not finished its first look.
          if (state.at === 0) again = SOON_MS;
        } else state = { ...OFFLINE_ROOM, at: Date.now() };
      } catch {
        state = { ...OFFLINE_ROOM, at: Date.now() };
      }
      paint();
    }
    timer = setTimeout(ask, again);
  }

  setShown(false);
  setShown(store.floor === SERVER_ROOM_FLOOR);
  ctx.ticks.add('world', () => setShown(store.floor === SERVER_ROOM_FLOOR));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void ask();
  });
  // Debug handle, for checking the racks from the console and in screenshots.
  (window as any).__serverRoom = { apply: (s: ServerRoomState) => ((state = s), paint()), ask };
}
