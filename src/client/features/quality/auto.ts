// Picking the graphics tier from how fast this computer draws the office, until the player picks one.
import { SlowFrames } from '../../framerate';
import type { Quality } from '../../graphics-quality';

/** How long the first frames are watched (ms of drawing) to pick a tier. */
export const PROBE_MS = 3000;
/** A frame longer than this (ms) is a stall or a hidden tab, not a measure of the computer. */
const GAP_MS = 1000;
/** The slowest share of the first frames left out: shaders compiling, models arriving. */
const HITCHES = 0.1;

/**
 * The tier for a computer whose frames took `frameMs` on average at high quality. The cut-offs lean
 * low: a weak laptop that draws high at 20 to 30 frames a second only stays over 30 everywhere at low.
 */
export function pickQuality(frameMs: number): Quality {
  return frameMs <= 20 ? 'high' : frameMs <= 27 ? 'medium' : 'low';
}

const LOWER: Record<Quality, Quality | null> = { high: 'medium', medium: 'low', low: null };

export interface AutoActions {
  /** Draws the office at `quality` from now on. */
  apply(quality: Quality): void;
  /** Offers the 2D view: the 3D is too slow here even so. */
  offer2d(): void;
}

/**
 * The graphics tier in use, and who chose it. Without a choice of the player's, the first
 * PROBE_MS of frames (drawn at high) pick one, and walking too slowly lowers it a step at a time
 * before the 2D view is offered. Nothing here is saved: the next visit measures again.
 */
export class AutoQuality {
  quality: Quality;
  /** The player picked the tier (or this office doesn't pick one itself): it's never changed here. */
  manual: boolean;
  /** What the first frames picked (or slow walking lowered it to), kept for going back to automatic. */
  private picked: Quality | null = null;
  private samples: number[] = [];
  private sampled = 0;

  constructor(
    saved: Quality | undefined,
    private act: AutoActions,
    allowed = true,
    private slow = new SlowFrames(),
  ) {
    this.quality = saved ?? 'high';
    this.manual = !!saved || !allowed;
  }

  /** The tier automatic is on, or would go back to: null before the first frames have picked one. */
  get autoTier(): Quality | null {
    return this.picked;
  }

  /** Still watching the first frames: they have to come as fast as they can to say anything. */
  get probing(): boolean {
    return !this.manual && this.picked === null;
  }

  /** A frame drawn at `now`, `dt` ms after the one before, in a visible, focused window. */
  frame(now: number, dt: number, walking: boolean) {
    if (this.probing) return this.sample(dt);
    // Only walking frames count: standing still can be drawn slower on purpose (see FramePacer).
    if (!walking || !this.slow.frame(now, dt)) return;
    const lower = this.manual ? null : LOWER[this.quality];
    if (!lower) return this.act.offer2d();
    this.picked = lower;
    this.set(lower);
    this.slow.again();
  }

  /** The player picks a tier, or `undefined` for automatic again. */
  choose(quality: Quality | undefined) {
    this.manual = !!quality;
    this.slow.again();
    if (quality) return this.set(quality);
    if (this.picked) return this.set(this.picked);
    // Never measured (a tier was saved from before): measure now, from high.
    this.samples = [];
    this.sampled = 0;
    this.set('high');
  }

  private sample(dt: number) {
    if (dt >= GAP_MS) return;
    this.samples.push(dt);
    this.sampled += dt;
    if (this.sampled < PROBE_MS) return;
    // An average, not a median: paced to 60 on a 144 Hz display, frames alternate 14 and 21 ms.
    const kept = this.samples.sort((a, b) => a - b).slice(0, Math.max(1, Math.floor(this.samples.length * (1 - HITCHES))));
    this.picked = pickQuality(kept.reduce((sum, dt) => sum + dt, 0) / kept.length);
    this.samples = [];
    if (this.picked !== this.quality) this.set(this.picked);
  }

  private set(quality: Quality) {
    this.quality = quality;
    this.act.apply(quality);
  }
}
