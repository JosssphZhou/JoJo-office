// Imports the actual desktop entry without showing a window or taking foreground focus.
import { app, BrowserWindow, session } from 'electron';
app.setPath('userData', process.env.DESKTOP_TEST_USER_DATA);
app.dock?.hide();
BrowserWindow.prototype.show = function () {};
BrowserWindow.prototype.focus = function () {};
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] },
    ({ url }, callback) => callback({ cancel: !url.startsWith(process.env.DESKTOP_TEST_BASE + '/') || url.startsWith(process.env.DESKTOP_TEST_BASE + '/linear/board') }));
  await import('../main.mjs');
});
