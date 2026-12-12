import { OFFICE } from './security.mjs';

export const SCREEN_SETTINGS = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';

function officeOrigin(raw) {
  try { return new URL(raw).origin === OFFICE; }
  catch { return false; }
}

// Capture is only reachable from the configured office's top frame, with a fresh gesture.
export function officeFrame(frame) {
  try { return !!frame && frame === frame.top && officeOrigin(frame.url); }
  catch { return false; }
}

export function configureDisplayMedia(session, { desktopCapturer, dialog, BrowserWindow, webContents }) {
  session.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!officeFrame(request.frame) || !officeOrigin(request.securityOrigin) || !request.userGesture || !request.videoRequested) {
      callback(null);
      return;
    }
    let video;
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
      if (!sources.length) { callback(null); return; }
      // On macOS 15+ the system picker runs instead of this fallback. Never select a
      // screen automatically on systems without that picker: the user chooses a source.
      const owner = BrowserWindow.fromWebContents(webContents.fromFrame(request.frame));
      const options = { title: '共享屏幕', message: '共享屏幕',
        buttons: [...sources.map(s => s.name), '取消'], cancelId: sources.length, defaultId: sources.length };
      const { response } = await (owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options));
      if (officeFrame(request.frame) && Number.isInteger(response) && response >= 0 && response < sources.length) video = sources[response];
    } catch {
      // Cancel once, including capture/chooser errors. null is Electron's cancellation
      // value; an empty object throws when the requested video is missing.
    }
    callback(video ? { video } : null);
  }, { useSystemPicker: true });
}

export function configureScreenAccess(ipcMain, { systemPreferences, shell, platform = process.platform }) {
  ipcMain.handle('office:screen-status', event => {
    if (!officeFrame(event.senderFrame)) throw new Error('Screen access is only available to the office');
    return platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'granted';
  });
  ipcMain.handle('office:screen-settings', async event => {
    if (!officeFrame(event.senderFrame) || platform !== 'darwin') throw new Error('Screen settings are unavailable');
    await shell.openExternal(SCREEN_SETTINGS);
  });
}
