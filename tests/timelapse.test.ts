import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OUT_DIR, clockText, dayProgress, dayTitle, endTime, ffmpegArgs, frameCount, freshVideoPath, inputRate, parseArgs, parseClock, parseSeconds, pickFloor } from '../scripts/timelapse-lib.mjs';

test('lengths of time are read in seconds, minutes and hours', () => {
  assert.equal(parseSeconds('90'), 90);
  assert.equal(parseSeconds('90s'), 90);
  assert.equal(parseSeconds('3m'), 180);
  assert.equal(parseSeconds('2h'), 7200);
  assert.equal(parseSeconds('soon'), undefined);
  assert.equal(parseSeconds('0'), undefined);
});

test('with no options it records a whole day: a frame every 2 minutes until 19:00', () => {
  const morning = new Date(2026, 9, 2, 9, 0, 0);
  const o = parseArgs([], morning);
  assert.equal(o.interval, 120);
  assert.equal(o.duration, undefined);
  assert.equal(o.out, DEFAULT_OUT_DIR);
  const end = endTime(o, morning);
  assert.equal(clockText(end), '19:00');
  assert.equal(frameCount(morning, end, o.interval), 301);
});

test('--duration and --interval make a short test', () => {
  const now = new Date(2026, 9, 2, 12, 0, 0);
  const o = parseArgs(['--duration', '3m', '--interval', '3s'], now);
  assert.equal(frameCount(now, endTime(o, now), o.interval), 61);
  assert.throws(() => parseArgs(['--duration', '2s', '--interval', '5s'], now), /less than one frame/);
  assert.throws(() => parseArgs(['--until', 'evening'], now), /19:00/);
  assert.throws(() => parseArgs(['--nope'], now), /Unknown option/);
  assert.throws(() => parseArgs(['--duration'], now), /needs a value/);
});

test('after 19:00 the day has no frames left', () => {
  const late = new Date(2026, 9, 2, 19, 30, 0);
  assert.equal(parseClock('19:00', late)!.getTime() < late.getTime(), true);
  assert.equal(frameCount(late, parseClock('19:00', late)!, 120), 0);
});

test('however many frames there are, they are played at the rate that makes 30 seconds', () => {
  assert.equal(inputRate(300), 10);
  assert.equal(inputRate(60), 2);
  const args = ffmpegArgs('/tmp/f', 300, '/tmp/out.mp4');
  assert.equal(args[args.indexOf('-framerate') + 1], '10');
  assert.equal(args[args.indexOf('-t') + 1], '30');
  assert.equal(args[args.indexOf('-r') + 1], '30');
  assert.ok(args.includes('-n'), 'never overwrites');
  assert.equal(args.at(-1), '/tmp/out.mp4');
});

test('an earlier video is never written over: the name gets -2, -3', () => {
  const day = new Date(2026, 9, 2, 19, 0, 0);
  const taken = new Set<string>();
  const exists = (f: string) => taken.has(f);
  const first = freshVideoPath('/v', day, exists);
  assert.equal(first, '/v/2026-10-02.mp4');
  taken.add(first);
  const second = freshVideoPath('/v', day, exists);
  assert.equal(second, '/v/2026-10-02-2.mp4');
  taken.add(second);
  assert.equal(freshVideoPath('/v', day, exists), '/v/2026-10-02-3.mp4');
});

test('the stamps on a frame', () => {
  assert.equal(dayTitle(new Date(2026, 9, 2)), '10 月 2 日 周五');
  const a = new Date(2026, 9, 2, 9, 0);
  const b = new Date(2026, 9, 2, 19, 0);
  assert.equal(dayProgress(new Date(2026, 9, 2, 14, 0), a, b), 0.5);
  assert.equal(dayProgress(new Date(2026, 9, 3), a, b), 1);
});

// A legacy recorder has no metadata and may have gaps after interrupted captures.
// Resuming must preserve its images and number past the largest existing frame.
test('--frames resumes legacy frames without overwriting or deleting them', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { openFrames } = await import('../scripts/timelapse-frames.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'timelapse-regression-'));
  try {
    mkdirSync(join(dir, 'raw'));
    writeFileSync(join(dir, 'raw/00001.jpg'), 'legacy one');
    writeFileSync(join(dir, 'raw/00003.jpg'), 'legacy three');
    const opts = parseArgs(['--frames', dir, '--duration', '20s', '--interval', '10s']);
    const recording = openFrames(opts.frames);
    assert.equal(recording.owned, false);
    assert.equal(recording.frames.length, 2);
    assert.equal(recording.frames[0].working, null);
    assert.throws(() => openFrames(dir), /EEXIST/, 'a second recorder cannot acquire the same directory');
    recording.append(Buffer.from('new four'), { at: new Date(), working: 2, waiting: 1 });
    recording.release();
    const resumed = openFrames(dir);
    assert.equal(resumed.frames.length, 3);
    assert.equal(resumed.frames[2].working, 2);
    resumed.append(Buffer.from('new five'), { at: new Date(), working: 1, waiting: 0 });
    // An external writer cannot cause us to overwrite an image either.
    writeFileSync(join(dir, 'raw/00006.jpg'), 'other writer');
    assert.throws(() => resumed.append(Buffer.from('collision'), { at: new Date(), working: 0, waiting: 0 }), /EEXIST/);
    resumed.release();
    assert.equal(readFileSync(join(dir, 'raw/00001.jpg'), 'utf8'), 'legacy one');
    assert.equal(readFileSync(join(dir, 'raw/00003.jpg'), 'utf8'), 'legacy three');
    assert.equal(readFileSync(join(dir, 'raw/00006.jpg'), 'utf8'), 'other writer');
    assert.ok(readdirSync(join(dir, 'raw')).includes('00005.jpg'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('it films the floor where people work, not the empty lobby, and stays there while anyone does', () => {
  const lobby = { id: 'herdr-all', workers: 0, busy: 0 };
  const office = { id: 'office', workers: 3, busy: 1 };
  const openmy = { id: 'openmy', workers: 3, busy: 2 };
  const cloning = { id: 'new', workers: 9, busy: 9, cloning: true };
  assert.equal(pickFloor([lobby, office, openmy, cloning], 'herdr-all'), 'openmy');
  assert.equal(pickFloor([lobby, office, openmy], 'office'), 'office');
  assert.equal(pickFloor([lobby, { ...office, workers: 0 }, openmy], 'office'), 'openmy');
  assert.equal(pickFloor([lobby], 'herdr-all'), 'herdr-all');
  assert.equal(pickFloor([], undefined), undefined);
});
