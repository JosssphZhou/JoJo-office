import { randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, inflateSync } from 'node:zlib';
import { PHOTO_HAND_IN_MS, PHOTO_ID, PHOTO_MAX_BYTES, PHOTO_MAX_SIDE, PHOTOS_SHOWN, type PhotoInfo } from '../shared/photo-booth.js';
import type { Client } from './office/client.js';
import type { Ctx } from './office/context.js';
import { visitorOf } from './visitor-rules/policy.js';

// The lobby's photo booth (shared/photo-booth.ts): the boss's photo folder, the photos on the wall, and the one-time
// passes that let the boss's page hand in a picture. The folder is the boss's own (~/Pictures/3D 办公室合照), so
// the office only ever writes PNGs it has checked, under names it makes, and only ever shows the newest six of its
// own: never another file in that folder, nor anything a link in it leads to.

declare module './config.js' {
  interface Config {
    /** Where the booth keeps its photos (tests and the throwaway offices set it); else AGENT_OFFICE_PHOTO_DIR, else ~/Pictures/3D 办公室合照. */
    photoDir?: string;
  }
}

/** The folder the photos go in. */
export const photoDir = (ctx: Pick<Ctx, 'cfg'>) => ctx.cfg.photoDir || process.env.AGENT_OFFICE_PHOTO_DIR || path.join(os.homedir(), 'Pictures', '3D 办公室合照');

/** A photo's file name: 「合照-」, the date and the time (the office's own clock, local time), a number after when two came the same second. */
const FILE = /^合照-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})(?:-(\d{1,2}))?\.png$/;
const fileOf = (id: string) => `合照-${id}.png`;
const pad = (n: number) => String(n).padStart(2, '0');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Bytes per pixel for the PNGs the office takes: 8-bit truecolor (2) and truecolor with alpha (6), which a canvas writes. */
const CHANNELS: Record<number, number> = { 2: 3, 6: 4 };

/**
 * What's wrong with `png` as a photo, or null when it's one the office keeps: a whole PNG, every chunk's checksum
 * right, 8-bit color at most PHOTO_MAX_SIDE pixels along a side, not interlaced, its pixels all there once unpacked
 * (so a small file can't unpack to something huge), and nothing after its end.
 */
export function pngProblem(png: Buffer): string | null {
  if (png.length > PHOTO_MAX_BYTES) return 'too large';
  if (png.length < SIGNATURE.length + 25 || !png.subarray(0, 8).equals(SIGNATURE)) return 'not a PNG';
  let at = 8;
  let header: { width: number; height: number; channels: number } | undefined;
  const data: Buffer[] = [];
  let ended = false;
  while (at < png.length) {
    if (ended) return 'something after the end';
    if (at + 12 > png.length) return 'cut short';
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || at + 12 + length > png.length) return 'broken chunk';
    const body = png.subarray(at + 8, at + 8 + length);
    if (crc32(png.subarray(at + 4, at + 8 + length)) !== png.readUInt32BE(at + 8 + length)) return 'bad checksum';
    if (!header && type !== 'IHDR') return 'no header';
    if (type === 'IHDR') {
      if (header || length !== 13) return 'bad header';
      const [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      const channels = CHANNELS[body[9]];
      if (!width || !height || width > PHOTO_MAX_SIDE || height > PHOTO_MAX_SIDE) return 'wrong size';
      if (body[8] !== 8 || !channels || body[10] !== 0 || body[11] !== 0 || body[12] !== 0) return 'not a plain 8-bit picture';
      header = { width, height, channels };
    } else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') ended = true;
    at += 12 + length;
  }
  if (!header || !ended || !data.length) return 'cut short';
  // Each row is a filter byte and its pixels: unpacked, the picture is exactly this long.
  const raw = header.height * (1 + header.width * header.channels);
  let pixels: Buffer;
  try {
    pixels = inflateSync(Buffer.concat(data), { maxOutputLength: raw + 1 });
  } catch {
    return 'broken pixels';
  }
  return pixels.length === raw ? null : 'broken pixels';
}

/** The width and height a PNG says it is, from its header (which pngProblem has checked). */
const sizeOf = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/**
 * The boss's photo folder as the booth sees it: the newest of its own photos for the wall, each one read only while
 * it's one of them, and a new one kept under a name the office makes. A folder that isn't there yet has no photos.
 */
export class PhotoAlbum {
  private shown: PhotoInfo[] | undefined;
  private shownAt = 0;

  constructor(readonly dir: string) {}

  /** The newest photos, newest first, as the wall shows them: looked up again every few seconds, so one taken out of the folder by hand comes off. */
  latest(now = Date.now()): PhotoInfo[] {
    if (!this.shown || now - this.shownAt > 3000) {
      this.shown = this.scan();
      this.shownAt = now;
    }
    return this.shown.map((p) => ({ ...p }));
  }

  /** Photo `id`'s PNG, while it's on the wall: nothing for any other id, file or link. */
  read(id: string): Buffer | undefined {
    if (!PHOTO_ID.test(id) || !this.latest().some((p) => p.id === id)) return undefined;
    const file = this.plainFile(fileOf(id));
    if (!file) return undefined;
    try {
      const png = readFileSync(file);
      return pngProblem(png) ? undefined : png;
    } catch {
      return undefined;
    }
  }

  /** Keeps `png` (checked already) as the newest photo, taken `now`: its id, or why it couldn't be kept. */
  save(png: Buffer, now = new Date()): PhotoInfo | { error: string } {
    const problem = pngProblem(png);
    if (problem) return { error: problem };
    try {
      mkdirSync(this.dir, { recursive: true });
    } catch {
      return { error: 'no folder' };
    }
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    for (let n = 1; n < 100; n++) {
      const id = n === 1 ? stamp : `${stamp}-${n}`;
      try {
        // 'wx': never over a file that's there, nor through a link put where the name goes.
        writeFileSync(path.join(this.dir, fileOf(id)), png, { flag: 'wx', mode: 0o644 });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
        return { error: 'not written' };
      }
      this.shown = undefined;
      return { id, at: now.getTime() };
    }
    return { error: 'not written' };
  }

  /** `name` in the folder when it's a regular file there of at most PHOTO_MAX_BYTES: not a link, not a folder, nowhere else. */
  private plainFile(name: string): string | undefined {
    const file = path.join(this.dir, name);
    try {
      const st = lstatSync(file);
      if (!st.isFile() || st.size > PHOTO_MAX_BYTES) return undefined;
      return path.dirname(realpathSync(file)) === realpathSync(this.dir) ? file : undefined;
    } catch {
      return undefined;
    }
  }

  /** The folder's newest photos: names the office makes, plain files, starting as a PNG of a size it would keep. Anything else there is left out. */
  private scan(): PhotoInfo[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    const found: { id: string; at: number; order: string }[] = [];
    for (const raw of names) {
      const name = raw.normalize('NFC');
      const m = FILE.exec(name);
      if (!m) continue;
      const [y, mo, d, h, mi, s, n] = m.slice(1).map(Number);
      const at = new Date(y, mo - 1, d, h, mi, s).getTime();
      if (!Number.isFinite(at)) continue;
      // By the time in the name; taken the same second, the later number is the later photo.
      found.push({ id: name.slice('合照-'.length, -'.png'.length), at, order: `${m.slice(1, 7).join('')}-${pad(n || 1)}` });
    }
    found.sort((a, b) => (a.order < b.order ? 1 : -1));
    const out: PhotoInfo[] = [];
    for (const f of found) {
      if (out.length >= PHOTOS_SHOWN) break;
      if (this.looksLikePhoto(fileOf(f.id))) out.push({ id: f.id, at: f.at });
    }
    return out;
  }

  /** Whether the start of `name` is a PNG header of a size the office keeps: the whole file is checked when it's read. */
  private looksLikePhoto(name: string): boolean {
    const file = this.plainFile(name);
    if (!file) return false;
    const head = Buffer.alloc(24);
    let fd: number | undefined;
    try {
      fd = openSync(file, 'r');
      if (readSync(fd, head, 0, 24, 0) !== 24) return false;
    } catch {
      return false;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    if (!head.subarray(0, 8).equals(SIGNATURE) || head.toString('latin1', 12, 16) !== 'IHDR') return false;
    const { width, height } = sizeOf(head);
    return width > 0 && height > 0 && width <= PHOTO_MAX_SIDE && height <= PHOTO_MAX_SIDE;
  }
}

const albums = new WeakMap<Ctx, PhotoAlbum>();
/** The office's photo album, made the first time it's wanted. */
export function albumOf(ctx: Ctx): PhotoAlbum {
  let album = albums.get(ctx);
  if (!album) albums.set(ctx, (album = new PhotoAlbum(photoDir(ctx))));
  return album;
}

/**
 * Whether `c` is the boss: the office's owner, signed in, as the castle has it (server/herdr/castle.ts): a session
 * the office signed, by the shared password, an admin's account or the account the office crowns. Never a visitor
 * of any kind, whatever name it goes by, and never a page on this computer that hasn't signed in.
 */
export function photoOwner(ctx: Ctx, c: Client): boolean {
  if (c.out || c.lanVisitor || visitorOf(c) || c.authenticated?.() !== true) return false;
  if (!c.accountId) return true;
  const account = ctx.accounts.get(c.accountId);
  return account?.role === 'admin' || (!!ctx.features.king && account?.name === ctx.features.king);
}

/** Who a pass was given to: the signed session's account, or the desktop app's sign-in, or neither (the shared password). */
export interface Signed {
  accountId?: string;
  desktopName?: string;
}

interface Pass {
  who: Signed;
  floor: string;
  until: number;
}

const passes = new WeakMap<Ctx, Map<string, Pass>>();

/** A one-time pass for the boss's page to hand in the picture `c`'s E is about to take on `floor`. */
export function issuePass(ctx: Ctx, c: Client, floor: string, flashAt: number): string {
  let mine = passes.get(ctx);
  if (!mine) passes.set(ctx, (mine = new Map()));
  for (const [key, pass] of mine) if (pass.until <= Date.now()) mine.delete(key);
  const key = randomBytes(24).toString('base64url');
  mine.set(key, { who: { accountId: c.accountId, desktopName: c.desktopName }, floor, until: flashAt + PHOTO_HAND_IN_MS });
  return key;
}

/**
 * The pass `key` when it is one, still good and given to the same signed-in owner as `who`: the floor it was for.
 * `use` spends it, so it hands in one picture only.
 */
export function checkPass(ctx: Ctx, key: unknown, who: Signed, use: boolean, now = Date.now()): string | undefined {
  const mine = passes.get(ctx);
  if (typeof key !== 'string' || !mine) return undefined;
  const pass = mine.get(key);
  if (!pass || pass.until <= now || pass.who.accountId !== who.accountId || pass.who.desktopName !== who.desktopName) return undefined;
  if (use) mine.delete(key);
  return pass.floor;
}
