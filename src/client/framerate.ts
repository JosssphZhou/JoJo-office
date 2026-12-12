// Telling when the 3D office is too much for this computer, to offer the 2D view (/lite) instead.
import { RENDER_POLICY } from './render-policy';

/** Most frames a second while only looking around, or on battery: 60 adds nothing you'd see there. */
export const LOOK_FPS = 30;

/** How long after the last sign of it something moving by itself in view keeps the look rate (ms). */
const LIVELY_MS = 300;
/** Until when something in view moves by itself (performance.now()'s clock): see somethingMoves. */
let livelyUntil = 0;

/**
 * Something you can see is moving by itself at `now` (a dog running about): the office draws at the look rate a
 * little longer, not at the idle rate, which moved it along half a meter a frame like a strobe light.
 */
export function somethingMoves(now: number) {
  livelyUntil = Math.max(livelyUntil, now + LIVELY_MS);
}

/** Idle animation is still sampled, so remote workers and the sky remain visible. */
export class FramePacer {
  /** Until when there's been input of any kind (the look rate at least). */
  private activeUntil = 0;
  /** Until when you've been doing something (walking, a key, a click): the full rate. */
  private busyUntil = 0;
  private next = 0;
  private active = false;
  /** Running on battery: doing something draws at the look rate too, and so does an office you're only watching (see watchBattery). */
  battery = false;
  fps: number;
  constructor(private policy = RENDER_POLICY) { this.fps = policy.activeFps; }

  /** Input at `now`: the mouse alone is `looking`, anything else is doing something. */
  wake(now: number, looking = false) {
    this.activeUntil = now + 2000;
    if (!looking) this.busyUntil = now + 2000;
    if (!this.active) this.next = Math.min(this.next, now);
  }

  /** `full` draws at the active rate whatever the input or battery: the first frames, timed to pick the graphics tier. */
  interval(now: number, hidden: boolean, focused: boolean, moving: boolean, sceneFps = 0, full = false): number {
    if (moving) this.activeUntil = this.busyUntil = now + 2000;
    const { activeFps, blurFps, blurBatteryFps } = this.policy;
    const look = Math.min(LOOK_FPS, activeFps);
    const busy = now < this.busyUntil && !this.battery ? activeFps : look;
    // In view with nothing pressed (you stopped to watch, or you're typing in a terminal beside it), it's
    // being watched: people walking stay smooth.
    const watched = Math.min(this.battery ? blurBatteryFps : blurFps, activeFps);
    const lively = now < livelyUntil;
    this.fps = hidden ? 1 : !focused ? watched : full ? activeFps : now < this.activeUntil ? busy : lively ? Math.max(watched, look) : watched;
    this.active = !hidden && focused && (full || now < this.activeUntil || lively);
    // A spectator scene keeps animating without local input; it owns its visible cadence.
    if (!hidden && Number.isFinite(sceneFps) && sceneFps > 0) {
      this.fps = Math.min(sceneFps, activeFps, 60);
      this.active = true;
    }
    return 1000 / this.fps;
  }

  due(now: number, interval: number): boolean {
    if (now + 1 < this.next) return false;
    // Drop accumulated backlog, but let the next available paint recover after a stall.
    // More than the 1 ms tolerance ahead prevents two draws at the same timestamp.
    this.next = Math.max(this.next + interval, now + 2);
    return true;
  }

  delay(now: number): number { return Math.max(0, this.next - now - 8); }
}

interface BatteryLike extends EventTarget { charging: boolean }

/** Tells `set` whether this computer is running on battery, now and whenever that changes. Without the Battery API, it's plugged in. */
export function watchBattery(set: (onBattery: boolean) => void) {
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
  nav.getBattery?.().then((battery) => {
    const update = () => set(!battery.charging);
    update();
    battery.addEventListener('chargingchange', update);
  }, () => {});
}

export interface SlowFramesOptions {
  /** A frame this long or longer on average (ms) is slow: 50 is under 20 frames a second. */
  slowMs: number;
  /** How long frames have to stay that slow (ms of drawing) before it counts. */
  spanMs: number;
  /** Not counted at first (ms from the first frame), while the office loads and its shaders compile. */
  warmupMs: number;
  /** A frame longer than this (ms) is a gap, not a slow frame: a hidden tab, a stall. It starts the span over. */
  gapMs: number;
}

export const SLOW_FRAMES: SlowFramesOptions = { slowMs: 50, spanMs: 10_000, warmupMs: 8_000, gapMs: 1_000 };

/**
 * Watches how long frames take. Once the office has warmed up, frames averaging `slowMs` or more
 * through a whole `spanMs` say the 3D is too slow here, once (until `again`).
 */
export class SlowFrames {
  private warmUntil: number | null = null;
  private start: number | null = null;
  private total = 0;
  private count = 0;
  private said = false;

  constructor(private opts: SlowFramesOptions = SLOW_FRAMES) {}

  /** A frame drawn at `now`, `dt` ms after the one before. True the first time frames have been slow for a whole span. */
  frame(now: number, dt: number): boolean {
    if (this.said) return false;
    this.warmUntil ??= now + this.opts.warmupMs;
    if (now < this.warmUntil) return false;
    if (dt >= this.opts.gapMs) {
      this.start = null;
      return false;
    }
    if (this.start === null) {
      this.start = now;
      this.total = 0;
      this.count = 0;
    }
    this.total += dt;
    this.count++;
    if (now - this.start < this.opts.spanMs) return false;
    const slow = this.total / this.count >= this.opts.slowMs;
    this.start = null;
    this.said = slow;
    return slow;
  }

  /** Watches afresh, warm-up and all: after a lower graphics tier, which compiles its shaders anew. */
  again() {
    this.said = false;
    this.warmUntil = null;
    this.start = null;
  }
}
