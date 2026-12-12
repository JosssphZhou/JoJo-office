import { DORAEMON_AREA } from '../../../shared/doraemon';
import { CABINET, DESK_BY_ID, WHITEBOARD } from '../../../shared/layout';
import { features } from '../../core/features';
import type { WorkerInfo } from '../../../shared/protocol';

// Keep the desks and the bean bags nearest them within the default overview.
// Perspective foreshortening needs a margin beyond the room's floor footprint.
const north = -11.1;
const south = 7.9;
export const overviewFrame = {
  target: [-5.5, 0, (north + south) / 2] as const,
  span: { x: 23, z: south - north },
};
/**
 * The lobby's frame with Courier on: a little wider and further east, so his patch beside the main aisle
 * (DORAEMON_AREA) is in the picture down to its south end, and the machine room on the west wall still is.
 */
export const doraemonLobbyFrame = {
  target: [-5, 0, (north + south) / 2] as const,
  span: { x: 29, z: south - north },
};
/** The frame the lobby is watched in. */
export const lobbyFrame = features.doraemon ? doraemonLobbyFrame : overviewFrame;

/**
 * The info band north of the table, as places the frame keeps in view: in front of the Linear whiteboard
 * and of the dispatcher (shared/flow.ts), so a small team's picture still shows what it's working from.
 */
const INFO_IN_VIEW = [
  { x: WHITEBOARD.x, z: WHITEBOARD.z + 1.5 },
  { x: CABINET.x, z: CABINET.z + 1.5 },
];

/** Frame the occupied rows and the info band north of them: a small team stays readable, and added rows never leave the picture. */
export function projectFrame(workers: Iterable<WorkerInfo>) {
  const people = [...workers].flatMap(w => { const d = DESK_BY_ID.get(w.deskId); return d ? [d] : []; });
  if (!people.length) return undefined;
  // Courier's patch of floor, when he's on, so a small team's overview still has him in it.
  const doraemon = features.doraemon ? [{ x: DORAEMON_AREA.minX, z: DORAEMON_AREA.minZ }, { x: DORAEMON_AREA.maxX, z: DORAEMON_AREA.maxZ }] : [];
  const seats = [...people, ...INFO_IN_VIEW, ...doraemon];
  const minX = Math.min(...seats.map(d => d.x)), maxX = Math.max(...seats.map(d => d.x));
  const minZ = Math.min(...seats.map(d => d.z)), maxZ = Math.max(...seats.map(d => d.z));
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, span: { x: Math.max(12, maxX - minX + 9), z: Math.max(12, maxZ - minZ + 10) } };
}
