import { execFile } from 'node:child_process';
import { get } from 'node:http';
import { promisify } from 'node:util';
import { desktopConfig } from './config.mjs';
import { OFFICE } from './security.mjs';

const run = promisify(execFile);
/**
 * Whether the office answers its health check. node:http, one connection per check, not fetch: Electron 44's fetch
 * (undici in Node 24.21) throws EINVAL from inside the socket's event when the office resets the connection while it goes
 * down, an uncaught exception Electron shows as a dialog over the office (10-08). Every failure here is just "not ready".
 */
export function isReady(baseURL = OFFICE) {
  return new Promise((resolve) => {
    const done = (ready) => { resolve(ready); request.destroy(); };
    const request = get(`${baseURL}/api/health`, { agent: false, timeout: 1800, headers: { 'cache-control': 'no-store' } }, (response) => {
      if (response.statusCode !== 200) return done(false);
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; if (body.length > 4096) done(false); });
      response.on('end', () => { try { done(JSON.parse(body).ok === true); } catch { done(false); } });
      response.on('error', () => done(false));
    });
    request.on('timeout', () => done(false));
    request.on('error', () => done(false));
  });
}
/**
 * What starts the office's launchd job `label`, or null when there is no job to start (no label is set): then the
 * client only waits for the office. No -k: an already running service must never be restarted by the client.
 */
export function kickstarter(label, launchctl = run, uid = process.getuid?.()) {
  if (!label) return null;
  return () => launchctl('/bin/launchctl', ['kickstart', `gui/${uid}/${label}`], { timeout: 5000 });
}

// One health request at a time; retries continue without stealing focus or restarting a live server.
export class Connection {
  constructor({ ready = isReady, start = kickstarter(desktopConfig.launchdLabel), load, waiting, now = Date.now }) {
    Object.assign(this, { ready, start, load, waiting, now });
    this.path = '/';
    this.online = false;
    this.busy = false;
    this.stopped = false;
    this.lastStart = -Infinity;
    this.generation = 0;
  }
  async tick() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      const ready = await this.ready();
      if (this.stopped) return;
      if (!ready) {
        this.online = false;
        await this.waiting();
        if (this.start && this.now() - this.lastStart >= 30_000) {
          this.lastStart = this.now();
          try { await this.start(); } catch { /* The waiting page offers a retry explanation. */ }
        }
      } else if (!this.online) {
        const generation = this.generation;
        try {
          const url = new URL(OFFICE + this.path);
          // The web app otherwise mistakes any Electron host for terminal-browser.
          url.searchParams.set('tb', '0');
          await this.load(url.href);
          this.online = generation === this.generation;
        } catch {
          this.online = false;
          if (!this.stopped) await this.waiting();
        }
      }
    } finally { this.busy = false; }
  }
  navigate(path) {
    this.path = path;
    this.online = false;
    this.generation++;
    void this.tick();
  }
  retry() { this.navigate(this.path); }
  stop() { this.stopped = true; }
}
