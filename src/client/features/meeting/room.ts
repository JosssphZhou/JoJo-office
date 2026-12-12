// The review desk while the office watches herdr: the reviews under way (see shared/meeting-room.ts),
// asked for from the office every few seconds and shown four ways. The screen on the project floors'
// review desk (shared/review-desk.ts) says what the review at the desk is and where it stands
// (room-board.ts). Its reviewer leaves the long table and sits at the desk (room-seats.ts). A card in
// the corner says the same in a line, from any floor. And E at the desk, or a click on the card, opens
// the window (room-window.ts). The meeting room is the grilling panes' (grill.ts).
//
// Nothing here writes: a person in the window opens their staff card or their terminal, a file opens
// to read. With no task folders named (features.meetingRoom is off) the screen says so and that is all.
import { tr } from '../../i18n';
import type { RoomMeeting, RoomReply, RoomState } from '../../../shared/meeting-room';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { hintTitle, key } from '../../core/hint';
import type { Hint } from '../../core/context';
import type { Parts } from '../../core/parts';
import { observing } from '../../shared/hiring';
import { store } from '../../state';
import { $, clip, h, modalOpen } from '../../ui/dom';
import { withIcon } from '../../ui/kit';
import { openTerminal } from '../../ui/terminal-loader';
import { RoomBoardTexture } from './room-board';
import * as THREE from 'three';
import { LOBBY_FLOOR, elapsed, phaseText, phaseTone, roomLine, roomView, roundText, sinceOf } from './room-logic';
import { RoomSeats } from './room-seats';
import { openRoomWindow, toneTag } from './room-window';

/** How often the page asks the office what is in the room. */
const ASK_MS = 3000;
/** How long after you arrive on a floor its people are put straight in their chairs. */
const SETTLE_MS = 2500;

export type RoomParts = Pick<Parts, 'views' | 'staffCard' | 'worlds'>;

/** Sets the room up as the reviews' (features/meeting/index.ts calls it, with the meeting feature's own install). */
export function herdrRoom(ctx: Ctx, parts: RoomParts) {
  let state: RoomState = { on: false };
  const watchers = new Set<() => void>();
  const floorName = (id: string | undefined): string => store.floors.find((f) => f.id === id)?.name ?? '';
  const words = {
    get floor() {
      return store.floor;
    },
    floorName,
  };

  // ---- The review desk and its screen --------------------------------------------------------------
  const board = new RoomBoardTexture();
  const desk = ctx.office.reviewDesk;
  const screen = desk.screen.material as THREE.MeshBasicMaterial;
  screen.map = board.texture;
  screen.needsUpdate = true;
  function paint() {
    board.render(state, words);
  }
  /** Once the office turns out to be watching herdr, the review desk is there to read. */
  let dressed = false;
  function dress() {
    if (dressed || !observing()) return;
    dressed = true;
    paint();
    void ask();
  }
  /** The desk is up on the project floors of an office watching herdr; the lobby has no reviews. */
  ctx.ticks.add('world', () => {
    const on = observing() && !!store.floor && store.floor !== LOBBY_FLOOR;
    if (desk.group.visible !== on) desk.group.visible = on;
    desk.use.off = !on;
  });

  // ---- The card in the corner ----------------------------------------------------------------------
  const cardTop = h('span.room-card-top');
  const cardTitle = h('span.room-card-title');
  const cardMeta = h('span.room-card-meta');
  const card = h('button.room-card.ui-glass.hidden', { type: 'button', title: tr('Open the review desk'), onclick: () => open() }, cardTop, cardTitle, cardMeta);
  // Last in the side column, under whatever panels are open, never over them (see room.css).
  $('side').append(card);
  function drawCard() {
    const view = state.on && observing() ? roomView(state, store.floor) : undefined;
    const on: RoomMeeting | undefined = view?.table ?? view?.also[0];
    card.classList.toggle('hidden', !view || !view.all.length);
    if (!view || !state.on) return;
    cardTop.replaceChildren(h('span.room-card-name', {}, ...withIcon('meeting', tr('Review desk'), { size: 13 })), toneTag(on ? phaseText(on.phase) : tr('Free'), on ? phaseTone(on.phase) : 'neutral'));
    cardTitle.textContent = on ? on.title : roomLine(state, store.floor);
    const others = view.also.length - (view.table ? 0 : 1);
    // From the lobby the card speaks for the whole building: which floor the review is on comes first.
    // Each piece in one piece: in the side column's width the line wraps between them, never inside "1 分钟".
    cardMeta.replaceChildren(...(on ? [view.table ? '' : floorName(on.floor), roundText(on.round), elapsed(state.now - sinceOf(on)), others > 0 ? `+${others}` : ''] : []).filter(Boolean).map((t) => h('span', {}, t)));
    cardMeta.classList.toggle('hidden', !on);
  }

  // ---- Who sits at the table -----------------------------------------------------------------------
  const seats = new RoomSeats({
    scene: ctx.scene,
    desk: (id) => ctx.world().desks.get(id),
    figure: (id) => {
      const v = parts.views.workerViews.get(id);
      const w = store.workers.get(id);
      return v && w ? { model: v.model, home: w.deskId } : undefined;
    },
    seatOf: (anchor) => {
      for (const d of ctx.world().desks.values()) if (d.seatAnchor === anchor) return d;
      return undefined;
    },
    ground: (x, z, y) => parts.worlds.groundHere(x, z, y),
    step: (x, y, z) => ctx.sound.stepAt(x, z, y),
    wing: () => parts.worlds.officeWing(),
    takeOver: (model) => parts.views.arrivals.forget(model),
  });
  /** The review whose reviewers sit at this floor's review desk. */
  function atTable(): RoomMeeting | undefined {
    if (!state.on || !observing() || !parts.worlds.inOffice() || !store.floor) return undefined;
    const id = state.tables[store.floor];
    return state.meetings.find((m) => m.id === id);
  }
  /** Until when (performance.now()) whoever the room seats is put in a chair with no walk: you've just arrived on the floor, and they were there already. */
  let settledBy = Infinity;
  function seat() {
    const want = new Map<string, string>();
    for (const s of atTable()?.seats ?? []) if (s.chair && s.floor === store.floor && store.workers.has(s.workerId)) want.set(s.workerId, s.chair);
    seats.set(want, performance.now() < settledBy);
  }

  // ---- Asking the office ---------------------------------------------------------------------------
  let asking = false;
  async function ask() {
    if (asking || !features.meetingRoom || !observing() || document.hidden) return;
    asking = true;
    try {
      const res = await fetch(`/meetings/room${state.on ? `?v=${state.v}` : ''}`, { cache: 'no-store', credentials: 'same-origin' });
      if (res.ok) {
        const reply = (await res.json()) as RoomReply;
        if (!('same' in reply)) {
          // The room's first word since the page opened: a moment for the floor to settle, then people walk.
          if (!state.on && reply.on && settledBy === Infinity) settledBy = performance.now() + SETTLE_MS;
          state = reply;
          changed();
        }
      }
    } catch {
      // the office is away for a moment: the room keeps what it has
    } finally {
      asking = false;
    }
  }
  function changed() {
    paint();
    drawCard();
    seat();
    for (const fn of watchers) fn();
  }
  setInterval(() => void ask(), ASK_MS);
  document.addEventListener('visibilitychange', () => void ask());

  store.on('floors', () => {
    dress();
    paint();
    drawCard();
  });
  // Another floor: its people come with it, already where they are.
  store.on('floor', () => {
    seats.clear();
    if (state.on) settledBy = performance.now() + SETTLE_MS;
    paint();
    drawCard();
    void ask();
  });
  store.on('workers', seat);
  // Desks built after their people arrived (see syncPlan in features/workers/views.ts): seat them now.
  store.on('floorPlan', seat);
  // Someone's pane closed while they were at the table: back at their own desk first, where packing up starts.
  ctx.messages.on('worker.remove', (m) => seats.release(m.workerId), 'before');
  ctx.ticks.add('others', ({ dt }) => seats.update(dt));

  // ---- The window ----------------------------------------------------------------------------------
  function open(pick?: string) {
    if (!observing() || modalOpen()) return;
    openRoomWindow(
      {
        state: () => state,
        watch: (fn) => (watchers.add(fn), () => void watchers.delete(fn)),
        floor: () => store.floor,
        floorName,
        here: (id) => store.workers.has(id),
        openCard: (id) => parts.staffCard.open(id),
        openTerminal: (id) => openTerminal(ctx.net, id),
      },
      pick,
    );
    void ask();
  }

  /** What the hint bar says at the review desk. */
  function hint(): Hint {
    const line = roomLine(state, store.floor);
    return { k: `${state.on ? state.v : 'off'}|${line}`, parts: [hintTitle(tr('Review desk')), ...(state.on ? [key('E', tr('Open'))] : [])] };
  }

  // Debug handle, for checking the room from the console and in screenshots.
  (window as unknown as Record<string, unknown>).__meetingRoom = { state: () => state, ask, open, seats, board };

  return { hint, open: () => (state.on ? open() : undefined), walkers: () => seats.positions() };
}
