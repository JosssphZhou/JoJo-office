import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { briefingPath, isBriefingName, latestBriefing, listBriefings, parseRange } from '../src/server/projector/briefings.js';

const NOW = 2_000_000_000_000;

/** A folder like the pipeline's: films, their backups and previews, and other files that are not films. */
function folder(t: test.TestContext, now = NOW) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-briefings-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name: string, secondsAgo: number, content = name) => {
    writeFileSync(path.join(dir, name), content);
    const when = (now - secondsAgo * 1000) / 1000;
    utimesSync(path.join(dir, name), when, when);
  };
  return { dir, put };
}

test('the newest 「讲解-」 film is the one shown, never a test, preview or backup', (t) => {
  const { dir, put } = folder(t);
  put('讲解-旧的.mp4', 5000);
  put('讲解-流水线测试.mp4', 1000);
  put('讲解-流水线测试.backup-20261002-170727.mp4', 500);
  put('讲解-流水线测试-预览.mp4', 400);
  put('讲解-周报-Backup.mp4', 350);
  put('演示-更新的.mp4', 300);
  put('讲解-不是视频.mov', 200);
  put('讲解-封面.png', 100);
  assert.equal(latestBriefing(dir, NOW)?.name, '讲解-旧的.mp4');
});

test('a new film takes over as soon as it is there and has stopped being written', (t) => {
  const { dir, put } = folder(t);
  put('讲解-甲.mp4', 1000);
  assert.equal(latestBriefing(dir, NOW)?.name, '讲解-甲.mp4');
  put('讲解-乙.mp4', 2);
  assert.equal(latestBriefing(dir, NOW)?.name, '讲解-甲.mp4', 'written 2 s ago: may still be growing');
  put('讲解-乙.mp4', 10);
  assert.equal(latestBriefing(dir, NOW)?.name, '讲解-乙.mp4');
});

test('with no film, or no folder, nothing is shown', (t) => {
  const { dir, put } = folder(t);
  assert.equal(latestBriefing(dir, NOW), undefined);
  put('演示-别的.mp4', 1000);
  assert.equal(latestBriefing(dir, NOW), undefined);
  assert.equal(latestBriefing(path.join(dir, 'not-there'), NOW), undefined);
  put('讲解-有效.mp4', 1000);
  assert.equal(latestBriefing(dir, NOW)?.name, '讲解-有效.mp4');
});

test('a link in the folder is never a film, so it cannot lead out of the folder', (t) => {
  const { dir, put } = folder(t);
  const outside = mkdtempSync(path.join(os.tmpdir(), 'office-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(path.join(outside, 'secret.mp4'), 'secret');
  symlinkSync(path.join(outside, 'secret.mp4'), path.join(dir, '讲解-链接.mp4'));
  mkdirSync(path.join(dir, '讲解-目录.mp4'));
  put('讲解-真的.mp4', 1000);
  assert.deepEqual(listBriefings(dir).map((b) => b.name), ['讲解-真的.mp4']);
  assert.equal(briefingPath('讲解-链接.mp4', dir), undefined);
  assert.equal(briefingPath('讲解-目录.mp4', dir), undefined);
});

test('only plain 「讲解-」…mp4 names are films: no paths, no other prefixes or kinds', () => {
  for (const ok of ['讲解-a.mp4', '讲解-流水线测试.mp4', '讲解-A.MP4', '讲解-x.backup-1.mp4']) assert.equal(isBriefingName(ok), true, ok);
  for (const bad of ['', 'a.mp4', '演示-a.mp4', '讲解-a.mov', '讲解-a.mp4.txt', '../讲解-a.mp4', 'x/讲解-a.mp4', '讲解-/../a.mp4', '/etc/passwd', '..\\讲解-a.mp4', '讲解-a\0.mp4', '.讲解-a.mp4'])
    assert.equal(isBriefingName(bad), false, JSON.stringify(bad));
});

test('a Range header becomes a span, the whole file, or a refusal', () => {
  assert.deepEqual(parseRange(undefined, 100), { kind: 'none' });
  assert.deepEqual(parseRange('bytes=0-9', 100), { kind: 'span', start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=90-', 100), { kind: 'span', start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { kind: 'span', start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-500', 100), { kind: 'span', start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=50-5000', 100), { kind: 'span', start: 50, end: 99 });
  assert.deepEqual(parseRange('bytes=100-', 100), { kind: 'bad' });
  assert.deepEqual(parseRange('bytes=-0', 100), { kind: 'bad' });
  assert.deepEqual(parseRange('bytes=0-1,5-6', 100), { kind: 'none' });
  assert.deepEqual(parseRange('items=0-1', 100), { kind: 'none' });
  assert.deepEqual(parseRange('bytes=9-2', 100), { kind: 'none' });
});

test('the real server: names the newest film, streams it with Range, and serves nothing else', async (t) => {
  const { dir, put } = folder(t, Date.now());
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
  put('讲解-新.mp4', 100, bytes as unknown as string);
  put('讲解-旧.mp4', 9000, 'old');
  put('讲解-新.backup-1.mp4', 50, 'backup');
  put('演示-别的.mp4', 10, 'other');
  const outside = mkdtempSync(path.join(os.tmpdir(), 'office-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(path.join(outside, 'secret.mp4'), 'secret');
  symlinkSync(path.join(outside, 'secret.mp4'), path.join(dir, '讲解-链接.mp4'));
  const prior = process.env.AGENT_OFFICE_BRIEFING_DIR;
  process.env.AGENT_OFFICE_BRIEFING_DIR = dir;
  t.after(() => (prior === undefined ? delete process.env.AGENT_OFFICE_BRIEFING_DIR : (process.env.AGENT_OFFICE_BRIEFING_DIR = prior)));

  const home = mkdtempSync(path.join(os.tmpdir(), 'office-projector-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(port)]);
  cfg.source = 'herdr';
  const office = await startServer(cfg, { herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async () => '' } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${port}`;

  const latest = (await (await fetch(`${base}/projector/latest`)).json()) as { name: string; url: string; size: number };
  assert.equal(latest.name, '讲解-新.mp4');
  assert.equal(latest.size, 1000);
  assert.match(latest.url, /^\/projector\/video\/%E8%AE%B2%E8%A7%A3-%E6%96%B0\.mp4\?v=\d+$/);

  const whole = await fetch(base + latest.url);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('content-length'), '1000');
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), bytes);

  const part = await fetch(base + latest.url, { headers: { range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 10-19/1000');
  assert.equal(part.headers.get('content-length'), '10');
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(10, 20));

  const tail = await fetch(base + latest.url, { headers: { range: 'bytes=-4' } });
  assert.equal(tail.status, 206);
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), bytes.subarray(996));
  const open = await fetch(base + latest.url, { headers: { range: 'bytes=990-' } });
  assert.equal(open.headers.get('content-range'), 'bytes 990-999/1000');
  const beyond = await fetch(base + latest.url, { headers: { range: 'bytes=1000-' } });
  assert.equal(beyond.status, 416);
  assert.equal(beyond.headers.get('content-range'), 'bytes */1000');

  // An older film in the folder can still be played out while the page swaps over.
  assert.equal((await fetch(`${base}/projector/video/${encodeURIComponent('讲解-旧.mp4')}`)).status, 200);
  // A test film, newer than all, is neither named nor served; nor is a backup asked for by name.
  put('讲解-流水线测试.mp4', 20, 'test');
  assert.equal(((await (await fetch(`${base}/projector/latest`)).json()) as { name: string }).name, '讲解-新.mp4');
  assert.equal((await fetch(`${base}/projector/video/${encodeURIComponent('讲解-流水线测试.mp4')}`)).status, 404);
  assert.equal((await fetch(`${base}/projector/video/${encodeURIComponent('讲解-新.backup-1.mp4')}`)).status, 404);

  // Nothing else in the folder, or outside it, is reachable.
  const refused = [
    encodeURIComponent('演示-别的.mp4'),
    encodeURIComponent('讲解-链接.mp4'),
    encodeURIComponent('讲解-没有.mp4'),
    '..%2F..%2Fetc%2Fpasswd',
    encodeURIComponent('讲解-') + '..%2Fsecret.mp4',
    encodeURIComponent('讲解-新.mp4') + '%2F..%2F..%2Fx.mp4',
    '',
    '%2F',
    '..',
  ];
  for (const name of refused) assert.equal((await fetch(`${base}/projector/video/${name}`)).status, 404, name);
  assert.equal((await fetch(`${base}/projector/video/${encodeURIComponent('讲解-新.mp4')}`, { method: 'POST', body: 'x' })).status, 403, 'the observer office only reads');
});

test('the real server: the pinned film comes first, any name but only that one, and falls back to the newest', async (t) => {
  const { dir, put } = folder(t, Date.now());
  put('讲解-新.mp4', 100, 'newest');
  put('3D办公室-竖屏-发帖版.mp4', 9000, 'pinned');
  put('3D办公室-竖屏-无字幕.mp4', 9000, 'not pinned');
  put('3D办公室-预览.mp4', 9000, 'preview');
  const outside = mkdtempSync(path.join(os.tmpdir(), 'office-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(path.join(outside, 'secret.mp4'), 'secret');
  symlinkSync(path.join(outside, 'secret.mp4'), path.join(dir, '链接.mp4'));
  const prior = { dir: process.env.AGENT_OFFICE_BRIEFING_DIR, pin: process.env.AGENT_OFFICE_BRIEFING_PIN };
  process.env.AGENT_OFFICE_BRIEFING_DIR = dir;
  t.after(() => {
    for (const [k, v] of [['AGENT_OFFICE_BRIEFING_DIR', prior.dir], ['AGENT_OFFICE_BRIEFING_PIN', prior.pin]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });

  const home = mkdtempSync(path.join(os.tmpdir(), 'office-projector-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(port)]);
  cfg.source = 'herdr';
  const office = await startServer(cfg, { herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async () => '' } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${port}`;
  const shown = async () => ((await (await fetch(`${base}/projector/latest`)).json()) as { name: string }).name;
  const status = async (name: string) => (await fetch(`${base}/projector/video/${encodeURIComponent(name)}`)).status;

  process.env.AGENT_OFFICE_BRIEFING_PIN = '3D办公室-竖屏-发帖版.mp4';
  assert.equal(await shown(), '3D办公室-竖屏-发帖版.mp4');
  const film = await fetch(`${base}/projector/video/${encodeURIComponent('3D办公室-竖屏-发帖版.mp4')}`);
  assert.equal(film.status, 200);
  assert.equal(await film.text(), 'pinned');
  // Only the one named: its neighbours without 「讲解-」 stay out of reach.
  assert.equal(await status('3D办公室-竖屏-无字幕.mp4'), 404);
  assert.equal(await status('讲解-新.mp4'), 200);

  // A pin that is missing, a link, a preview or a path is no pin: the newest film is shown, and the pin isn't served.
  for (const pin of ['没有这个.mp4', '链接.mp4', '3D办公室-预览.mp4', `../${path.basename(outside)}/secret.mp4`, path.join(outside, 'secret.mp4')]) {
    process.env.AGENT_OFFICE_BRIEFING_PIN = pin;
    assert.equal(await shown(), '讲解-新.mp4', pin);
    assert.equal(await status(pin), 404, pin);
  }
});
