// Isolated, invisible Electron development host. Imports the real application entry.
// Only the OS chooser/capture and OS permission response are replaced for unattended testing.
import { app, BrowserWindow, desktopCapturer, dialog, session, systemPreferences, webContents } from 'electron';
app.setPath('userData', process.env.SCREEN_TEST_USER_DATA);
app.dock?.hide();
BrowserWindow.prototype.show = function () {};
BrowserWindow.prototype.focus = function () {};
app.whenReady().then(async () => {
// The whiteboard is unrelated to capture; never let this fixture read local Linear credentials.
session.defaultSession.webRequest.onBeforeRequest({ urls: [`${process.env.SCREEN_TEST_BASE}/linear/board*`] },
  (_details, callback) => callback({ cancel: true }));
let status = 'granted';
globalThis.screenTestTrace = [];
systemPreferences.getMediaAccessStatus = () => status;
globalThis.screenTestStatus = value => { status = value; };
const setHandler = session.defaultSession.setDisplayMediaRequestHandler.bind(session.defaultSession);
session.defaultSession.setDisplayMediaRequestHandler = (handler, options) => {
  globalThis.screenTestPickerOptions = options;
  setHandler((request, callback) => {
    globalThis.screenTestRequests = (globalThis.screenTestRequests ?? 0) + 1;
    globalThis.screenTestTrace.push({ origin: request.securityOrigin, url: request.frame?.url,
      top: request.frame === request.frame?.top, gesture: request.userGesture, video: request.videoRequested });
    return handler(request, result => {
      globalThis.screenTestTrace.push({ selected: !!result?.video });
      callback(result);
    });
  }, { ...options, useSystemPicker: false });
};
desktopCapturer.getSources = async () => [webContents.getAllWebContents().find(c => c.getURL().startsWith(process.env.SCREEN_TEST_BASE)).mainFrame];
dialog.showMessageBox = async () => ({ response: 0 });
const realOpen = (await import('electron')).shell;
realOpen.openExternal = async url => { globalThis.screenTestOpened = url; };
await import('../main.mjs');
});
