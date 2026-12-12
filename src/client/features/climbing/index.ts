import { tr, trf } from '../../i18n';
/**
 * The west-wall ladder between floors, through its floor and ceiling hatches.
 */
import { LADDER, WALL_HEIGHT } from '../../../shared/layout';
import type { FloorInfo } from '../../../shared/protocol';
import { Climber, type Arrival, type Grip, type Way } from './controller';
import type { Ctx } from '../../core/context';
import { builtFloors } from '../../core/floors';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { DESK_KEYS } from '../../interaction';
import { store } from '../../state';
import { h, toast } from '../../ui/dom';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    ladder: true;
  }
}

export interface ClimbingDeps {
  /** Through the ceiling up the ladder, or through the floor down one (see travel in core/travel.ts). */
  travel(floorId: string, how: Grip, at: Arrival): void;
  /** Up off whatever you're sitting on (see features/seating). */
  standUp(): void;
  /** Stops a walk over to someone, if you're on one. */
  stopWalking(): void;
}

export function installClimbing(ctx: Ctx, deps: ClimbingDeps) {
  const { office } = ctx;
  /** The floor above yours (1) or below it (-1), if there is one. */
  function floorThere(way: Way): FloorInfo | undefined {
    const floors = builtFloors();
    const i = floors.findIndex((f) => f.id === store.floor);
    return i < 0 ? undefined : floors[i + way];
  }
  const climber = new Climber(ctx.player, {
    floorThere: (way) => floorThere(way)?.name,
    travel: (way, how, at) => {
      const f = floorThere(way);
      if (f) deps.travel(f.id, how, at);
      else climber.abort();
    },
    sound: (kind) => {
      const sound = ctx.sound;
      if (kind === 'grab') sound.rung(true);
      else if (kind === 'rung') sound.rung();
      else if (kind === 'bonk') {
        sound.bonk();
        toast(trf("🔝 {0} is the top floor — the hatch won't budge", store.currentFloor()?.name ?? tr("This")));
      }
    },
    done: () => ctx.hint.invalidate(),
  });
  ctx.activities.add({
    id: 'climber',
    active: () => climber.active,
    // Off the ladder for anything but walking over to someone (that waits till you're off, see walkTick).
    stop: (why) => {
      if (why !== 'walk') climber.abort();
    },
    // On the ladder, E gets you off it (and nothing else is in reach); W, S and Space climb.
    key: (e) => {
      if (e.code !== 'KeyE' && e.code !== 'KeyF' && !(e.code in DESK_KEYS)) return false;
      if (e.code === 'KeyE') climber.letGo();
      return true;
    },
    hint: (el) => renderClimbHint(el),
  });
  office.stack.onHatch = (where, open) => ctx.sound.hatch({ x: LADDER.x + 0.3, y: where === 'floor' ? 0 : WALL_HEIGHT, z: LADDER.z }, open);

  /** E at the ladder: onto it, facing the wall. */
  function grabLadder() {
    if (ctx.trip() || climber.active) return;
    if (!floorThere(1) && !floorThere(-1)) return toast(tr("No other floors yet — add a project in the elevator"), 'warn');
    if (ctx.player.seat) deps.standUp();
    ctx.activities.stopAll('start');
    deps.stopWalking();
    climber.grabLadder();
  }

  ctx.interactions.define('ladder', {
    reach: 3,
    hint: () => {
      const up = floorThere(1)?.name;
      const down = floorThere(-1)?.name;
      const where = [up && `⬆ ${up}`, down && `⬇ ${down}`].filter(Boolean).join('\u2003');
      return { k: where, parts: [hintTitle(tr("🪜 Ladder")), aside(where || tr("no other floors yet")), key('E', tr("Climb on"))] };
    },
    use: onE(() => grabLadder()),
  });
  /** On the ladder: which way it goes from here, and how to get off. */
  function renderClimbHint(el: HTMLElement) {
    const title = (text: string) => h('span.title', {}, text);
    const l = climber.ladder;
    if (!l) return;
    const up = floorThere(1)?.name;
    const down = floorThere(-1)?.name;
    const atFloor = l.y < 0.4 && l.y > -0.05;
    const busy = l.waiting || l.auto;
    const k = `ladder|${up}|${down}|${atFloor}|${busy}`;
    const parts = busy
      ? [title(tr("🪜 Climbing…"))]
      : [title(tr("🪜 On the ladder")), up ? key('W', trf("Up to {0}", up)) : aside(tr("top floor")), key('S', down ? trf("Down to {0}", down) : atFloor ? tr("Step off") : tr("Down")), key('E', atFloor ? tr("Step off") : tr("Let go"))];
    ctx.hint.draw(el, k, () => parts);
  }

  ctx.view.add({ grip: () => climber.grip });

  return { climber };
}
