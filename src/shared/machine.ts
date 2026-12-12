// What the office's machine says (see MachineState), for the hire dialogs, the queue and the monitor on the wall.

import type { MachineState } from './protocol.js';

/** The office has as many workers as it takes. */
export function officeFull(s: MachineState): boolean {
  return s.limit !== undefined && s.workers >= s.limit;
}
