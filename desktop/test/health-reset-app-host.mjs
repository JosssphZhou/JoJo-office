// Isolated, invisible Electron host for the real application entry (main.mjs in the folder given by HEALTH_TEST_ENTRY)
// against an office that resets each health check after connecting (HEALTH_TEST_PORT). The reset lands before the
// request is written: the event loop is held in each socket's 'connect' event ahead of the client's own listener.
// Electron's "Uncaught Exception" dialog is recorded instead of shown. Prints what happened after a few health checks.
import dc from 'node:diagnostics_channel';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog } from 'electron';

const data = mkdtempSync(path.join(os.tmpdir(), 'office-health-reset-'));
app.setPath('userData', path.join(data, 'user'));
// HEALTH_TEST_REAL_LOGS=1 leaves the logs folder as the app has it (~/Library/Logs/<app name>).
if (process.env.HEALTH_TEST_REAL_LOGS !== '1') app.setAppLogsPath(path.join(data, 'logs'));
app.dock?.hide();
BrowserWindow.prototype.show = function () {};
BrowserWindow.prototype.focus = function () {};
const dialogs = [];
dialog.showErrorBox = (title, content) => { dialogs.push(`${title}: ${content.split('\n').slice(0, 2).join(' ')}`); };
dc.subscribe('net.client.socket', ({ socket }) => socket.prependListener('connect', () => {
  const until = Date.now() + 200;
  while (Date.now() < until);
}));
process.env.AGENT_OFFICE_DESKTOP_PORT = process.env.HEALTH_TEST_PORT;
await import(path.join(process.env.HEALTH_TEST_ENTRY, 'main.mjs'));
// HEALTH_TEST_THROW=1: some other failure nobody catches, to see where it goes.
if (process.env.HEALTH_TEST_THROW === '1') setTimeout(() => { throw new Error('health-reset-app-host test failure'); }, 1000);
setTimeout(() => {
  let log = '';
  try { log = readFileSync(path.join(app.getPath('logs'), 'main.log'), 'utf8'); } catch {}
  const pages = BrowserWindow.getAllWindows().map((w) => w.webContents.getURL().split('/').at(-1));
  process.stdout.write(JSON.stringify({ logs: app.getPath('logs'), dialogs, logged: log.split('\n').filter((l) => /^\d{4}-/.test(l)), pages }) + '\n');
  app.exit(0);
}, Number(process.env.HEALTH_TEST_MS || 8000));
