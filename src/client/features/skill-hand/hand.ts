// The hand of skill cards along the bottom of the screen while the main conversation's card is open (index.ts):
// fanned out, each held up and enlarged under the pointer with its line over it, and dragged by the pointer. One let
// go over the card's terminal is played: it lights up, flies into the terminal's typing line and goes in, and a new one
// is dealt in its place. One let go anywhere else, the card's frame too, or one the card turns down, flies back into the hand.
import { tr } from '../../i18n';
import { h } from '../../ui/dom';
import { icon } from '../../ui/kit';
import type { SkillCard } from './cards';
import './ui.css';

export interface HandHooks {
  /** Where a card is played: the main conversation's card's terminal, not its frame, plate, title bar or buttons. */
  target(): HTMLElement | null;
  /** Whether a card let go now goes in (false: it flies back). */
  playable(): boolean;
  /** Where in the target the card flies to as it goes in: the terminal's typing line. */
  landing(): { x: number; y: number };
  /** The card has gone in: type its command. */
  play(card: SkillCard): void;
}

/** A card's size at rest (ui.css), and how far its foot sits under the bottom of the screen (px). */
const CARD_H = 144;
const SUNK = 4;
/** Held up under the pointer: how far it rises and how big it gets. */
const LIFT = 70;
const HELD = 1.45;
/** Being dragged. */
const DRAGGED = 1.2;
/** How far the pointer moves before a press on a card is a drag (px). */
const DRAG_PX = 4;
/** The fan: the most room a card takes, its tilt and how far the outer ones drop (px, degrees). */
const SPACING = 98;
const TILT = 5;
const DROP = 1.4;

interface Slot { card: SkillCard; el: HTMLButtonElement }

export class SkillHand {
  readonly el: HTMLElement;
  private readonly tip = h('div.skill-tip', { 'aria-hidden': 'true' });
  private readonly slots: Slot[];
  private hover = -1;
  private drag: { slot: Slot; id: number; x: number; y: number; moved: boolean; over: boolean } | undefined;
  private busy = new Set<Slot>();
  /** The card on its way into the terminal: it keeps its place up where it was let go until it has gone in. */
  private playing: Slot | undefined;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private gone = false;

  constructor(cards: readonly SkillCard[], private readonly hooks: HandHooks) {
    this.slots = cards.map((card, i) => {
      // The face shows the name and the drawing; the line only shows while the card is held up (a card game's
      // way, which the task asked for: the exception to docs/界面设计.md's no-explanations rule).
      const el = h('button.skill-card', { type: 'button', 'data-tone': card.tone, 'data-command': card.command, 'aria-label': `${tr(card.name)} ${tr(card.blurb)}` },
        h('span.skill-art', {}, icon(card.icon, { size: 40 })), h('span.skill-name', {}, tr(card.name))) as HTMLButtonElement;
      el.style.setProperty('--deal', `${i * 45}ms`);
      el.addEventListener('pointerenter', () => { if (!this.drag) this.held(i); });
      el.addEventListener('pointerleave', () => { if (!this.drag && this.hover === i) this.held(-1); });
      return { card, el };
    });
    this.el = h('div.skill-hand', { role: 'group', 'aria-label': tr('Skill cards') }, ...this.slots.map(s => s.el), this.tip);
    // Taken before anything under the hand: the window's frame takes presses along its edges (live-terminal/frame.ts).
    window.addEventListener('pointerdown', this.down, true);
    window.addEventListener('resize', this.layout);
    this.layout();
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    this.timers.forEach(clearTimeout);
    window.removeEventListener('pointerdown', this.down, true);
    window.removeEventListener('resize', this.layout);
    this.hooks.target()?.classList.remove('skill-target', 'skill-refused');
    this.el.remove();
  }

  private later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(() => { if (!this.gone) fn(); }, ms));
  }

  private held(i: number) {
    this.hover = i;
    this.layout();
    const slot = this.slots[i];
    this.tip.textContent = slot ? tr(slot.card.blurb) : '';
    this.tip.classList.toggle('on', !!slot);
  }

  /** Where every card sits: fanned out, the one held up (or dragged) lifted, its neighbours stepping aside. */
  private readonly layout = () => {
    const n = this.slots.length, room = Math.min(SPACING, (window.innerWidth - 120) / n);
    const lifted = this.drag?.slot ?? this.playing ?? this.slots[this.hover];
    this.slots.forEach((slot, i) => {
      const t = i - (n - 1) / 2, up = slot === lifted;
      const side = lifted && !up ? Math.sign(i - this.slots.indexOf(lifted)) * 16 : 0;
      const s = slot.el.style;
      s.setProperty('--x', `${t * room + side}px`);
      s.setProperty('--y', `${up ? -LIFT : t * t * DROP}px`);
      s.setProperty('--r', `${up ? (this.drag?.slot === slot ? this.tilt : 0) : t * TILT}deg`);
      s.setProperty('--s', String(up ? (this.drag?.slot === slot || this.playing === slot ? DRAGGED : HELD) : 1));
      s.zIndex = up ? '20' : String(i + 1);
      slot.el.classList.toggle('held', up);
      if (up && !this.drag) this.tip.style.left = `calc(50% + ${t * room}px)`;
    });
    this.tip.style.bottom = `${CARD_H * HELD - SUNK + LIFT + 14}px`;
  };

  /** The dragged card leans the way it was last pushed. */
  private tilt = 0;

  private readonly down = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest?.('.skill-card');
    const slot = this.slots.find(s => s.el === el);
    if (!slot) return;
    // The press is the hand's: not the frame's edge, not the backdrop's click outside, and the keyboard stays where it was.
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0 || this.drag || this.busy.has(slot)) return;
    this.drag = { slot, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, over: false };
    slot.el.setPointerCapture(e.pointerId);
    slot.el.addEventListener('pointermove', this.move);
    slot.el.addEventListener('pointerup', this.up);
    slot.el.addEventListener('lostpointercapture', this.up);
  };

  private readonly move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!d.moved) { d.moved = true; d.slot.el.classList.add('dragging'); this.tip.classList.remove('on'); }
    this.tilt = Math.max(-12, Math.min(12, this.tilt * 0.7 + e.movementX * 0.6));
    d.slot.el.style.translate = `${dx}px ${dy}px`;
    d.over = this.over(e.clientX, e.clientY);
    const target = this.hooks.target();
    target?.classList.toggle('skill-target', d.over);
    target?.classList.toggle('skill-refused', d.over && !this.hooks.playable());
    this.layout();
  };

  private readonly up = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const { slot } = d;
    slot.el.removeEventListener('pointermove', this.move);
    slot.el.removeEventListener('pointerup', this.up);
    slot.el.removeEventListener('lostpointercapture', this.up);
    if (slot.el.hasPointerCapture(d.id)) slot.el.releasePointerCapture(d.id);
    this.hooks.target()?.classList.remove('skill-target', 'skill-refused');
    this.drag = undefined;
    this.tilt = 0;
    slot.el.classList.remove('dragging');
    if (!d.moved) return this.layout();
    const over = e.type === 'pointerup' && this.over(e.clientX, e.clientY);
    if (over && this.hooks.playable()) this.playOut(slot);
    else this.flyBack(slot, over);
    this.held(-1);
  };

  private over(x: number, y: number): boolean {
    const r = this.hooks.target()?.getBoundingClientRect();
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  /** Back into the hand from where it was let go; turned down by the card, it shakes first. */
  private flyBack(slot: Slot, refused: boolean) {
    const from = slot.el.style.translate || '0px 0px';
    slot.el.style.translate = '';
    this.busy.add(slot);
    const frames: Keyframe[] = refused
      ? [{ translate: from }, { translate: shift(from, -14) }, { translate: shift(from, 12) }, { translate: shift(from, -6) }, { translate: from, offset: 0.4 }, { translate: '0px 0px' }]
      : [{ translate: from }, { translate: '0px 0px' }];
    if (refused) slot.el.classList.add('refused');
    const run = slot.el.animate(frames, { duration: refused ? 620 : 340, easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)' });
    run.onfinish = run.oncancel = () => { this.busy.delete(slot); slot.el.classList.remove('refused'); };
  }

  /** Lights up where it was let go, flies into the typing line shrinking, goes in with a spark, and is dealt again. */
  private playOut(slot: Slot) {
    const el = slot.el, from = el.style.translate || '0px 0px';
    this.busy.add(slot);
    this.playing = slot;
    el.classList.add('playing');
    const at = this.hooks.landing(), r = el.getBoundingClientRect();
    const [fx, fy] = from.split(' ').map(parseFloat);
    const to = `${fx + at.x - (r.left + r.width / 2)}px ${fy + at.y - (r.top + r.height / 2)}px`;
    const fly = el.animate([
      { translate: from, scale: '1', opacity: 1, offset: 0 },
      { translate: from, scale: '1.12', opacity: 1, offset: 0.3 },
      { translate: to, scale: '0.25', opacity: 0.6, offset: 1 },
    ], { duration: 460, easing: 'cubic-bezier(0.55, 0, 0.75, 0.4)', fill: 'forwards' });
    fly.onfinish = () => {
      this.hooks.play(slot.card);
      this.spark(at);
      el.classList.remove('playing');
      el.style.translate = '';
      fly.cancel();
      this.playing = undefined;
      this.layout();
      // A new one of it comes up from under the screen.
      const deal = el.animate([{ translate: '0px 180px', opacity: 0 }, { translate: '0px 0px', opacity: 1 }], { duration: 380, delay: 180, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'backwards' });
      deal.onfinish = deal.oncancel = () => this.busy.delete(slot);
    };
  }

  /** A burst of sparks where the card went in. */
  private spark(at: { x: number; y: number }) {
    const burst = h('div.skill-burst', { style: `left:${at.x}px;top:${at.y}px` }, ...Array.from({ length: 12 }, (_, i) => h('i', { style: `--a:${i * 30}deg` })));
    this.el.append(burst);
    this.later(700, () => burst.remove());
  }
}

/** `translate` moved sideways by `dx` px. */
const shift = (translate: string, dx: number) => {
  const [x, y] = translate.split(' ').map(parseFloat);
  return `${x + dx}px ${y || 0}px`;
};
