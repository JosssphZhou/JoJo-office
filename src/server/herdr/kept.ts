import type { Floor } from '../floor.js';
import type { Ctx } from '../office/context.js';
import { workedMs } from '../workers/clock.js';
import { CASTLE_FLOOR, planOn } from '../../shared/castle.js';
import { todaysJail } from './castle.js';
import type { JailState, WorkerInfo } from '../../shared/protocol.js';

/**
 * A closed pane's worker, on a map that keeps whoever's sent home (the station blows them out of its
 * airlock, the castle locks them up): it's kept on its floor, as one sent home there would be, so the
 * floor watches it marched off instead of walking out with its box. On the office it just walks out.
 */
export function keptOnClose(ctx: Ctx, floor: Floor, info: WorkerInfo): { jail?: JailState } {
  if (info.meeting || !planOn(ctx.maps, floor.id).sendHome?.keeps) return {};
  return { jail: floor.jail.add({ ...info, workedMs: workedMs(info) }) };
}

/**
 * A pane that was closed opened again (the same worker id is back in herdr): it's let out of every
 * floor's dungeon, so it's only at its desk, and whoever's on that floor sees the cell empty.
 */
export function releaseOnReturn(ctx: Ctx, id: string): void {
  for (const floor of ctx.floors.values()) {
    if (!floor.jail.release(id)) continue;
    const jail = floor.jail.state();
    ctx.toFloor(floor, { t: 'jail.update', jail: floor.id === CASTLE_FLOOR ? todaysJail(jail) : jail });
  }
}
