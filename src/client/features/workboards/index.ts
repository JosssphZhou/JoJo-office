// The three boards on the north wall as our own work (features.workBoards, shared/workboards.ts): pending
// decisions on the left, what is in progress in the middle, what went live on the right. The page reads them
// from the server every few seconds (a visitor's are the demo's) and draws them on canvases that take the
// place of the issues, task queue and PR boards' faces. A card that comes up is pressed on; a task that
// went live flies from the middle board to the right one (fly.ts).
import type * as THREE from 'three';
import { WORK_BOARDS_PATH, WORK_BOARDS_POLL_MS, WORK_BOARD_KINDS, type WorkBoardKind, type WorkBoards, type WorkCard } from '../../../shared/workboards';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { store } from '../../state';
import { visiting } from '../../shared/visitor';
import { fly, type Flight } from './fly';
import { WorkBoardTexture } from './draw';

/** Which board on the wall each one takes the place of. */
export const WALL: Record<WorkBoardKind, 'issues' | 'queue' | 'pulls'> = { decisions: 'issues', doing: 'queue', shipped: 'pulls' };

export interface WorkBoardsDeps {
  /** Puts these textures on the three boards' faces, in every world (see features/boards). */
  setWallFaces(faces: Partial<Record<'issues' | 'queue' | 'pulls', THREE.Texture>>): void;
}

export function installWorkBoards(ctx: Ctx, deps: WorkBoardsDeps) {
  if (!features.workBoards) return;
  const boards = Object.fromEntries(WORK_BOARD_KINDS.map((k) => [k, new WorkBoardTexture(k)])) as Record<WorkBoardKind, WorkBoardTexture>;
  deps.setWallFaces(Object.fromEntries(WORK_BOARD_KINDS.map((k) => [WALL[k], boards[k].texture])));
  for (const b of Object.values(boards)) b.draw(performance.now());

  let last: WorkBoards | undefined;
  let floor: string | null | undefined;
  const flights = new Set<{ flight: Flight; key: string }>();

  /** Whether the board's face is up where it can be seen (not put away for the view from above). */
  function shown(face: THREE.Object3D): boolean {
    for (let o: THREE.Object3D | null = face; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  function take(next: WorkBoards) {
    const now = performance.now();
    // The first read on a floor puts the cards up as they are; after that, what is new is pressed on.
    const quiet = !last;
    const before = last;
    last = next;
    // What went live out of a card that is on the in-progress board flies across instead of being pressed on.
    const going: { card: WorkCard; from: WorkCard; at: { x: number; y: number } }[] = [];
    if (before) {
      const was = new Set(before.shipped.map((c) => c.key));
      for (const s of next.shipped) {
        if (was.has(s.key) || !s.from) continue;
        const at = boards.doing.where(s.from);
        const from = boards.doing.card(s.from);
        if (at && from) going.push({ card: s, from, at });
      }
    }
    boards.decisions.set(next.decisions, now, quiet);
    boards.doing.set(next.doing, now, quiet);
    boards.shipped.set(next.shipped, now, quiet);
    const w = ctx.world();
    const start = w.boardMeshes.queue;
    const end = w.boardMeshes.pulls;
    for (const g of going) {
      const to = boards.shipped.where(g.card.key);
      if (!to || !shown(start) || !shown(end)) continue;
      boards.shipped.hold(g.card.key, true, now);
      ctx.sound.paper();
      flights.add({ flight: fly(ctx.scene, { face: start, at: g.at }, { face: end, at: to }, g.from, g.card, now), key: g.card.key });
    }
  }

  async function load() {
    const asked = store.floor;
    if (visiting() && !asked) return;
    if (asked !== floor) {
      floor = asked;
      last = undefined;
    }
    try {
      const res = await fetch(`${WORK_BOARDS_PATH}?floor=${encodeURIComponent(asked ?? '')}`, { cache: 'no-store' });
      if (!res.ok || asked !== store.floor) return;
      take((await res.json()) as WorkBoards);
    } catch {
      // keep what the boards show
    }
  }

  ctx.ticks.add('world', () => {
    const now = performance.now();
    for (const f of flights) {
      if (f.flight.step(now)) continue;
      flights.delete(f);
      boards.shipped.hold(f.key, false, now);
      ctx.sound.ding('done');
    }
    for (const b of Object.values(boards)) if (b.busy(now)) b.draw(now);
  });
  // Times on the shipped cards ("5 分钟前") move on even when nothing new comes in.
  window.setInterval(() => {
    if (!document.hidden) boards.shipped.draw(performance.now());
  }, 30_000);
  store.on('floor', () => void load());
  window.setInterval(() => {
    if (!document.hidden && !flights.size) void load();
  }, WORK_BOARDS_POLL_MS);
  void load();
  return {
    /** The pending decisions on the left board as last read for this floor; none before the first read (see features/king-reactions). */
    decisions: (): readonly WorkCard[] | undefined => last?.decisions,
  };
}
