import { tr } from '../../i18n';
/**
 * The meeting room: E there (or 🤝 in the menu) opens its window, how the meeting's going or the form to
 * call one. While the office watches herdr nobody calls a meeting: the room is the grilling panes'
 * (see grill.ts), and E opens the terminal of the one at the table; the reviews under way are at the
 * project floors' review desk, where E opens them (see room.ts).
 */
import { MEETING_PATTERNS, meetingStage } from '../../../shared/meetings';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import type { Parts } from '../../core/parts';
import { observing } from '../../shared/hiring';
import { store } from '../../state';
import { clip } from '../../ui/dom';
import { openMeeting, type MeetingPreset } from '../../ui/meeting';
import { herdrRoom, type RoomParts } from './room';
import { grillRoom, type GrillParts } from './grill';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    meeting: true;
    review: true;
  }
}

export function installMeeting(ctx: Ctx, parts: Pick<Parts, 'waiting' | 'actions'> & RoomParts & GrillParts) {
  const room = herdrRoom(ctx, parts);
  const grills = grillRoom(ctx, parts);
  /** The meeting room's window: how the meeting's going, or the form to call one (prefilled from an issue or a PR). Watching herdr, the reviews. */
  function showMeeting(preset?: MeetingPreset) {
    if (observing()) return room.open();
    showNative(preset);
  }
  function showNative(preset?: MeetingPreset) {
    openMeeting(
      ctx.net,
      {
        openTerminal: (id) => parts.waiting.openWorkerTerminal(id),
        openPr: (id) => {
          const w = store.workers.get(id);
          if (w) parts.actions.pullRequestFor(w);
        },
      },
      preset,
    );
  }

  ctx.interactions.define('meeting', {
    reach: 7,
    hint: () => {
      if (observing()) return grills.hint();
      const m = store.meeting.current;
      const p = m && MEETING_PATTERNS[m.pattern];
      const what = !m || !p ? tr('free') : m.status === 'running' ? `${p.icon} ${p.label}\u2003${meetingStage(m)}` : `${p.icon} ${p.label} ${m.status === 'done' ? tr("done ✅") : tr("stopped ⛔")}`;
      return { k: what, parts: [hintTitle(tr("🤝 Meeting room")), aside(clip(what, 50)), key('E', m?.status === 'running' ? tr("See how it’s going") : m ? tr("See it / call a meeting") : tr("Call a meeting"))] };
    },
    use: onE(() => (observing() ? grills.open() : showNative())),
  });

  // The project floors' review desk, while the office watches herdr (see room.ts).
  ctx.interactions.define('review', {
    reach: 4,
    hint: (it) => (it.off ? { k: '', parts: [] } : room.hint()),
    use: onE((it) => (it.off ? undefined : room.open())),
  });

  /** `walkers`: where whoever is on the way to or from the meeting table is, for the doors to open (see core/loop.ts). */
  return { showMeeting, walkers: room.walkers };
}
