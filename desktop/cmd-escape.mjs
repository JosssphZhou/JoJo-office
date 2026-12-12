// ⌘Esc, a terminal window's way out, never reaches the page in a Mac window: measured on 2026-10-04 with real
// key events (cliclick and System Events), an Electron window and a plain Chromium window each got ⌘ going
// down and up and no Escape at all, in the page and in the main process's before-input-event alike, while a
// hot key registered with the system for ⌘Esc fired every time. So while the office's window has the focus
// the client holds ⌘Esc as that hot key and hands it to the page as the key it is: an Escape with ⌘ going down
// on whatever has the focus, which the page closes its window with (live-terminal/keys.ts, ui/dom.ts) as it
// does where the key arrives. Only while a window is open in the page: the office itself has no ⌘Esc.

export const CMD_ESCAPE = 'Command+Escape';

/** What the page runs for ⌘Esc: true when a window was open to hand it to. */
export const cmdEscapeScript = `(() => {
  if (!document.getElementById('modal-root')?.childElementCount) return false;
  const at = document.activeElement ?? document.body;
  at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, metaKey: true, bubbles: true, cancelable: true, composed: true }));
  return true;
})()`;

/** Holds ⌘Esc for `window` while it has the focus, and lets go of it when it loses it or closes. */
export function catchCmdEscape(window, globalShortcut, platform = process.platform) {
  if (platform !== 'darwin') return;
  const press = () => {
    if (!window.isDestroyed()) void window.webContents.executeJavaScript(cmdEscapeScript).catch(() => {});
  };
  const take = () => { if (!globalShortcut.isRegistered(CMD_ESCAPE)) globalShortcut.register(CMD_ESCAPE, press); };
  const free = () => { if (globalShortcut.isRegistered(CMD_ESCAPE)) globalShortcut.unregister(CMD_ESCAPE); };
  window.on('focus', take);
  window.on('blur', free);
  window.on('closed', free);
  if (window.isFocused()) take();
}
