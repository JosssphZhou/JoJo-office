// The lobby's photo booth (shared/photo-booth.ts, server/photo-booth.ts, ws/handlers/photo-booth.ts,
// http/routes/photo-booth.ts), on a real office with its LAN visitor entrance: only the boss's own E keeps a
// picture, what is handed in must be a PNG the office names itself, and the LAN door hands out the six photos on
// the wall and nothing else from the boss's photo folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import WebSocket from 'ws';
import { PHOTO_MAX_BYTES, PHOTO_STAND, PHOTO_UPLOAD_PATH, photoUrl } from '../src/shared/photo-booth.js';
import { PhotoAlbum } from '../src/server/photo-booth.js';
import { lanOffice } from './support/lan-visitor-office.js';

type Office = Awaited<ReturnType<typeof lanOffice>>;

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
/** A small PNG of one color, `w` by `h` (as the boss's page sends, smaller), with `text` in a tEXt chunk when given. */
function png(rgb: [number, number, number], w = 8, h = 6, text?: string): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w * 3 }, (_, i) => rgb[i % 3]))]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...(text ? [chunk('tEXt', Buffer.from(`Comment\0${text}`, 'latin1'))] : []),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!fn() && Date.now() < end) await wait(10);
  assert.ok(fn(), 'expected the office to answer');
}

/** The boss signing in through the office's one-time link, as the desktop app's sign-in or a sign-in link does: the session cookie. */
async function signIn(office: Office): Promise<string> {
  const base = `http://127.0.0.1:${office.port}`;
  const key = office.signInLink().split('key=')[1];
  const r = await fetch(`${base}/api/link`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie')!.split(';')[0];
}

async function socket(t: test.TestContext, port: number, name: string, cookie?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?floor=herdr-all&name=${encodeURIComponent(name)}`, { origin: `http://127.0.0.1:${port}`, headers: cookie ? { cookie } : {} });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  await until(() => inbox.some((m) => m.t === 'welcome'));
  /** Sends `msg`, then a ping, and waits for its pong: whatever `msg` led to has been sent by then. */
  const send = async (msg: object) => {
    const at = Math.random();
    ws.send(JSON.stringify(msg));
    ws.send(JSON.stringify({ t: 'ping', at }));
    await until(() => inbox.some((m) => m.t === 'pong' && m.at === at));
  };
  const who = { inbox, send, welcome: inbox.find((m) => m.t === 'welcome'), of: (t: string) => inbox.filter((m) => m.t === t) };
  await send({ t: 'profile', name, color: '#4f86f7' });
  // Into the booth, where E takes the picture.
  await send({ t: 'move', x: PHOTO_STAND[0], y: 0, z: PHOTO_STAND[1], rotY: 0, moving: false });
  return who;
}

/** A raw request, so nothing on the way tidies its path or its headers: the status, the headers and the body. */
function request(port: number, method: string, target: string, headers: Record<string, string | number> = {}, body?: Buffer): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
    });
    // The office may answer before it has all of a body it turns away, and close.
    req.on('error', (err: NodeJS.ErrnoException) => (err.code === 'EPIPE' || err.code === 'ECONNRESET' ? undefined : reject(err)));
    req.end(body);
  });
}

/** Hands `body` in as the boss's page does, with `pass`, `cookie` and whatever else `extra` says, to `port` at `target`. */
const handIn = (port: number, body: Buffer, { pass, cookie, target = PHOTO_UPLOAD_PATH, extra = {} }: { pass?: string; cookie?: string; target?: string; extra?: Record<string, string | number> }) =>
  request(port, 'POST', target, { origin: `http://127.0.0.1:${port}`, 'content-type': 'image/png', 'content-length': body.length, ...(pass ? { 'x-photo-shot': pass } : {}), ...(cookie ? { cookie } : {}), ...extra }, body);

const photosIn = (office: Office) => {
  try {
    return readdirSync(office.cfg.photoDir!).sort();
  } catch {
    return [];
  }
};

test('only the boss’s own E keeps a picture; a LAN visitor’s or an unsigned page’s E counts down for everyone and keeps nothing', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const cookie = await signIn(office);
  const boss = await socket(t, office.port, '老板', cookie);
  const guest = await socket(t, office.lanPort, '小明');
  // A page on this computer that hasn't signed in: in the herdr observer it gets in, but it isn't the boss.
  const local = await socket(t, office.port, '朋友');
  assert.equal(guest.welcome.me.visitor, true);
  assert.deepEqual(guest.welcome.photos, [], 'the wall starts empty');
  const everyone = [boss, guest, local];

  // The LAN visitor's E: everyone in the lobby counts down, and nobody is handed a pass.
  await guest.send({ t: 'photo.shoot' });
  await until(() => everyone.every((p) => p.of('photo.countdown').length === 1));
  assert.deepEqual(boss.of('photo.countdown')[0], { t: 'photo.countdown', by: '小明', ms: 3000 });
  // An unsigned page's E, once that countdown is over: the same.
  await wait(4600);
  await local.send({ t: 'photo.shoot' });
  await until(() => everyone.every((p) => p.of('photo.countdown').length === 2));
  assert.equal(guest.of('photo.countdown')[1].by, '朋友');
  assert.deepEqual(everyone.map((p) => p.of('photo.take').length), [0, 0, 0]);

  // The boss's E: the same countdown for everyone, and a pass for the boss's page alone.
  await wait(4600);
  await boss.send({ t: 'photo.shoot' });
  await until(() => everyone.every((p) => p.of('photo.countdown').length === 3) && boss.of('photo.take').length === 1);
  await wait(100);
  assert.deepEqual(everyone.map((p) => p.of('photo.take').length), [1, 0, 0]);
  const pass = boss.of('photo.take')[0].shot as string;
  const picture = png([240, 120, 60]);

  // Nobody but the boss's signed-in page can use it: not through the LAN door, not from an unsigned page here.
  assert.equal((await handIn(office.lanPort, picture, { pass })).status, 403);
  assert.equal((await handIn(office.port, picture, { pass })).status, 403);
  // Nor the boss's page without it, or with one made up.
  assert.equal((await handIn(office.port, picture, { cookie })).status, 403);
  assert.equal((await handIn(office.port, picture, { cookie, pass: 'x'.repeat(32) })).status, 403);
  assert.deepEqual(photosIn(office), [], 'nothing was kept');

  const kept = await handIn(office.port, picture, { cookie, pass });
  assert.equal(kept.status, 200, kept.body.toString());
  const { photo } = JSON.parse(kept.body.toString());
  assert.deepEqual(photosIn(office), [`合照-${photo.id}.png`]);
  assert.deepEqual(readFileSync(path.join(office.cfg.photoDir!, `合照-${photo.id}.png`)), picture);
  // Everyone in the lobby sees it go up on the wall, and the LAN visitor can look at it.
  await until(() => everyone.every((p) => p.of('photo.wall').at(-1)?.photos[0]?.id === photo.id));
  const seen = await request(office.lanPort, 'GET', photoUrl(photo.id));
  assert.equal(seen.status, 200);
  assert.equal(seen.headers['content-type'], 'image/png');
  assert.deepEqual(seen.body, picture);
  // A pass keeps one picture.
  assert.equal((await handIn(office.port, png([1, 2, 3]), { cookie, pass })).status, 403);
  assert.equal(photosIn(office).length, 1);
});

test('what the boss’s page hands in must be a whole PNG of a size the office keeps, and the office names the file', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const cookie = await signIn(office);
  const boss = await socket(t, office.port, '老板', cookie);
  await boss.send({ t: 'photo.shoot' });
  await until(() => boss.of('photo.take').length === 1);
  const pass = boss.of('photo.take')[0].shot as string;
  const good = png([30, 160, 90]);
  const as = (extra: Record<string, string | number>, body = good) => handIn(office.port, body, { cookie, pass, extra });

  // Too large: turned away by the length it says, before the office reads any of it.
  assert.equal((await request(office.port, 'POST', PHOTO_UPLOAD_PATH, { origin: `http://127.0.0.1:${office.port}`, cookie, 'x-photo-shot': pass, 'content-type': 'image/png', 'content-length': PHOTO_MAX_BYTES + 1 }, good)).status, 413);
  // Not a picture, or not a whole one.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  assert.equal((await as({}, jpeg)).status, 415);
  assert.equal((await as({}, Buffer.from('<html><script>alert(1)</script></html>'))).status, 415);
  assert.equal((await as({ 'content-type': 'text/html' })).status, 415);
  const flipped = Buffer.from(good);
  flipped[flipped.length - 20] ^= 0xff;
  assert.equal((await as({}, flipped)).status, 415, 'a chunk whose checksum is wrong');
  assert.equal((await as({}, Buffer.concat([good, Buffer.from('<?php echo 1; ?>')]))).status, 415, 'something after the end');
  const huge = Buffer.from(good);
  huge.writeUInt32BE(100_000, 16);
  huge.writeUInt32BE(crc32(huge.subarray(12, 29)), 29);
  assert.equal((await as({}, huge)).status, 415, 'a header bigger than any photo');
  // A path or a name of its own: turned away, not used.
  for (const target of [`${PHOTO_UPLOAD_PATH}?name=../../evil.png`, `${PHOTO_UPLOAD_PATH}?path=%2Ftmp%2Fevil.png`])
    assert.equal((await handIn(office.port, good, { cookie, pass, target })).status, 400, target);
  assert.equal((await as({ 'content-disposition': 'attachment; filename="../../evil.png"' })).status, 400);
  assert.deepEqual(photosIn(office), [], 'nothing was kept');

  // None of that spent the pass: the picture itself is kept, under the office's name, whatever else the request says.
  const kept = await as({ 'x-file-name': '../../evil.png' });
  assert.equal(kept.status, 200, kept.body.toString());
  const [file] = photosIn(office);
  assert.match(file, /^合照-\d{4}-\d{2}-\d{2}-\d{6}\.png$/);
  const everywhere = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? everywhere(path.join(dir, e.name)) : [e.name]));
  assert.ok(!everywhere(office.home).some((n) => n.includes('evil')));
});

test('the wall shows the newest six of the office’s own photos, and the LAN door hands out those six and nothing else', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const dir = office.cfg.photoDir!;
  mkdirSync(dir, { recursive: true });
  // Eight photos, a day apart, the newest last.
  const ids = Array.from({ length: 8 }, (_, i) => `2026-10-0${i + 1}-100000`);
  ids.forEach((id, i) => writeFileSync(path.join(dir, `合照-${id}.png`), png([i * 30, 100, 200 - i * 20])));
  // What else may be in the folder, newer than all of them: none of it is a photo on the wall.
  const secret = png([9, 9, 9], 8, 6, 'PRIVATE_PICTURE');
  writeFileSync(path.join(office.home, 'private.png'), secret);
  symlinkSync(path.join(office.home, 'private.png'), path.join(dir, '合照-2026-12-31-235959.png'));
  writeFileSync(path.join(dir, '合照-2026-12-30-000000.png'), 'not a picture');
  mkdirSync(path.join(dir, '合照-2026-12-29-000000.png'));
  writeFileSync(path.join(dir, '合照-2026-12-28-000000.txt'), secret);
  writeFileSync(path.join(dir, 'secret.png'), secret);

  const newest = ids.slice(2).reverse();
  const guest = await socket(t, office.lanPort, '小明');
  assert.deepEqual(guest.welcome.photos.map((p: { id: string }) => p.id), newest);
  assert.deepEqual(Object.keys(guest.welcome.photos[0]).sort(), ['at', 'id']);

  for (const port of [office.lanPort, office.port]) {
    for (const id of newest) {
      const r = await request(port, 'GET', photoUrl(id));
      assert.equal(r.status, 200, id);
      assert.deepEqual(r.body, readFileSync(path.join(dir, `合照-${id}.png`)));
    }
    // Off the wall: older ones, and whatever else has a name like a photo's.
    for (const id of [ids[0], ids[1], '2026-12-31-235959', '2026-12-30-000000', '2026-12-29-000000'])
      assert.equal((await request(port, 'GET', photoUrl(id))).status, 404, id);
  }
  // Ways out of the folder, or into it by a name the office didn't make: never the private picture.
  for (const target of [
    '/photo-booth/../private.png',
    '/photo-booth/%2e%2e/private.png',
    '/photo-booth/..%2fprivate.png',
    '/photo-booth/%2e%2e%2fprivate.png',
    '/photo-booth/%252e%252e%252fprivate.png',
    '/photo-booth/..%5cprivate.png',
    `/photo-booth/${newest[0]}.png/../../private.png`,
    `/photo-booth/${newest[0]}.png%00.txt`,
    '/photo-booth/secret.png',
    `/photo-booth/${encodeURIComponent(`合照-${newest[0]}.png`)}`,
    '/photo-booth/',
    '/photo-booth',
    '/photos/secret.png',
  ]) {
    const r = await request(office.lanPort, 'GET', target);
    assert.notEqual(r.status, 200, target);
    assert.ok(!r.body.includes('PRIVATE_PICTURE'), target);
  }

  // Restarted, the office reads the newest six from the folder again.
  assert.deepEqual(new PhotoAlbum(dir).latest().map((p) => p.id), newest);
});
