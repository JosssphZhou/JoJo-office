import { microphonePermission } from './microphone.mjs';
import { autoLogin } from './auto-login.mjs';
import { app, BrowserWindow, Menu, screen, session, shell, desktopCapturer, dialog, globalShortcut, ipcMain, systemPreferences, webContents } from 'electron';
import path from 'node:path';
import { appendFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Connection } from './service.mjs';
import { OFFICE, webPreferences, protectContents, configurePermissions } from './security.mjs';
import { restoreState, saveState } from './window-state.mjs';
import { configureDisplayMedia, configureScreenAccess, officeFrame } from './display-media.mjs';
import { immersiveFullscreen, tellFullscreen } from './fullscreen.mjs';
import { catchCmdEscape } from './cmd-escape.mjs';

app.setName('Agent 办公室');
// A failure nothing else caught goes to ~/Library/Logs/Agent 办公室/main.log and the office keeps running; without a
// handler Electron puts an "Uncaught Exception" dialog over the office (10-08, a health check the office reset). The
// health check retries on its own every few seconds (service.mjs).
const logFailure = (error) => {
  try {
    mkdirSync(app.getPath('logs'), { recursive: true });
    appendFileSync(path.join(app.getPath('logs'), 'main.log'), `${new Date().toISOString()} ${error?.stack ?? error}\n`);
  } catch { /* Nowhere left to tell. */ }
};
process.on('uncaughtException', logFailure);
process.on('unhandledRejection', logFailure);
let window;
let immersive;
let connection;
let timer;
// Hides the menu bar outright in fullscreen (see presentation.m). A source run without it (node desktop/native.mjs
// builds it) still goes fullscreen, with the menu bar only hiding automatically.
const presentation = (() => {
  if (process.platform !== 'darwin') return null;
  try { return createRequire(import.meta.url)('./presentation.node'); }
  catch (error) { console.warn('presentation.node did not load, so the menu bar will slide down in fullscreen:', error.message); return null; }
})();

function focusOffice() {
  if (!window || window.isDestroyed()) return createWindow();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function createWindow() {
  const stateFile = path.join(app.getPath('userData'), 'window.json');
  const { maximized, fullscreen, ...bounds } = restoreState(stateFile, screen.getAllDisplays());
  window = new BrowserWindow({ ...bounds, minWidth: 360, minHeight: 480,
    title: 'Agent 办公室', backgroundColor: '#202e36', show: false,
    // The page's fullscreen goes immersive too (fullscreen.mjs), not into macOS's own.
    webPreferences: { ...webPreferences, disableHtmlFullscreenWindowResize: true, preload: path.join(import.meta.dirname, 'preload.cjs') } });
  const current = window;
  if (maximized) current.maximize();
  const covering = immersiveFullscreen(current, { presentation, tell: tellFullscreen(current) });
  immersive = covering;
  // Shown first, so it covers the screen its saved bounds are on.
  current.once('ready-to-show', () => { current.show(); if (fullscreen) covering.enter(); });
  catchCmdEscape(current, globalShortcut);
  let waiting = false;
  connection = new Connection({
    load: async url => { waiting = false; await autoLogin(current.webContents.session); await current.loadURL(url); },
    waiting: async () => {
      if (waiting || current.isDestroyed()) return;
      waiting = true;
      try { await current.loadFile(path.join(import.meta.dirname, 'waiting.html')); }
      catch { waiting = false; }
    },
  });
  const monitor = connection;
  current.webContents.on('did-navigate', (_event, url) => {
    if (!monitor.busy && url.startsWith(OFFICE + '/')) {
      const parsed = new URL(url);
      monitor.path = parsed.pathname + parsed.search + parsed.hash;
    }
  });
  current.webContents.on('did-fail-load', (_event, code, _description, url, mainFrame) => {
    if (mainFrame && code !== -3 && url.startsWith(OFFICE + '/')) {
      monitor.online = false;
      void monitor.waiting();
    }
  });
  current.webContents.on('render-process-gone', () => { waiting = false; monitor.retry(); });
  current.on('close', () => saveState(stateFile, current));
  current.on('closed', () => { monitor.stop(); clearInterval(timer); window = undefined; immersive = undefined; });
  timer = setInterval(() => void monitor.tick(), 3000);
  void monitor.tick();
  installMenu();
}

function installMenu() {
  const view = path => { focusOffice(); connection.navigate(path); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' },
      { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: '视图', submenu: [
      { label: '刷新', accelerator: 'CmdOrCtrl+R', click: () => {
        const focused = BrowserWindow.getFocusedWindow();
        if (focused && focused !== window) focused.reload(); else { focusOffice(); connection.retry(); }
      } },
      { label: '第一视角', accelerator: 'CmdOrCtrl+1', click: () => view('/') },
      { label: '俯视办公室', accelerator: 'CmdOrCtrl+2', click: () => view('/?overview') },
      { type: 'separator' },
      // The office's window goes immersive (fullscreen.mjs); another one, a game's say, macOS's own way.
      { label: '开关全屏', accelerator: 'Ctrl+Command+F', click: () => {
        const focused = BrowserWindow.getFocusedWindow();
        if (focused && focused !== window) focused.setFullScreen(!focused.isFullScreen()); else immersive?.toggle();
      } },
      { label: '打开开发者工具', role: 'toggleDevTools' },
    ] },
    { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' },
      { type: 'separator' }, { role: 'front' }] },
  ]));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (app.isReady()) focusOffice(); });
  app.on('web-contents-created', (_event, contents) => protectContents(contents, url => shell.openExternal(url)));
  app.on('activate', () => { if (app.isReady()) focusOffice(); });
  app.on('before-quit', () => { connection?.stop(); clearInterval(timer); });
  app.whenReady().then(() => {
    configurePermissions(session.defaultSession, microphonePermission({ dialog, BrowserWindow, systemPreferences }));
    configureDisplayMedia(session.defaultSession, { desktopCapturer, dialog, BrowserWindow, webContents });
    configureScreenAccess(ipcMain, { systemPreferences, shell });
    // ☰ → Exit full screen, from the office's page in the office's window only.
    ipcMain.handle('office:exit-fullscreen', event => {
      if (!window || event.sender !== window.webContents || !officeFrame(event.senderFrame)) throw new Error('Only the office leaves its fullscreen');
      immersive?.leave();
    });
    createWindow();
  });
}
