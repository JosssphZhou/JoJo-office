// Whether the board agents' kiosks are put up (STATIONS in ./layout.ts), on the office's floors and on every
// map of its own. Off in this office: its issues and pull requests are handled from the main conversation,
// so the kiosks would be a second way in. The boards they stand by stay, and E at one opens its list.
import { STATIONS, type DeskDef } from './layout.js';

export const BOARD_KIOSKS: boolean = false;

/** The kiosks on the floor: STATIONS, or none while BOARD_KIOSKS is off. STATIONS keeps where each would stand. */
export const PLACED_STATIONS: DeskDef[] = BOARD_KIOSKS ? STATIONS : [];
