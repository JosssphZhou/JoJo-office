import { FramePacer } from '../framerate';
import type { Frame, View } from './registry';

/** Hidden pages still run simulation ticks, but neither a scene nor a view filter may paint. */
export function drawVisibleFrame(hidden: boolean, view: Pick<View, 'draw'>, frame: Frame, draw: (filtered: boolean) => void) {
  if (!hidden) view.draw(frame, draw);
}

/** Browser scheduling kept separate from the world clock so hidden pages still advance state. */
export interface FrameHost {
  now(): number;
  hidden(): boolean;
  focused(): boolean;
  moving(): boolean;
  sceneFps(): number;
  probing(): boolean;
  tick(ts?: number): void;
  paint(fn: (ts?: number) => void): number;
  cancelPaint(id: number): void;
  later(fn: () => void, delay: number): number;
  cancelLater(id: number): void;
}

export function scheduleFrames(host: FrameHost, pacer: FramePacer) {
  let pending = 0, raf = 0;
  const cancel = () => { host.cancelLater(pending); host.cancelPaint(raf); };
  const wake = (looking: boolean) => {
    pacer.wake(host.now(), looking);
    cancel();
    if (host.hidden()) pending = host.later(frame, 0);
    else raf = host.paint(frame);
  };
  function frame(ts?: number) {
    cancel();
    const now = host.now();
    const interval = pacer.interval(now, host.hidden(), host.focused(), host.moving(), host.sceneFps(), host.probing());
    if (!pacer.due(now, interval)) {
      if (host.hidden()) pending = host.later(frame, pacer.delay(now));
      else raf = host.paint(frame);
      return;
    }
    host.tick(ts);
    if (!host.hidden() && pacer.fps >= 30) { raf = host.paint(frame); return; }
    pending = host.later(() => {
      if (host.hidden()) frame();
      else raf = host.paint(frame);
    }, pacer.delay(host.now()));
  }
  pacer.wake(host.now());
  return { frame, wake };
}
