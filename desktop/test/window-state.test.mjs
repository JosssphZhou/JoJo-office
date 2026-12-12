import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { restoreState, saveState } from '../window-state.mjs';

test('a window closed in immersive fullscreen opens again in fullscreen, on the screen it was on', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'office-window-'));
  try {
    const file = path.join(dir, 'window.json');
    // Immersive fullscreen on the second screen: macOS's own fullscreen is off, Electron's simple one is on, and on a
    // screen without a menu bar the window fills the visible frame, which Electron reads as maximized.
    const window = { getNormalBounds: () => ({ x: 2100, y: 120, width: 1200, height: 800 }), isMaximized: () => true,
      isFullScreen: () => false, isSimpleFullScreen: () => true };
    saveState(file, window);
    const displays = [{ workArea: { x: 0, y: 25, width: 1920, height: 1055 } },
      { workArea: { x: 1920, y: 25, width: 2560, height: 1415 } }];
    assert.deepEqual(restoreState(file, displays),
      { x: 2100, y: 120, width: 1200, height: 800, maximized: false, fullscreen: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a portrait window restores its narrow bounds after relaunch', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'office-portrait-'));
  try {
    const file = path.join(dir, 'window.json');
    const bounds = { x: 100, y: 50, width: 405, height: 720 };
    saveState(file, { getNormalBounds: () => bounds, isMaximized: () => false,
      isFullScreen: () => false, isSimpleFullScreen: () => false });
    assert.deepEqual(restoreState(file, [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }]),
      { ...bounds, maximized: false, fullscreen: false });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
