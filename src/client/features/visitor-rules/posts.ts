// Where Security and the sign stand at the foot of the stairs up to the boss's office (world.ts draws
// them there), and the barrier a visitor is stopped by, as plain boxes on the floor. The guard stands
// in the centre of the approach and steps aside for the signed-in boss.
import { STAIRS } from '../../../shared/layout';

import { GUARD_POST, GUARD_HALF_WIDTH, GUARD_HALF_DEPTH } from '../../../shared/guard-greeting';
export { GUARD_POST, GUARD_SIDE } from '../../../shared/guard-greeting';
/** Beside the open-side rail; the whole plaque is outside the stair approach and far from the wall. */
export const SIGN = { x: STAIRS.fromX + 0.3, z: STAIRS.minZ - 1.1, height: 1.2 } as const;

const SIGN_R = 0.2;
/** What you bump into round the guard on its post, and round the sign's foot. */
export const GUARD_BOX = { minX: GUARD_POST.x - GUARD_HALF_DEPTH, maxX: GUARD_POST.x + GUARD_HALF_DEPTH, minZ: GUARD_POST.z - GUARD_HALF_WIDTH, maxZ: GUARD_POST.z + GUARD_HALF_WIDTH } as const;
export const SIGN_BOX = { minX: SIGN.x - SIGN_R, maxX: SIGN.x + SIGN_R, minZ: SIGN.z - SIGN_R, maxZ: SIGN.z + SIGN_R } as const;
/** Across the bottom step, the whole width of the stairs: put up for a visitor only (see setBarrier). */
export const BARRIER = { minX: STAIRS.fromX - 0.05, maxX: STAIRS.fromX + 0.25, minZ: STAIRS.minZ, maxZ: STAIRS.maxZ } as const;
