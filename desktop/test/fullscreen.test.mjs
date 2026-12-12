import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import { HIDE_MENU_BAR, immersiveFullscreen, tellFullscreen } from '../fullscreen.mjs';

test('the page hears when the window goes fullscreen and back, and each page it loads hears where it is', async () => {
  const window = new EventEmitter();
  window.webContents = new EventEmitter();
  let full = false;
  const ran = [];
  window.isFullScreen = () => full;
  window.isSimpleFullScreen = () => false;
  window.isDestroyed = () => false;
  window.webContents.executeJavaScript = async (code) => { ran.push(code); };
  tellFullscreen(window);
  full = true;
  window.emit('enter-full-screen');
  full = false;
  window.emit('leave-full-screen');
  window.webContents.emit('dom-ready');
  assert.equal(ran.length, 3);

  // What the script does in the page: the attribute on <html>, then the event.
  const attrs = new Set();
  const events = [];
  const page = {
    document: { documentElement: { toggleAttribute: (k, on) => (on ? attrs.add(k) : attrs.delete(k)) } },
    window: { dispatchEvent: (e) => events.push(e.type) },
    Event: class { constructor(type) { this.type = type; } },
  };
  vm.runInNewContext(ran[0], page);
  assert.deepEqual([...attrs], ['data-desktop-fullscreen']);
  vm.runInNewContext(ran[1], page);
  assert.deepEqual([...attrs], []);
  vm.runInNewContext(ran[2], page);
  assert.deepEqual([...attrs], []);
  assert.deepEqual(events, ['desktop-fullscreen', 'desktop-fullscreen', 'desktop-fullscreen']);

  // A closed window is not asked.
  window.isDestroyed = () => true;
  window.emit('enter-full-screen');
  assert.equal(ran.length, 3);
});

/** A window whose fullscreen, macOS's or Electron's simple one, is what it was last set to, and a page that keeps the attribute. */
function fakeWindow() {
  const window = new EventEmitter();
  window.webContents = new EventEmitter();
  window.native = false;
  window.simple = false;
  window.isFullScreen = () => window.native;
  window.isSimpleFullScreen = () => window.simple;
  window.isDestroyed = () => false;
  window.isFocused = () => true;
  window.webContents.focus = () => {};
  // As Electron's window does: the frame it comes back to and calls its normal bounds is the one setBounds last set,
  // while a window dragged by its title bar only moves.
  window.frame = { x: 560, y: 270, width: 1440, height: 900 };
  window.original = { ...window.frame };
  window.getBounds = () => ({ ...window.frame });
  window.setBounds = (b) => { window.frame = { ...b }; window.original = { ...b }; };
  window.getNormalBounds = () => (window.simple ? { ...window.original } : { ...window.frame });
  window.setSimpleFullScreen = (on) => {
    if (on) window.frame = { x: 320, y: 1440, width: 1600, height: 1000 };
    else window.frame = { ...window.original };
    window.simple = on;
  };
  window.nativeAsked = [];
  window.setFullScreen = (on) => { window.nativeAsked.push(on); };
  window.page = new Set();
  const page = {
    document: { documentElement: { toggleAttribute: (k, on) => (on ? window.page.add(k) : window.page.delete(k)) } },
    window: { dispatchEvent: () => {} },
    Event: class {},
  };
  window.webContents.executeJavaScript = async (code) => { vm.runInNewContext(code, page); };
  return window;
}

test('a window dragged to the other screen goes fullscreen there, comes back out there, and is saved as being there', () => {
  const window = fakeWindow();
  const fullscreen = immersiveFullscreen(window, { presentation: null, tell: tellFullscreen(window) });
  window.frame = { x: 420, y: 1500, width: 1440, height: 900 };
  fullscreen.enter();
  assert.deepEqual(window.getNormalBounds(), { x: 420, y: 1500, width: 1440, height: 900 });
  fullscreen.leave();
  assert.deepEqual(window.getBounds(), { x: 420, y: 1500, width: 1440, height: 900 });
});

test('immersive fullscreen hides the menu bar outright, the page hears it come and go, and the green button turns into it', async () => {
  const window = fakeWindow();
  const asked = [];
  const fullscreen = immersiveFullscreen(window, { presentation: { set: (o) => asked.push(o) }, tell: tellFullscreen(window) });

  // ⌃⌘F, the menu: Electron's simple fullscreen, the menu bar and the Dock hidden, not hiding automatically.
  fullscreen.toggle();
  assert.equal(window.simple, true);
  assert.deepEqual(asked, [HIDE_MENU_BAR]);
  assert.equal(HIDE_MENU_BAR, 0b1010);
  assert.deepEqual([...window.page], ['data-desktop-fullscreen']);
  assert.equal(fullscreen.isOn(), true);

  // ☰ → Exit full screen, ⌃⌘F again.
  fullscreen.leave();
  assert.equal(window.simple, false);
  assert.deepEqual([...window.page], []);

  // The green button: macOS's own fullscreen is left at once, and immersive fullscreen comes once it has been.
  window.native = true;
  window.emit('enter-full-screen');
  assert.deepEqual(window.nativeAsked, [false]);
  assert.equal(window.simple, false);
  window.native = false;
  window.emit('leave-full-screen');
  assert.equal(window.simple, true);
  assert.deepEqual(asked, [HIDE_MENU_BAR, HIDE_MENU_BAR]);
  assert.deepEqual([...window.page], ['data-desktop-fullscreen']);

  // The projector's film asks for the page's fullscreen: immersive comes with it and goes with it.
  fullscreen.leave();
  window.emit('enter-html-full-screen');
  assert.equal(window.simple, true);
  window.emit('leave-html-full-screen');
  assert.equal(window.simple, false);
  // In immersive fullscreen already, the film's end leaves it as it was.
  fullscreen.enter();
  window.emit('enter-html-full-screen');
  window.emit('leave-html-full-screen');
  assert.equal(window.simple, true);

  // A page loaded in fullscreen hears it as it loads.
  window.page.clear();
  window.webContents.emit('dom-ready');
  assert.deepEqual([...window.page], ['data-desktop-fullscreen']);
});
