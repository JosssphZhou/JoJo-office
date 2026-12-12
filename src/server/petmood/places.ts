import { DESK_BY_ID, ELEVATOR, ELEVATOR_FRONT } from '../../shared/layout.js';
import { nearestWalkable, walkable, type Pt } from '../../shared/nav.js';
import { inArea, type Area } from '../../shared/pets.js';
import type { PetPlace } from '../../shared/petmood.js';
import { SERVER_ROOM, SERVER_ROOM_FLOOR } from '../../shared/serverroom.js';
import type { WorkerInfo } from '../../shared/protocol.js';
import type { PetTarget } from './order.js';

// Where JEV can send a pet. Every spot comes from the building's own layout (a desk by its worker's id,
// the rooms by their constants), so a desk that moves or a room that is rebuilt takes the pets with it.

export interface PlaceEnv {
  floorId: string;
  wing: number;
  /** The part of the floor a pet may be in (a floor only the overview watches). */
  stay?: Area;
}

/** A spot just outside a door or in front of a room, if there's open floor there and the pets may go. */
function spot(env: PlaceEnv, at: Pt, face: number): PetTarget | undefined {
  const p = walkable(at[0], at[1], env.wing) ? at : nearestWalkable(at, env.wing);
  if (Math.hypot(p[0] - at[0], p[1] - at[1]) > 1.5) return undefined;
  if (env.stay && !inArea(env.stay, p[0], p[1])) return undefined;
  return { at: p, face };
}

function deskOf(env: PlaceEnv, w: WorkerInfo | undefined): PetTarget | undefined {
  const desk = w && DESK_BY_ID.get(w.deskId);
  if (!w || !desk || desk.beanbag || desk.station) return undefined;
  if (env.stay && !inArea(env.stay, desk.x, desk.z)) return undefined;
  return { desk: desk.id, workerId: w.id };
}

/** The target for a place on this floor, or undefined when the floor has no such place now. 'stay' has none: it's where it is. */
export function targetOf(env: PlaceEnv, place: PetPlace, waiting?: WorkerInfo, busy?: WorkerInfo): PetTarget | undefined {
  switch (place) {
    case 'waiting_desk':
      return deskOf(env, waiting);
    case 'busy_desk':
      return deskOf(env, busy);
    // Where the boss comes in: the elevator's doors, facing them.
    case 'door':
      return spot(env, [ELEVATOR.x, ELEVATOR_FRONT + 1.1], Math.PI);
    // The boss's office is up in the loft now, and the pets don't climb the stairs.
    case 'boss_office':
      return undefined;
    case 'server_room':
      return env.floorId === SERVER_ROOM_FLOOR ? spot(env, [SERVER_ROOM.x, SERVER_ROOM.z + SERVER_ROOM.rackD / 2 + 0.9], Math.PI) : undefined;
    case 'sofa':
      return env.stay ? undefined : { sofa: true };
    default:
      return undefined;
  }
}

/** The places JEV may choose from on this floor now. */
export function placesFor(env: PlaceEnv, waiting?: WorkerInfo, busy?: WorkerInfo): PetPlace[] {
  const out: PetPlace[] = ['stay'];
  for (const p of ['waiting_desk', 'busy_desk', 'door', 'boss_office', 'sofa', 'server_room'] as const) if (targetOf(env, p, waiting, busy)) out.push(p);
  return out;
}
