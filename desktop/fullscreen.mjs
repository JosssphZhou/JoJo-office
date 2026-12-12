// The office's fullscreen is immersive: the window covers the screen it's on, in the Space it's in (Electron's simple
// fullscreen, with no Space of its own), and the menu bar and the Dock are hidden outright while the office is the
// app in front, so nothing slides down when the mouse reaches the top of the screen. ⌘Tab away and back finds it as
// it was, since macOS keeps an app's presentation options for whenever it's in front. The green button's own
// fullscreen is turned into it, so the two never stand together, and so is the page's (the projector's film): main.mjs
// keeps Electron from taking macOS's fullscreen for it. Esc does not leave it, unless the page's fullscreen brought it.
//
// The window's fullscreen isn't the page's: the page hears no fullscreenchange and document.fullscreenElement stays
// null. So the client tells it: an attribute on <html> while the window is fullscreen, and an event when that
// changes (see src/client/features/idlecursor).

/** NSApplicationPresentationHideDock | NSApplicationPresentationHideMenuBar: hidden, not hiding automatically. */
export const HIDE_MENU_BAR = (1 << 1) | (1 << 3);

/** Whether `window` covers its screen, either way. */
export function isFullscreen(window) {
  return window.isFullScreen() || window.isSimpleFullScreen();
}

/** What the page runs to hear that the window is, or isn't, fullscreen. */
export function fullscreenScript(on) {
  return `document.documentElement.toggleAttribute('data-desktop-fullscreen', ${on === true});`
    + `window.dispatchEvent(new Event('desktop-fullscreen'));`;
}

/** Tells the page in `window` whenever its fullscreen changes, and each page it loads as it loads. Returns the telling. */
export function tellFullscreen(window) {
  const tell = () => {
    if (window.isDestroyed()) return;
    void window.webContents.executeJavaScript(fullscreenScript(isFullscreen(window))).catch(() => {});
  };
  window.on('enter-full-screen', tell);
  window.on('leave-full-screen', tell);
  window.webContents.on('dom-ready', tell);
  return tell;
}

/**
 * Immersive fullscreen for `window`. `presentation` is presentation.node ({ set }), or null where it couldn't load:
 * the menu bar then only hides automatically, as Electron leaves it. `tell` is what tellFullscreen returned.
 */
export function immersiveFullscreen(window, { presentation, tell }) {
  // The green button went into macOS's fullscreen, which is being left to come into this one.
  let switching = false;
  // The page's fullscreen brought this one, so its end ends this one too.
  let forPage = false;
  // Going in or out of it changes the window's frame style, and macOS then gives the keys to the window rather than
  // the page: measured with real key presses, the page heard nothing after ⌃⌘F until it was clicked. So the page
  // gets them back, while the window has the focus (never pulling the office in front of another app).
  const keysToPage = () => { if (window.isFocused()) window.webContents.focus(); };
  const enter = () => {
    if (window.isDestroyed() || window.isSimpleFullScreen()) return;
    if (window.isFullScreen()) {
      switching = true;
      window.setFullScreen(false);
      return;
    }
    // Electron comes back out to the frame it last set itself, not to where the window was dragged since, and that
    // frame is also its normal bounds, which window-state.mjs saves to pick the screen it reopens on. Setting the
    // window's own bounds makes them the ones it comes back to.
    window.setBounds(window.getBounds());
    // Electron notes the options it found before it sets its own, and puts those back on the way out.
    window.setSimpleFullScreen(true);
    try { presentation?.set(HIDE_MENU_BAR); }
    catch (error) { console.warn('The menu bar could not be hidden:', error.message); }
    keysToPage();
    tell();
  };
  const leave = () => {
    switching = false;
    forPage = false;
    if (window.isDestroyed()) return;
    if (window.isSimpleFullScreen()) {
      window.setSimpleFullScreen(false);
      keysToPage();
      tell();
    } else if (window.isFullScreen()) window.setFullScreen(false);
  };
  window.on('enter-full-screen', enter);
  window.on('leave-full-screen', () => {
    if (!switching) return;
    switching = false;
    enter();
  });
  window.on('enter-html-full-screen', () => {
    if (isFullscreen(window)) return;
    enter();
    forPage = true;
  });
  window.on('leave-html-full-screen', () => { if (forPage) leave(); });
  return { enter, leave, toggle: () => (isFullscreen(window) ? leave() : enter()), isOn: () => isFullscreen(window) };
}
