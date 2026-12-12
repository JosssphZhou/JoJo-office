// What the lobby leaves off its walls. The lobby is where the boss has friends and visitors round, not an office:
//
// - The 🚧 Room to grow sign (client/world/office/wing.ts), the services board and the monitor of how busy the machine
//   is (client/world/office/room.ts) mean nothing to them; every other floor keeps them. Off in this office:
//   LOBBY_STATUS_BOARDS puts them back up in the lobby too.
// - The north wall's whiteboard and its three work boards: each project's work hangs on its own floor (server/workboards/)
//   and the boss's three things of the day upstairs in the boss's office (client/features/linear/today.ts). The lobby
//   hangs a picture of each of our products there instead (client/features/showcase-wall). LOBBY_SHOWCASE off puts the
//   boards back.
//
// client/features/lobby-boards puts them away and back.

export const LOBBY_STATUS_BOARDS: boolean = false;
export const LOBBY_SHOWCASE: boolean = true;

/** The lobby, of the herdr office and of the visitor office alike. */
export const LOBBY = 'herdr-all';

/** Whether the three hang on `floor`: on every floor but the lobby, and there too while LOBBY_STATUS_BOARDS is on. */
export const statusBoardsOn = (floor: string | null | undefined): boolean => LOBBY_STATUS_BOARDS || floor !== LOBBY;

/** Whether `floor`'s north wall is the showcase wall rather than the whiteboard and the work boards: the lobby's, while LOBBY_SHOWCASE is on. */
export const showcaseOn = (floor: string | null | undefined): boolean => LOBBY_SHOWCASE && floor === LOBBY;
