import { CASTLE_FLOOR } from '../../shared/castle.js';
import type { Ctx } from '../office/context.js';
import { herdrSource } from '../herdr.js';
import { isHerdr } from '../herdr/mode.js';
import { keyFromEnv } from '../petmood/jev.js';
import { httpAskFirst, type AskFirst } from './ask.js';
import { WaitingFirst, type WaitingFirstEnv } from './watch.js';

export { WaitingFirst } from './watch.js';

/**
 * Who to answer first when several workers on a floor have their hands up, if the office is set to ask:
 * `AGENT_OFFICE_WAITING_FIRST=1`. Off by default. It asks the pets' model with the pets' key
 * (`OPENROUTER_API_KEY`, or what `AGENT_OFFICE_PET_JEV_KEY_COMMAND` prints), endpoint and model, which
 * `AGENT_OFFICE_WAITING_FIRST_URL` and `AGENT_OFFICE_WAITING_FIRST_MODEL` can change.
 */
export function createWaitingFirst(env: WaitingFirstEnv, config: NodeJS.ProcessEnv = process.env, ask?: AskFirst): WaitingFirst | undefined {
  if (config.AGENT_OFFICE_WAITING_FIRST !== '1') return undefined;
  const url = config.AGENT_OFFICE_WAITING_FIRST_URL || config.AGENT_OFFICE_PET_JEV_URL || undefined;
  const model = config.AGENT_OFFICE_WAITING_FIRST_MODEL || config.AGENT_OFFICE_PET_JEV_MODEL || undefined;
  return new WaitingFirst(env, { ask: ask ?? httpAskFirst({ url, model, key: keyFromEnv(config) }) });
}

export interface WaitingFirstStart {
  env?: NodeJS.ProcessEnv;
  ask?: AskFirst;
}

const active = new WeakMap<Ctx, WaitingFirst>();
/** The building's watch, when it is on. */
export const waitingFirstSource = (ctx: Ctx) => active.get(ctx);

/** Watches every floor (the castle's line of decisions isn't one) and tells each its pick. Returns what stops it. */
export function startWaitingFirst(ctx: Ctx, opts: WaitingFirstStart = {}): () => void {
  const watch = createWaitingFirst(
    {
      floors: () =>
        [...ctx.floors.values()]
          .filter((f) => f.id !== CASTLE_FLOOR)
          .map((f) => ({ id: f.id, workers: () => (isHerdr(ctx.cfg) ? herdrSource(ctx).workers(f) : f.workers.list()) })),
      send: (floorId, workerId) => {
        const floor = ctx.floors.get(floorId);
        if (floor) ctx.toFloor(floor, { t: 'waiting.first', floorId, workerId });
      },
    },
    opts.env,
    opts.ask,
  );
  if (!watch) return () => {};
  active.set(ctx, watch);
  watch.start();
  return () => {
    watch.stop();
    active.delete(ctx);
  };
}
