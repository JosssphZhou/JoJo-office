// The parts of the time-lapse recorder (timelapse.mjs) that need no browser: reading its options, working out
// how many frames to take, where the video goes, and the ffmpeg command that squeezes the frames into 30 s.

import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Where the videos go unless --out says otherwise. */
export const DEFAULT_OUT_DIR = path.join(os.homedir(), 'Movies/agent-office-timelapse');
/** How long the finished video is, and how big. */
export const VIDEO = { seconds: 30, width: 1080, height: 1920, fps: 30 };

/** "90" and "90s" are 90 seconds, "3m" is 180, "2h" is 7200. Returns seconds, or undefined if it isn't a length of time. */
export function parseSeconds(text) {
  const m = /^(\d+(?:\.\d+)?)\s*(s|m|h)?$/i.exec(String(text ?? '').trim());
  if (!m) return undefined;
  const n = Number(m[1]) * { s: 1, m: 60, h: 3600 }[(m[2] ?? 's').toLowerCase()];
  return n > 0 ? n : undefined;
}

/** "19:00" is 19:00 on the day of `now` (which may be past already). Returns a Date, or undefined if it isn't a time of day. */
export function parseClock(text, now = new Date()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? '').trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return undefined;
  const at = new Date(now);
  at.setHours(+m[1], +m[2], 0, 0);
  return at;
}

/**
 * The options from the command line: `--duration 3m --interval 3s` records for three minutes, a frame every
 * three seconds; with no --duration it records until --until (19:00), a frame every --interval (2 minutes).
 * Throws a message for anything it can't use.
 */
export function parseArgs(argv, now = new Date()) {
  const opts = { url: 'http://127.0.0.1:4650/?overview&blurfps=2', out: DEFAULT_OUT_DIR, interval: 120, until: '19:00', duration: undefined, keepFrames: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--duration') opts.duration = parseSeconds(value()) ?? fail(a);
    else if (a === '--interval') opts.interval = parseSeconds(value()) ?? fail(a);
    else if (a === '--until') opts.until = value();
    else if (a === '--url') opts.url = value();
    else if (a === '--frames') opts.frames = value().replace(/^~(?=$|\/)/, os.homedir());
    else if (a === '--out') opts.out = value().replace(/^~(?=$|\/)/, os.homedir());
    else if (a === '--keep-frames') opts.keepFrames = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown option ${a}`);
  }
  if (opts.duration === undefined && !parseClock(opts.until, now)) throw new Error(`--until wants a time like 19:00, not "${opts.until}"`);
  if (opts.duration !== undefined && opts.duration < opts.interval) throw new Error('--duration is shorter than --interval: that is less than one frame');
  return opts;
}
const fail = (flag) => {
  throw new Error(`${flag} wants a length of time like 90, 3m or 2h`);
};

/** When recording stops: `duration` seconds from `start`, or the next --until time of day. */
export function endTime(opts, start) {
  if (opts.duration !== undefined) return new Date(start.getTime() + opts.duration * 1000);
  return parseClock(opts.until, start);
}

/** How many frames recording from `start` to `end` takes, a frame every `interval` seconds, the first at once. */
export function frameCount(start, end, interval) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / (interval * 1000)) + 1);
}

/** The frame rate that makes `frames` pictures last exactly 30 s. */
export const inputRate = (frames) => frames / VIDEO.seconds;

/** `<dir>/<YYYY-MM-DD>.mp4`, or `-2`, `-3`… on the end when that is already there: an earlier video is never written over. */
export function freshVideoPath(dir, date = new Date(), exists = existsSync) {
  const day = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  for (let n = 1; ; n++) {
    const file = path.join(dir, n === 1 ? `${day}.mp4` : `${day}-${n}.mp4`);
    if (!exists(file)) return file;
  }
}

/**
 * The ffmpeg arguments that turn numbered pictures (`framesDir/00001.jpg`…, already 1080×1920) into the video.
 * `-n` makes ffmpeg refuse to write over a file.
 */
export function ffmpegArgs(framesDir, frames, outFile) {
  const { fps, seconds } = VIDEO;
  return ['-hide_banner', '-loglevel', 'error', '-n', '-framerate', String(inputRate(frames)), '-i', path.join(framesDir, '%05d.jpg'), '-vf', 'format=yuv420p', '-r', String(fps), '-t', String(seconds), '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-movflags', '+faststart', outFile];
}

/** "10 月 2 日 周五" for the title of the video. */
export function dayTitle(date) {
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 周${'日一二三四五六'[date.getDay()]}`;
}

/** "18:19" */
export const clockText = (date) => date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** How far along the day `at` is between `from` and `to`, 0 to 1. */
export function dayProgress(at, from, to) {
  const span = to.getTime() - from.getTime();
  return span <= 0 ? 1 : Math.min(1, Math.max(0, (at.getTime() - from.getTime()) / span));
}

/**
 * Which floor to film. The lobby seats nobody since 10-06 (agents sit on their project's floor, the unnamed ones on
 * 「其他」), so the page's first floor is usually empty. Keep `current` while anyone works there, so the day stays on
 * one floor; otherwise the floor with the most workers, then the most busy ones. Floors still being cloned can't be
 * visited. Undefined when there are no floors.
 */
export function pickFloor(floors, current) {
  const open = floors.filter((f) => !f.cloning);
  const here = open.find((f) => f.id === current);
  if (here && here.workers > 0) return here.id;
  return [...open].sort((a, b) => b.workers - a.workers || b.busy - a.busy)[0]?.id;
}
