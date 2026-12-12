/*
 * Holding ⌥ (Alt) and dragging to pick a ping, as a state machine with no DOM, so it can be tested.
 * Reuses code from lolPing (MIT, darrenprx): site/input.ts and docs/design.md, https://github.com/darrenprx/lolPing
 * Copyright (c) 2026 Danrui Meng. MIT License: https://github.com/darrenprx/lolPing/blob/main/LICENSE
 *
 * idle: ⌥ and the left button go down → pending (nothing shows yet).
 * pending: the mouse goes DRAG_THRESHOLD px → wheel (it opens where the button went down).
 * wheel: the button comes up on a slice → that ping, at the middle of the wheel. In the middle, a
 * right click, Esc, or the mouse let go of (the window or the pointer lock) → nothing.
 * A press that never became a drag is nothing too.
 */
import type { PingKind } from '../../../shared/ping';
import { DRAG_THRESHOLD, WHEEL, pickSlice } from './geometry';
import { kindOfSlice } from './kinds';

export interface PressAt {
  /** Where the wheel opens: the pointer, or the middle of the screen while the mouse is captured. */
  x: number;
  y: number;
  alt: boolean;
  button: number;
  /** The mouse is captured (first person): there's no cursor, so its movement is added up instead. */
  locked: boolean;
  /** The wheel is drawn this much smaller (a small window, see wheelScale). */
  scale?: number;
}

export interface MoveBy {
  /** Where the pointer is (not captured). */
  x: number;
  y: number;
  /** How far it moved (captured). */
  dx: number;
  dy: number;
}

export interface Picked {
  kind: PingKind;
  /** The middle of the wheel, where the ping goes. */
  x: number;
  y: number;
}

type State = { s: 'idle' } | { s: 'pending' | 'wheel'; x: number; y: number; locked: boolean; scale: number; ax: number; ay: number };

export class PingGesture {
  private st: State = { s: 'idle' };

  /** `enabled`: whether pings are on (see the Show pings setting in state/ping-prefs.ts); while they're off, ⌥ and a drag are left alone. */
  constructor(private readonly enabled: () => boolean) {}

  /** Whether a gesture has the mouse: its button presses and movement aren't the office's. */
  get active(): boolean {
    return this.st.s !== 'idle';
  }

  get open(): boolean {
    return this.st.s === 'wheel';
  }

  /** How far the pointer is from the middle of the wheel, in the wheel's own pixels. */
  get aim(): { x: number; y: number } {
    return this.st.s === 'idle' ? { x: 0, y: 0 } : { x: this.st.ax, y: this.st.ay };
  }

  /** Where the wheel opens (see PressAt). */
  get origin(): { x: number; y: number } {
    return this.st.s === 'idle' ? { x: 0, y: 0 } : { x: this.st.x, y: this.st.y };
  }

  /** The wheel is drawn this much smaller (see PressAt). */
  get scale(): number {
    return this.st.s === 'idle' ? 1 : this.st.scale;
  }

  /** The slice the pointer is on, -1 in the middle (or with no wheel). */
  get slice(): number {
    return this.st.s === 'wheel' ? pickSlice(this.st.ax, this.st.ay) : -1;
  }

  /** A button went down. True when it starts a gesture (so it's not a click on the office). */
  down(p: PressAt): boolean {
    if (this.st.s !== 'idle' || !p.alt || p.button !== 0 || !this.enabled()) return false;
    this.st = { s: 'pending', x: p.x, y: p.y, locked: p.locked, scale: p.scale ?? 1, ax: 0, ay: 0 };
    return true;
  }

  /** The pointer moved. Says when the wheel has just opened, and which slice it's on. */
  move(m: MoveBy): { opened: boolean; slice: number } | null {
    const st = this.st;
    if (st.s === 'idle') return null;
    if (st.locked) {
      st.ax += m.dx / st.scale;
      st.ay += m.dy / st.scale;
      // Kept within the wheel, so turning back toward another slice answers straight away.
      const d = Math.hypot(st.ax, st.ay);
      if (d > WHEEL.extR) {
        st.ax *= WHEEL.extR / d;
        st.ay *= WHEEL.extR / d;
      }
    } else {
      st.ax = (m.x - st.x) / st.scale;
      st.ay = (m.y - st.y) / st.scale;
    }
    let opened = false;
    if (st.s === 'pending') {
      if (Math.hypot(st.ax, st.ay) * st.scale < DRAG_THRESHOLD) return { opened, slice: -1 };
      this.st = { ...st, s: 'wheel' };
      opened = true;
    }
    return { opened, slice: this.slice };
  }

  /** The left button came up: the ping picked, or null (the middle, or no drag). */
  up(button = 0): Picked | null {
    const st = this.st;
    if (st.s === 'idle' || button !== 0) return null;
    this.st = { s: 'idle' };
    if (st.s !== 'wheel') return null;
    const kind = kindOfSlice(pickSlice(st.ax, st.ay));
    return kind ? { kind, x: st.x, y: st.y } : null;
  }

  /** A right click, Esc, or the mouse let go of: nothing is sent. True when there was a gesture to stop. */
  cancel(): boolean {
    const was = this.active;
    this.st = { s: 'idle' };
    return was;
  }
}
