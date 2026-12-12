#!/usr/bin/env node
// Capture the office only when a frame is due; no office page lives between pictures.
// See docs/延时回放.md for recording, resuming and hardware rendering.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { COMPOSE_HTML, composeScript } from './timelapse-compose.mjs';
import { openFrames } from './timelapse-frames.mjs';
import { VIDEO, clockText, dayProgress, dayTitle, endTime, ffmpegArgs, frameCount, freshVideoPath, parseArgs, pickFloor } from './timelapse-lib.mjs';

const HELP = `Usage: npm run timelapse -- [--duration 3m] [--interval 3s] [--until 19:00] [--url <address>] [--out <folder>] [--frames <folder>] [--keep-frames]
Without --duration it records from now until --until (default 19:00), a frame every --interval (default 2m).
The video is ${VIDEO.seconds} s, ${VIDEO.width}x${VIDEO.height}, in ~/Movies/agent-office-timelapse/<date>.mp4; an earlier one is never written over.
--frames resumes <folder>/raw and always preserves that folder.`;
const SHOT = { width: 1000, height: 1000 };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log(new Date().toLocaleTimeString('en-GB'), ...args);
let opts;
try { opts = parseArgs(process.argv.slice(2)); }
catch (error) { console.error(error.message + '\n\n' + HELP); process.exit(2); }
if (opts.help) { console.log(HELP); process.exit(0); }
let start = new Date();
let end = endTime(opts, start);
let planned = frameCount(start, end, opts.interval);
if (planned < 2) {
  console.error(`Nothing to record: ${end.toLocaleTimeString('en-GB')} is too close (or already past) for a frame every ${opts.interval} s.`);
  process.exit(2);
}
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  stopping = true;
  log(`${sig}: stopping early and making the video from what there is`);
});

async function main() {
  const recording = openFrames(opts.frames);
  const { frames } = recording;
  let browser;
  let composed;
  let success = false;
  try {
    log('Pictures in', recording.root, `(${frames.length} existing)`);
    log(`Recording ${opts.url} until ${end.toLocaleTimeString('en-GB')}: ${planned} new frames, one every ${opts.interval} s`);
    browser = await chromium.launch({
      executablePath: process.env.TIMELAPSE_CHROME || undefined,
      // macOS headless-shell supports Metal. Elsewhere let Chromium choose its native GPU backend.
      args: process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] : [],
    });
    // The office's own words follow the browser's language; the day is filmed the way the boss sees it, in Chinese.
    const context = await browser.newContext({ viewport: SHOT, deviceScaleFactor: 1, locale: 'zh-CN' });
    await context.addInitScript(() => localStorage.setItem('agent-office.quality', 'low'));
    // A page on this computer counts as the owner's, so with Buli voice on every frame's page took the single voice
    // channel and started the recognizer every two minutes; the boss's own window could then be refused for 30 s.
    await context.addInitScript(() => localStorage.setItem('agent-office.buli-voice', 'off'));
    let taken = 0;
    /** The floor the day is filmed on (pickFloor): kept while anyone works there. */
    let floor;
    for (let i = 0; i < planned && !stopping; i++) {
      const due = start.getTime() + i * opts.interval * 1000;
      while (!stopping && Date.now() < due) await wait(Math.min(1000, due - Date.now()));
      if (stopping) break;
      const page = await context.newPage();
      try {
        await page.goto(opts.url, { waitUntil: 'load', timeout: 60_000 });
        // The office is in (floors listed) and the overview camera is up. The lobby the page opens on seats nobody
        // since 10-06, so waiting for workers here never ended: every frame timed out from 10-06 on.
        await page.waitForFunction(() => window.__office?.store?.floors?.length > 0 && window.__office?.camera?.position?.y > 15, null, { timeout: 90_000 });
        await page.waitForSelector('#loading', { state: 'detached', timeout: 60_000 });
        floor = pickFloor(await page.evaluate(() => window.__office.store.floors.map(({ id, workers, busy, cloning }) => ({ id, workers, busy, cloning }))), floor);
        if (floor && await page.evaluate(() => window.__office.store.floor) !== floor) {
          await page.evaluate((id) => window.__office.switchFloor(id), floor);
          // On the floor with its workers in, unless nobody works there.
          await page.waitForFunction((id) => {
            const o = window.__office;
            return o.store.floor === id && (o.store.workers.size > 0 || !o.store.floors.find((f) => f.id === id)?.workers) && o.camera.position.y > 15;
          }, floor, { timeout: 60_000 });
        }
        // Keep the original camera settling time. A fresh page also receives current worker state.
        await page.waitForTimeout(3000);
        if (i === 0 && opts.duration !== undefined) {
          start = new Date();
          end = endTime(opts, start);
          planned = frameCount(start, end, opts.interval);
        }
        const stamp = await page.evaluate(() => {
          const office = window.__office;
          // The counts in the corner are the whole building's, as when everyone sat in the lobby.
          const floors = office.store.floors;
          const gl = office.renderer.getContext();
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          return { working: floors.reduce((n, f) => n + (f.busy ?? 0), 0), waiting: floors.reduce((n, f) => n + (f.waiting ?? 0), 0),
            renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable' };
        });
        if (taken === 0) log('WebGL renderer:', stamp.renderer, 'floor:', floor);
        const at = new Date();
        const file = recording.append(await page.screenshot({ type: 'jpeg', quality: 94 }), { at, working: stamp.working, waiting: stamp.waiting });
        taken++;
        log(`frame ${taken}/${planned}: ${file}`);
      } catch (error) {
        log('frame failed; trying a fresh page next time:', String(error.message).split('\n')[0]);
      } finally {
        // Closing destroys animation loops, workers, audio and the WebGL context, including on failure.
        await page.close();
      }
      // A slow load must not create a backlog that extends a short recording for hours.
      // Keep the wall-clock interval, skipping capture slots already missed.
      i = Math.max(i, Math.floor((Date.now() - start.getTime()) / (opts.interval * 1000)));
    }
    await context.close();
    if (frames.length < 2) throw new Error(`Only ${frames.length} frame(s): not enough for a video.`);
    composed = mkdtempSync(path.join(os.tmpdir(), 'office-timelapse-compose-'));
    log(`Drawing ${frames.length} frames`);
    await compose(browser, frames, composed);
    // No Chromium processes need to remain alive while ffmpeg encodes the video.
    await browser.close();
    browser = undefined;
    mkdirSync(opts.out, { recursive: true });
    const outFile = freshVideoPath(opts.out);
    log(`Making ${outFile} from ${frames.length} frames (${VIDEO.seconds} s out)`);
    const code = await new Promise((resolve, reject) => {
      spawn('ffmpeg', ffmpegArgs(composed, frames.length, outFile), { stdio: 'inherit' }).on('error', reject).on('close', resolve);
    });
    if (code !== 0) throw new Error(`ffmpeg failed (${code})`);
    success = true;
    log('Done:', outFile);
  } finally {
    await browser?.close().catch(() => {});
    recording.release();
    if (success && recording.owned && !opts.keepFrames) rmSync(recording.root, { recursive: true, force: true });
    else log('Pictures kept in', recording.root);
    if (composed) {
      if (success && !opts.keepFrames) rmSync(composed, { recursive: true, force: true });
      else log('Composed pictures kept in', composed);
    }
  }
}

async function compose(browser, frames, directory) {
  const html = path.join(directory, 'compose.html');
  writeFileSync(html, COMPOSE_HTML);
  const sheet = await browser.newPage({ viewport: { width: VIDEO.width, height: VIDEO.height }, deviceScaleFactor: 1 });
  await sheet.goto(pathToFileURL(html).href);
  const from = frames[0].at;
  const to = opts.duration === undefined ? end : frames.at(-1).at;
  for (const [i, stamp] of frames.entries()) {
    await sheet.evaluate(composeScript(), { src: pathToFileURL(stamp.file).href, date: dayTitle(stamp.at), clock: clockText(stamp.at), progress: dayProgress(stamp.at, from, to), from: clockText(from), to: clockText(to), working: stamp.working, waiting: stamp.waiting });
    await sheet.screenshot({ path: path.join(directory, String(i + 1).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 95 });
  }
  await sheet.close();
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
