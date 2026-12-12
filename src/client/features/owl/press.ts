// E at the owl: the main conversation's staff card and terminal, the same as a click on it (the staff
// card's `open`). Pure, so the tests can press it: index.ts says what the owl is up to and does what
// this decides.

/** What the owl is up to, as the hint bar says it: home on its perch, out on an errand, waiting on the boss's desk, on the shoulder of whoever called it, or no main conversation to stand for. */
export type OwlState = 'perch' | 'flying' | 'waiting' | 'beside' | 'missing';

/** What the owl is up to: `view` is whether there's a main conversation, `waiting` whether it waits for the boss, `flying` whether an errand is under way, `beside` whether it's on a caller's shoulder (summon.ts). */
export function owlState(view: boolean, waiting: boolean, flying: boolean, beside = false): OwlState {
  if (!view) return 'missing';
  if (flying) return 'flying';
  if (beside) return 'beside';
  return waiting ? 'waiting' : 'perch';
}

export interface PressHooks {
  /** Opens the main conversation's card (the staff card's open, the one a click on the owl calls); whether it opened. */
  open(): boolean;
  /** Says the main conversation can't be found. */
  missing(): void;
}

/**
 * E at the owl. At home it opens the card there and then; flying, nothing cuts in, and the card opens
 * once it has landed, if you're still by its perch. With no main conversation (or none the card opens
 * for) it only says so.
 */
export class OwlPress {
  /** Pressed while it was flying: open once it lands. */
  private held = false;

  constructor(private readonly hooks: PressHooks) {}

  press(state: OwlState): void {
    if (state === 'flying') {
      this.held = true;
      return;
    }
    this.held = false;
    if (state === 'missing' || !this.hooks.open()) this.hooks.missing();
  }

  /** Each frame: what it's up to, whether you're still by its perch, and whether a window is open (its card, from a click, say). */
  tick(state: OwlState, near: boolean, windowOpen: boolean): void {
    if (!this.held) return;
    if (!near || windowOpen) {
      this.held = false;
      return;
    }
    if (state !== 'flying') this.press(state);
  }

  /** Whether a press is waiting for it to land. */
  get waiting(): boolean {
    return this.held;
  }
}
