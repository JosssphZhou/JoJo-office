// The meeting room while the office watches herdr: the grilling panes (see shared/grill-room.ts), asked
// for from the office every few seconds. The office seats each at its floor's meeting table as its own
// desk, so it walks in from the elevator and sits down by itself; this paints the room's board and the
// panel by its door with what each is about (grill-board.ts), and while the boss's keyboard is in one
// of them in herdr, sits the boss across the table from it.
import { tr } from '../../i18n';
import { lookFromSeed } from '../../../shared/avatar';
import { BOSS_CHAIRS, grillsOn, type Grill, type GrillReply, type GrillState } from '../../../shared/grill-room';
import { deskSeat } from '../../../shared/layout';
import type { Ctx, Hint } from '../../core/context';
import { features } from '../../core/features';
import { aside, hintTitle, key } from '../../core/hint';
import { noOutline } from '../../core/outline';
import type { Parts } from '../../core/parts';
import { observing } from '../../shared/hiring';
import { store } from '../../state';
import { clip } from '../../ui/dom';
import { openTerminal } from '../../ui/terminal-loader';
import { Person } from '../../world/character';
import { crownIfKing } from '../../world/character/person-king';
import { GrillBoardTexture, GrillSignTexture } from './grill-board';

/** How often the page asks the office who is in the room, and how often the boards' times move on. */
const ASK_MS = 3000;
const CLOCK_MS = 30_000;
/** How high the boss's hips are in a meeting chair. */
const HIPS = 0.47;

export type GrillParts = Pick<Parts, 'boards' | 'worlds'>;

export function grillRoom(ctx: Ctx, parts: GrillParts) {
  let state: GrillState = { v: '', grills: [] };
  const board = new GrillBoardTexture();
  const sign = new GrillSignTexture();
  const here = (): Grill[] => grillsOn(state, store.floor);
  function paint() {
    if (!dressed) return;
    board.render(here());
    sign.render(here());
  }
  /** Once the office turns out to be watching herdr, the room's board and panel are the grilling panes'. */
  let dressed = false;
  function dress() {
    if (dressed || !observing()) return;
    dressed = true;
    parts.boards.setMeetingFaces(board.texture, sign.texture);
    paint();
    void ask();
  }

  // ---- The boss across the table ---------------------------------------------------------------------
  let boss: { person: Person; chair: string } | undefined;
  /** The boss as everyone sees him: his own look when he's in the office, crowned if the office crowns him. */
  function bossFigure(): Person {
    const name = features.king || tr('Boss');
    const peer = [...store.peers.values()].find((p) => p.name.trim() === name);
    const person = new Person(name, peer?.color ?? '#c98a1b', peer?.look ?? lookFromSeed(name));
    person.setCostume(store.theme.active);
    crownIfKing(person, name, peer?.look ?? lookFromSeed(name));
    noOutline(person.root);
    return person;
  }
  function seatBoss() {
    const g = observing() && parts.worlds.inOffice() ? here().find((x) => x.boss && !x.done && x.chair && BOSS_CHAIRS[x.chair]) : undefined;
    const chair = g?.chair ? BOSS_CHAIRS[g.chair] : undefined;
    if (boss?.chair === chair) return;
    if (boss) ctx.scene.remove(boss.person.root);
    boss = undefined;
    const view = chair ? ctx.world().desks.get(chair) : undefined;
    if (!chair || !view) return;
    const person = bossFigure();
    const at = deskSeat(view.def, 0.85);
    person.root.position.set(at.x, 0, at.z);
    person.root.rotation.y = view.def.rotY + Math.PI;
    person.sit(HIPS);
    ctx.scene.add(person.root);
    boss = { person, chair };
  }
  ctx.ticks.add('others', ({ dt, t }) => boss?.person.update(dt, t, false, false));

  // ---- Asking the office -----------------------------------------------------------------------------
  let asking = false;
  async function ask() {
    if (asking || !observing() || document.hidden) return;
    asking = true;
    try {
      const res = await fetch(`/meetings/grills${state.v ? `?v=${state.v}` : ''}`, { cache: 'no-store', credentials: 'same-origin' });
      if (res.ok) {
        const reply = (await res.json()) as GrillReply;
        if (!('same' in reply)) {
          state = reply;
          paint();
          seatBoss();
        }
      }
    } catch {
      // the office is away for a moment: the room keeps what it has
    } finally {
      asking = false;
    }
  }
  setInterval(() => void ask(), ASK_MS);
  setInterval(paint, CLOCK_MS);
  document.addEventListener('visibilitychange', () => void ask());
  store.on('floors', dress);
  store.on('floor', () => {
    paint();
    seatBoss();
  });

  /** What the hint bar says at the room's table, board and door: what it's about, and E for the pane's terminal. */
  function hint(): Hint {
    const list = here();
    const topics = list.map((g) => g.topic).join(' ');
    return { k: `grill|${state.v}|${store.floor}`, parts: [hintTitle(tr('Meeting room')), ...(topics ? [aside(clip(topics, 50))] : []), ...(list.length ? [key('E', tr('Terminal'))] : [])] };
  }
  /** E there: the terminal of the grilling pane the boss is in, else the first one's. */
  function open() {
    const list = here();
    const g = list.find((x) => x.boss) ?? list[0];
    if (g && store.workers.has(g.workerId)) openTerminal(ctx.net, g.workerId);
  }

  // Debug handle, for checking the room from the console and in screenshots.
  (window as unknown as Record<string, unknown>).__grillRoom = { state: () => state, ask, board, sign, boss: () => boss?.chair };

  return { hint, open };
}

