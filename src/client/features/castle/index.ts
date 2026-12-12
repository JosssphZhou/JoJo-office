/**
 * The castle under the building (shared/castle.ts): the Hand of the King opens the main conversation's
 * card instead of sending out a worker, and a decision in line before the throne opens its text. The
 * other machines' flags and the board of the day are in tables.ts and today.ts, the dungeon's dog cages in
 * kennels.ts.
 */
import { CASTLE_FLOOR, isDecisionId } from '../../../shared/castle';
import type { Ctx } from '../../core/context';
import { hintTitle, key } from '../../core/hint';
import type { Parts } from '../../core/parts';
import { tr } from '../../i18n';
import { store } from '../../state';
import { toast } from '../../ui/dom';
import { openDecision } from './decision';
import { castleKennels } from './kennels';
import { castleTables } from './tables';
import { todayBoard } from './today';

export const inCastle = () => store.floor === CASTLE_FLOOR;

export function installCastle(ctx: Ctx, parts: Pick<Parts, 'staffCard'>) {
  castleTables(ctx);
  todayBoard(ctx);
  castleKennels(ctx);
  let card: ReturnType<typeof openDecision> | undefined;
  ctx.messages.on('castle.decision.doc', (msg) => {
    card?.close();
    card = openDecision(msg, (text, choice) => ctx.net.send({ t: 'castle.decision.resolve', id: msg.id, text, choice }));
  });
  ctx.messages.on('castle.decision.saved', (msg) => { if (card?.id === msg.id) card.saved(msg.ok); });

  /** The Hand of the King, down here: the main conversation, at your left. */
  const hand = {
    hint: () => ({ k: `hand|${store.owl?.workerId ?? ''}`, parts: [hintTitle(tr('Hand of the King')), store.owl ? key('E', tr('Talk to main chat')) : ''] }),
    use: (): void => {
      const id = store.owl?.workerId;
      if (id) parts.staffCard.open(id);
      else toast(tr('Main conversation not found'), 'warn');
    },
  };

  return {
    hand,
    /** E at a decision in line: its whole text. */
    decision: (id: string) => {
      if (isDecisionId(id)) ctx.net.send({ t: 'castle.decision.open', id });
    },
  };
}
