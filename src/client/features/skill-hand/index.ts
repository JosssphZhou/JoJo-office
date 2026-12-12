// The skill cards: while the main conversation's card is open (features/staffcard, the owl's, features/owl), a hand of
// the boss's common skills fans out along the bottom of the screen (hand.ts, the list in cards.ts). One dragged onto
// the card's terminal and let go types its slash command and a space into the main conversation's pane, as the card's terminal
// types (live.input, live-terminal/view.ts), without Enter. One let go on the card's frame, name plate, title bar or
// buttons flies back as from outside: the card nearly fills the screen, and a card dropped on its edge typed into the
// boss's draft (10-08). Not while the pane is waiting on a choice (herdr's blocked,
// the office's needs_input): the card flies back and nothing is typed. Only the boss's page: the visitor office and a
// visitor let in on the LAN get no hand (the server takes no live.input from them either, visitor-rules/policy.ts).
import type { WorkerInfo } from '../../../shared/protocol';
import type { Ctx } from '../../core/context';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { h } from '../../ui/dom';
import { registerStaffCardExtension, type StaffCardExtension } from '../staffcard/extensions';
import { SKILL_CARDS } from './cards';
import { SkillHand } from './hand';

export function installSkillHand(ctx: Ctx) {
  registerStaffCardExtension(worker => (worker.id === store.owl?.workerId && !visiting() && store.me.visitor !== true ? handFor(ctx, worker) : undefined));
}

/** The hand for one opening of the main card: dealt once the card is on screen, gone with it. */
function handFor(ctx: Ctx, first: WorkerInfo): StaffCardExtension {
  let worker = first;
  // The card mounts what it is given in its body; the hand only needs a foothold to find the card's window from.
  const el = h('div.skill-hand-anchor', { hidden: true });
  const card = () => el.closest<HTMLElement>('.staff-card');
  const box = () => card()?.querySelector<HTMLElement>('.term-box') ?? null;
  const screen = () => card()?.querySelector<HTMLElement>('.live-view');
  const hand = new SkillHand(SKILL_CARDS, {
    target: box,
    // The terminal has its pane's screen, the office is connected, and the pane is not waiting on a choice.
    playable: () => worker.status !== 'needs_input' && screen()?.dataset.ready === 'true' && ctx.net.up,
    landing: () => {
      const r = box()?.getBoundingClientRect();
      return r ? { x: r.left + Math.min(120, r.width / 2), y: r.bottom - 34 } : { x: innerWidth / 2, y: innerHeight / 2 };
    },
    play: (skill) => {
      if (worker.status === 'needs_input' || !ctx.net.up) return;
      ctx.net.send({ t: 'live.input', workerId: worker.id, data: `${skill.command} ` });
      const term = box();
      term?.classList.remove('skill-landed');
      void term?.offsetWidth;
      term?.classList.add('skill-landed');
    },
  });
  // The card's window and backdrop are made after its rows: the hand goes over the backdrop once they are.
  queueMicrotask(() => {
    const backdrop = el.isConnected ? el.closest('.backdrop') : null;
    backdrop?.classList.add('skill-hand-room');
    backdrop?.append(hand.el);
  });
  return {
    el,
    update: (w) => { worker = w; },
    dispose: () => hand.dispose(),
  };
}
