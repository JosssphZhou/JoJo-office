import { visiting } from '../../shared/visitor';
import { tr } from '../../i18n';
/**
 * The boss's computer, on the desk in the loft upstairs (world/office/loft.ts; features/bossoffice/world.ts adds
 * its trimmings). It does one thing, the same standing at it and sitting in the boss's chair:
 *
 *   E  the boss's whole herdr, on a window as big as the office's (herdr.ts), where the server has it on and lets
 *      this page use it. Clicking the monitor does the same, and so does H anywhere J works: in third person the
 *      boss's chair is what you stand at by the desk, and its E sits you down.
 *   J  the browser build of Balatro, in a window over the office, if it has been made here (web.ts). Without the
 *      herdr, E and a click on the monitor open it too.
 *
 * Two more are built but switched off (OTHER_GAMES), because the boss wants Balatro and nothing else on it:
 *
 *   E  Minesweeper (in place of the herdr's E) on the monitor (features/arcade)
 *   U  the Balatro installed on the Mac the office runs on, in its own window. The page only asks the server
 *      (POST /boss/balatro, see server/bossoffice/); the server runs `open -a Balatro`.
 *
 * While nobody is playing, the monitor shows the card table (with Minesweeper on, the two in turn). It is there
 * only where the boss's office is switched on (`AGENT_OFFICE_BOSS_OFFICE=1`).
 */
import { BALATRO_PATH, type BalatroReply } from '../../../shared/bossoffice';
import { LOFT } from '../../../shared/layout';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key } from '../../core/hint';
import type { Arcade } from '../arcade/ui';
import { toast } from '../../ui/dom';
import { createBalatroWeb } from './web';
import { createBossHerdr, type MountTerminal } from './herdr';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    bossoffice: true;
  }
}

export interface BossOfficeDeps {
  /** The Minesweeper on the same monitor. */
  arcade: Arcade;
  /** The live terminal (features/live-terminal), which the boss's herdr is drawn with. */
  terminal: { mount: MountTerminal };
}

/** How close (meters) you must be to the computer for its keys to work: the loft desk's front, or the chair. */
const REACH = 2.2;

/** A second press this soon after the last is ignored: the server answers a launch once, and `open` takes a moment. */
const AGAIN_MS = 1500;

/** The computer's other games, off: E for Minesweeper, and U for the Balatro installed on this Mac. */
export const OTHER_GAMES: { minesweeper: boolean; native: boolean } = { minesweeper: false, native: false };

/** How long the monitor shows one of its two pictures before the other. */
const SWAP_S = 8;

const MESSAGES: Record<NonNullable<BalatroReply['error']> | 'denied', string> = {
  missing: "Balatro is not installed on this computer",
  unsupported: "Balatro can only be opened on a Mac",
  failed: "Balatro did not open. Try again",
  denied: "Opening Balatro is not allowed here",
};

export function installBossOffice(ctx: Ctx, deps: BossOfficeDeps) {
  // Without the boss's office switched on (shared/features.ts) the loft has Minesweeper only and nothing here is built.
  const desk = ctx.office.bossDesk;
  if (!desk) return;

  // ---- Starting the game ------------------------------------------------------------------------------
  let last = 0;
  async function play() {
    if (visiting()) return;
    const now = Date.now();
    if (now - last < AGAIN_MS) return;
    last = now;
    try {
      const res = await fetch(BALATRO_PATH, { method: 'POST' });
      const reply = (await res.json().catch(() => ({}))) as BalatroReply;
      if (res.ok && reply.ok) toast(reply.wasRunning ? tr("🃏 Balatro is already running and is now in front") : tr("🃏 Balatro opened in its own window"));
      else toast(tr(MESSAGES[res.status === 403 ? 'denied' : (reply.error ?? 'failed')]), 'warn');
    } catch {
      toast(tr(MESSAGES.failed), 'warn');
    }
  }

  // ---- Playing it on the screen, when the browser build has been made here --------------------------------------
  const web = createBalatroWeb(ctx);
  const herdr = createBossHerdr(ctx, deps.terminal.mount);
  /** E is the herdr's, where this page may open it. */
  const herdrKey = () => !OTHER_GAMES.minesweeper && herdr.allowed();
  /** At the computer: sitting in the boss's chair, or standing within reach of the desk's front. */
  const atComputer = () => ctx.player.seat?.seatId === 'boss-chair' || (Math.abs(ctx.player.pos.y - LOFT.y) < 1.5 && Math.hypot(ctx.player.pos.x - desk.interactable.x, ctx.player.pos.z - desk.interactable.z) < REACH);
  if (OTHER_GAMES.native) ctx.keys.bind({ code: 'KeyU', when: atComputer, run: () => void play() });
  // J, for Joker, within reach of the desk or in the chair, so the hint and the key agree.
  ctx.keys.bind({ code: 'KeyJ', when: () => web.ready() && atComputer(), run: () => web.open() });

  // H, for herdr, where J works. It's taken before the office's own keys, where H is the help (features/hud).
  // The browser mustn't type it: shown again, the herdr has the keyboard before the key is done (as P and L in input/keyboard.ts).
  ctx.keys.add('emote', (e) => {
    if (e.code !== 'KeyH' || !herdrKey() || !atComputer()) return false;
    e.preventDefault();
    if (!e.repeat) herdr.open();
    return true;
  });

  /** The keys of the computer for the hint bar, after whatever else the hint says. */
  const balatroKeys = () => [...(OTHER_GAMES.native ? [key('U', tr("Play Balatro in its own window"))] : []), ...(web.ready() ? [key('J', tr("Balatro"))] : [])];
  /** Its keys at the boss's chair (features/seating): H for the herdr while you stand there, whose E sits you down (sat in it, E is the herdr's). */
  const chairKeys = () => [...(herdrKey() && ctx.player.seat?.seatId !== 'boss-chair' ? [key('H', 'herdr')] : []), ...balatroKeys()];

  // ---- Using it ---------------------------------------------------------------------------------------
  ctx.interactions.define('bossoffice', {
    reach: 3,
    hint: () => {
      const keys = [...(OTHER_GAMES.minesweeper ? [key('E', tr("Play Minesweeper"))] : herdrKey() ? [key('E', 'herdr')] : []), ...balatroKeys()];
      // Without the browser build, and with the other games off, the computer has nothing to play: it says so.
      if (!keys.length) return { k: 'none', parts: [hintTitle(tr("Boss's computer")), aside(tr("The web version of Balatro isn't built on this computer"))] };
      // With Balatro alone on it, its key is the whole hint.
      return { k: `${web.ready()}|${herdrKey()}`, parts: keys.length > 1 || herdrKey() || OTHER_GAMES.minesweeper || OTHER_GAMES.native ? [hintTitle(tr("Boss's computer")), ...keys] : keys };
    },
    // E, or a click on the monitor.
    use: (_it, k) => {
      if (k !== 'E') return;
      if (OTHER_GAMES.minesweeper) deps.arcade.play();
      else if (herdrKey()) herdr.open();
      else web.open();
    },
  });

  // ---- What the monitor shows ---------------------------------------------------------------------------------
  // features/arcade gave the monitor Minesweeper; with it on, it's shown half the time, and the card table the other half.
  const mat = desk.screen.material;
  const mines = mat.map;
  ctx.ticks.add('world', () => {
    const cards = !OTHER_GAMES.minesweeper || Math.floor(performance.now() / 1000 / SWAP_S) % 2 === 1;
    const want = cards ? desk.idle.texture : mines;
    if (mat.map !== want) mat.map = want;
    if (cards) desk.idle.tick(performance.now() / 1000);
  });

  // Debug handle, for checking the computer from the console and in screenshots.
  (window as any).__bossOffice = { play, desk, web, herdr };
  // Sat in the boss's chair, E is the herdr's too (features/seating): in third person the chair is what you stand at.
  return { keys: chairKeys, minesweeper: () => OTHER_GAMES.minesweeper, herdr: () => (herdrKey() ? herdr.open : null) };
}
