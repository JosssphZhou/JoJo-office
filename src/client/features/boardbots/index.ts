import { tr } from '../../i18n';
/**
 * The three board robots in a herdr floor (the Issues, PR and Task queue kiosks by the north wall).
 * They can't start workers or touch GitHub from here, so they show the floor's real work instead: its
 * open pull requests, its open issues and its dispatched tasks. Walk up and press E, or click one, and
 * a read-only list opens (ui.ts). The bubble over each says so, and so does the hint bar. In the
 * native office the robots keep taking requests (features/workers/actions.ts).
 */
import { STATION_AGENT, type StationKind } from '../../../shared/layout';
import type { Ctx, Hint } from '../../core/context';
import { hintTitle, key } from '../../core/hint';
import type { Worker } from '../../world/character';
import type { DeskView } from '../../world/types';
import { observerFloor } from '../../shared/hiring';
import { STATION_INFO } from '../../core/stations';
import { store } from '../../state';
import { botCopy } from './copy';
import { openBotWindow } from './ui';

export interface BoardBotsDeps {
  /** The board robots standing by their boards in the world you're in (see core/worlds.ts). */
  idleAgents(): readonly { model: Worker; view: DeskView }[];
  /** Opens an employee's staff card (see features/staffcard). */
  openCard(workerId: string): void;
}

export function installBoardBots(ctx: Ctx, deps: BoardBotsDeps) {
  /** Gives each robot the words for what it does here: the herdr floors' list, or in the native office its original offer. */
  const given = new WeakMap<Worker, boolean>();
  function words() {
    const here = observerFloor();
    for (const a of deps.idleAgents()) {
      const kind = a.view.def.station as StationKind | undefined;
      if (!kind || given.get(a.model) === here) continue;
      given.set(a.model, here);
      const bot = botCopy(kind);
      a.model.setName(here ? bot.name : STATION_AGENT[kind].name);
      a.model.setTask(here ? { name: bot.bubble, summary: '' } : { name: STATION_INFO[kind].offer, summary: '' });
    }
  }
  // The floors arrive after the robots are made, and each floor is a different kind of place.
  store.on('floor', words);
  store.on('floors', words);
  words();

  return {
    /** The hint bar at a robot's kiosk in a herdr floor. */
    hint(kind: StationKind): Hint {
      const bot = botCopy(kind);
      return { k: `bot|${kind}`, parts: [hintTitle(bot.name), key('E', tr("Open"))] };
    },
    /** E at a robot's kiosk in a herdr floor, or at its board while the kiosks are down (see BOARD_KIOSKS). */
    open(kind: StationKind) {
      openBotWindow(kind, { openCard: deps.openCard });
    },
  };
}
