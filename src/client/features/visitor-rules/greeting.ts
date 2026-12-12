import type { GuardGreeting } from '../../../shared/guard-greeting';
import { BOW, BOW_MS, GUARD_POST, GUARD_SIDE } from '../../../shared/guard-greeting';
import type { Ctx } from '../../core/context';
import type { SecurityPerson } from './guard-model';
import { cardSprite } from '../../world/toon';
import { store } from '../../state';

/** Receives only server decisions. Guests and overview pages never elect a boss locally. */
export function installGuardGreeting(ctx: Ctx) {
  const apply = (state?: GuardGreeting & { now: number }) => ctx.office.stairGuard?.greeting.receive(state);
  ctx.messages.on('welcome', m => apply(m.guardGreeting));
  ctx.messages.on('floor.enter', m => apply(m.guardGreeting));
  ctx.messages.on('guard.greeting', m => {
    if (m.floor === store.floor) apply({ ...m.state, now: m.now });
  });
  ctx.messages.on('guard.pass', m => { guardPass.on = m.pass; });
}

/** Only the office says who the boss is: the guard never stands in the boss's own way (see world.ts). */
export const guardPass = { on: false };

/** How long the bubble stays up after the bow. */
const BUBBLE_AFTER = 1200;
/** Walking back to the post. */
const RETURN_SPEED = 2.6;

/** The same small performance-clock timeline is used by all viewers, including late arrivals. */
export function guardGreeting(person: SecurityPerson) {
  const bubble = cardSprite({ title: '老板请进', titleLines: 1, maxWidth: 240, bg: 'surface' });
  bubble.name = 'guard-greeting-bubble';
  bubble.position.y = 2.12;
  bubble.visible = false;
  person.root.add(bubble);
  let state: GuardGreeting | undefined;
  let started = 0;
  let returning = false;
  const smooth = (v: number) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
  const bendAt = BOW.turn, riseAt = BOW.turn + BOW.bend + BOW.hold;
  return {
    receive(next?: GuardGreeting & { now: number }) {
      if (next?.yielding && next.bow && next.now - next.since < BOW_MS && next.sequence !== state?.sequence) person.root.userData.bows = (person.root.userData.bows ?? 0) + 1;
      state = next;
      started = next ? performance.now() - Math.max(0, next.now - next.since) : -Infinity;
      returning = true;
    },
    get active() { return !!state?.yielding; },
    cancel() { bubble.visible = false; person.bow?.(0); },
    update(dt: number, t: number, now: number) {
      if (!state?.yielding && !returning) return false;
      const elapsed = now - started;
      const bowing = !!state?.yielding && state.bow;
      const pos = person.root.position;
      const before = pos.z;
      if (state?.yielding) {
        // Stepping aside as the bow rises (at once when there is no bow), and never back towards the post meanwhile.
        const aside = smooth((elapsed - (bowing ? riseAt : 0)) / BOW.rise);
        pos.z = Math.min(pos.z, GUARD_POST.z + (GUARD_SIDE.z - GUARD_POST.z) * aside);
      } else {
        const gap = GUARD_POST.z - pos.z;
        pos.z += Math.sign(gap) * Math.min(Math.abs(gap), dt * RETURN_SPEED);
      }
      pos.x = GUARD_POST.x;
      const target = state?.target;
      const want = state?.yielding ? target ? Math.atan2(target.x - pos.x, target.z - pos.z) : state.facing : GUARD_POST.rotY;
      const angle = Math.atan2(Math.sin(want - person.root.rotation.y), Math.cos(want - person.root.rotation.y));
      // Square to the boss within the turn, then keep the face on the moving boss throughout the bow.
      person.root.rotation.y += angle * (state?.yielding && elapsed >= BOW.turn ? 1 : Math.min(1, dt * 1000 / BOW.turn * 2));
      person.root.userData.facingError = Math.abs(Math.atan2(Math.sin(want - person.root.rotation.y), Math.cos(want - person.root.rotation.y)));
      const bow = bowing ? smooth((elapsed - bendAt) / BOW.bend) * (1 - smooth((elapsed - riseAt) / BOW.rise)) : 0;
      // If the boss walks straight onto the stairs mid-bow, still rise smoothly while returning.
      const angleOfBow = bowing ? bow * Math.PI / 6 : Math.max(0, (person.root.userData.bowAngle ?? 0) - dt * Math.PI * 2);
      person.bow?.(angleOfBow, bowing || angleOfBow > 0);
      bubble.visible = bowing && elapsed >= bendAt && elapsed < BOW_MS + BUBBLE_AFTER;
      const moved = Math.abs(pos.z - before) > .001;
      person.update(dt, t, moved, false);
      person.root.userData.yielding = !!state?.yielding;
      if (!state?.yielding && Math.abs(GUARD_POST.z - pos.z) < .005 && angleOfBow === 0) returning = false;
      return true;
    },
  };
}
