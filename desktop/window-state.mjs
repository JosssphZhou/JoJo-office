import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { isFullscreen } from './fullscreen.mjs';

export function restoreState(file, displays) {
  const fallback = { width: 1440, height: 900 };
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    const { x, y, width, height } = saved;
    if (![x, y, width, height].every(Number.isFinite) || width < 360 || height < 480) return fallback;
    // A disconnected display must not leave the title bar outside the visible desktop.
    const display = displays.find(({ workArea: a }) => x + 100 > a.x && x < a.x + a.width - 100
      && y >= a.y && y < a.y + a.height - 40);
    if (!display) return fallback;
    return { x: Math.round(x), y: Math.round(y), width: Math.min(Math.round(width), display.workArea.width),
      height: Math.min(Math.round(height), display.workArea.height), maximized: saved.maximized === true,
      fullscreen: saved.fullscreen === true };
  } catch { return fallback; }
}

// In fullscreen, either kind, the normal bounds are the window's before it, which pick the screen it comes back on.
export function saveState(file, window) {
  // A fullscreen window on a screen without a menu bar fills its visible frame, which macOS calls maximized.
  const fullscreen = isFullscreen(window);
  const state = { ...window.getNormalBounds(), maximized: !fullscreen && window.isMaximized(), fullscreen };
  try {
    writeFileSync(`${file}.tmp`, JSON.stringify(state), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  } catch (error) { console.warn('Window state could not be saved:', error.code); }
}
