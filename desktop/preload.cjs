const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('officeScreenCapture', {
  status: () => ipcRenderer.invoke('office:screen-status'),
  openSettings: () => ipcRenderer.invoke('office:screen-settings'),
});
// ☰ → Exit full screen: the one thing the page may do to the window's fullscreen (see fullscreen.mjs).
contextBridge.exposeInMainWorld('officeFullscreen', {
  exit: () => ipcRenderer.invoke('office:exit-fullscreen'),
});
