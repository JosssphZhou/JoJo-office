import { readQuality, type Quality } from './graphics-quality';

/** The terminal displays captured frames: spend fewer pixels and frames on an unattended office. */
export function terminalMode(search: string, userAgent: string): boolean {
  const pick = new URLSearchParams(search).get('tb');
  return pick === '1' || (pick !== '0' && /Electron|terminal-browser/i.test(userAgent));
}

/**
 * `blurFps` (`blurBatteryFps` on battery) is the rate while the office is in view and nothing's pressed:
 * another window has the focus (typing in a terminal beside it), or two seconds have passed since the last
 * key or mouse move. You're still watching it, so it's drawn as when you're doing something (60, and 30 on
 * battery). Hidden, it ticks once a second (see FramePacer).
 */
export function renderPolicy(terminal: boolean, quality?: Quality) {
  const policy = terminal
    ? { pixelRatio: 1, shadowSize: 512, outlines: false, activeFps: 30, blurFps: 30, blurBatteryFps: 30 }
    : { pixelRatio: 1.5, shadowSize: 2048, outlines: true, activeFps: 60, blurFps: 60, blurBatteryFps: 30 };
  if (!quality) return policy;
  const graphics = {
    low: { pixelRatio: 1, shadowSize: 0, outlines: false },
    medium: { pixelRatio: 1.5, shadowSize: 1024, outlines: false },
    high: { pixelRatio: 1.5, shadowSize: 2048, outlines: true },
  };
  return { ...policy, ...graphics[quality], pixelRatio: Math.min(policy.pixelRatio, graphics[quality].pixelRatio) };
}

export const TERMINAL_MODE = typeof location !== 'undefined' && terminalMode(location.search, navigator.userAgent);
export const RENDER_POLICY = renderPolicy(TERMINAL_MODE, readQuality());
