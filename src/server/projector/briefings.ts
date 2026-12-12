// The projector's films: the explainer videos the video pipeline puts in one folder. Only files in that
// folder whose names start with 「讲解-」 and end in .mp4 are ever named or served, so the folder's other
// files (demos, covers, previews of other work) stay out of reach, and so does anything outside it. The
// one exception is the pinned film (AGENT_OFFICE_BRIEFING_PIN): one .mp4 in that folder, named exactly,
// shown ahead of the newest explainer whatever its name starts with. Tests, previews and backups are
// never shown or served, pinned or not.

import { lstatSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Where the pipeline puts them (AGENT_OFFICE_BRIEFING_DIR changes it, in tests and on other machines). */
export const briefingDir = () => process.env.AGENT_OFFICE_BRIEFING_DIR || path.join(os.homedir(), 'Movies/agent-office-briefings');
/** The file in that folder to show ahead of the newest explainer, if any (AGENT_OFFICE_BRIEFING_PIN). */
export const briefingPin = () => process.env.AGENT_OFFICE_BRIEFING_PIN?.trim() || undefined;
export const BRIEFING_PREFIX = '讲解-';

/** A file written less than this long ago may still be growing, so it isn't picked yet (ms). */
export const SETTLE_MS = 5_000;

export interface Briefing {
  name: string;
  size: number;
  mtimeMs: number;
}

/** Whether `name` is a plain `.mp4` file name: no path, nothing hidden, no way out of the folder. */
function isPlainMp4(name: string): boolean {
  const n = name.normalize('NFC');
  return n === path.basename(n) && !n.includes('\\') && !n.includes('\0') && !n.startsWith('.') && n.toLowerCase().endsWith('.mp4');
}

/** Whether `name` is the name of a film the projector may show: a plain file name, 「讲解-…」, `.mp4`. */
export function isBriefingName(name: string): boolean {
  return isPlainMp4(name) && name.normalize('NFC').startsWith(BRIEFING_PREFIX);
}

/** A test film, a preview or a backup: kept in the same folder, but not for showing (any case of "backup"). */
export function isDraft(name: string): boolean {
  const n = name.normalize('NFC').toLowerCase();
  return n.includes('测试') || n.includes('预览') || n.includes('backup');
}

/** `name` in `dir` when it is a regular file there, not a link or a folder. */
function fileIn(dir: string, name: string): Briefing | undefined {
  try {
    const st = lstatSync(path.join(dir, name));
    return st.isFile() ? { name, size: st.size, mtimeMs: st.mtimeMs } : undefined;
  } catch {
    return undefined; // gone since the listing
  }
}

/** Every regular file in `dir` the projector may show. Links are left out, so a link can't lead out of the folder. */
export function listBriefings(dir: string = briefingDir()): Briefing[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter(isBriefingName).flatMap((name) => fileIn(dir, name) ?? []);
}

/**
 * The newest finished film by modification time (not a test, preview or backup, not one written in the
 * last SETTLE_MS), or undefined when there is none.
 */
export function latestBriefing(dir: string = briefingDir(), now: number = Date.now()): Briefing | undefined {
  return listBriefings(dir)
    .filter((b) => !isDraft(b.name) && now - b.mtimeMs >= SETTLE_MS)
    .sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? 1 : -1))[0];
}

/**
 * The pinned film: the regular file in `dir` called `pin`, any name but a plain `.mp4` one that isn't a
 * test, preview or backup. Undefined when there is no pin or it is none of those (missing, a link).
 */
export function pinnedBriefing(dir: string = briefingDir(), pin: string | undefined = briefingPin()): Briefing | undefined {
  if (!pin || !isPlainMp4(pin) || isDraft(pin)) return undefined;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return undefined;
  }
  // As it's spelled on disk, which may be the other Unicode form.
  const name = names.find((n) => n.normalize('NFC') === pin.normalize('NFC'));
  return name === undefined ? undefined : fileIn(dir, name);
}

/** The film to show: the pinned one, or else the newest. */
export function currentBriefing(dir: string = briefingDir(), now: number = Date.now()): Briefing | undefined {
  return pinnedBriefing(dir) ?? latestBriefing(dir, now);
}

/** The path of the film called `name`, or undefined when it isn't one the projector may serve. */
export function briefingPath(name: string, dir: string = briefingDir()): string | undefined {
  const n = name.normalize('NFC');
  const pinned = pinnedBriefing(dir);
  if (pinned?.name.normalize('NFC') === n) return path.join(dir, pinned.name);
  if (!isBriefingName(n) || isDraft(n)) return undefined;
  const hit = listBriefings(dir).find((b) => b.name.normalize('NFC') === n);
  return hit && path.join(dir, hit.name);
}

/** What a `Range` header asks for in a file of `size` bytes: a span, `none` (no or unusable header: send it all), or `bad` (416). */
export type RangeAsk = { kind: 'none' } | { kind: 'bad' } | { kind: 'span'; start: number; end: number };

export function parseRange(header: string | undefined, size: number): RangeAsk {
  // Anything but one `bytes=a-b` span (several spans, another unit, nonsense) is ignored: the whole file is a valid reply.
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (m[1] === '' && m[2] === '')) return { kind: 'none' };
  if (m[1] === '') {
    // The last N bytes.
    const n = Number(m[2]);
    return n === 0 || size === 0 ? { kind: 'bad' } : { kind: 'span', start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  if (m[2] !== '' && Number(m[2]) < start) return { kind: 'none' };
  if (start >= size) return { kind: 'bad' };
  return { kind: 'span', start, end: m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1) };
}
