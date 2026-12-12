// The time machine's films: the office's day-long timelapses (`npm run timelapse`, see docs/延时回放.md),
// one folder of `<date>.mp4`, with `<date>-2.mp4` and so on for another the same day. Only files in that
// folder named that way are ever named or served, so nothing else in it, or outside it, is in reach.

import { lstatSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Where the timelapse script puts them (AGENT_OFFICE_TIMELAPSE_DIR changes it, in tests and on other machines). */
export const timelapseDir = () => process.env.AGENT_OFFICE_TIMELAPSE_DIR || path.join(os.homedir(), 'Movies/agent-office-timelapse');

/** A file written less than this long ago may still be being put together by ffmpeg, so it isn't picked yet (ms). */
export const SETTLE_MS = 5_000;

const NAME = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.mp4$/;

export interface Timelapse {
  name: string;
  /** The day it was recorded, YYYY-MM-DD, from its name. */
  date: string;
  /** Which of that day's it is: 1, then 2 for `<date>-2.mp4`, and so on. */
  take: number;
  size: number;
  mtimeMs: number;
}

/** The day `ms` falls on where the office runs, as the timelapse script names its files. */
export function localDate(ms: number = Date.now()): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Every regular file in `dir` named as a timelapse is. Links are left out, so a link can't lead out of the folder. */
export function listTimelapses(dir: string = timelapseDir()): Timelapse[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: Timelapse[] = [];
  for (const name of names) {
    const m = NAME.exec(name);
    if (!m) continue;
    try {
      const st = lstatSync(path.join(dir, name));
      if (st.isFile()) out.push({ name, date: m[1], take: m[2] ? Number(m[2]) : 1, size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      // gone since the listing
    }
  }
  return out;
}

/** The newest finished one: the latest day's last take, leaving out one written in the last SETTLE_MS. Undefined when there's none. */
export function latestTimelapse(dir: string = timelapseDir(), now: number = Date.now()): Timelapse | undefined {
  return listTimelapses(dir)
    .filter((t) => now - t.mtimeMs >= SETTLE_MS && t.size > 0)
    .sort((a, b) => (a.date === b.date ? b.take - a.take : a.date < b.date ? 1 : -1))[0];
}

/** The path of the timelapse called `name`, or undefined when it isn't one the time machine may serve. */
export function timelapsePath(name: string, dir: string = timelapseDir()): string | undefined {
  if (!NAME.test(name)) return undefined;
  const hit = listTimelapses(dir).find((t) => t.name === name);
  return hit && path.join(dir, hit.name);
}
