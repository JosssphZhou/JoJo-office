import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CastleToday, today } from '../src/server/herdr/castle-today.js';

test('concurrent toggles of the same today file both survive, including its extra fields', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'castle-today-concurrent-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'today.json');
  const initial = { date: today(), extra: 'keep', items: [
    { text: 'First priority', done: false, extra: 'keep too' },
    { text: 'Second priority', done: false },
  ] };
  await writeFile(file, JSON.stringify(initial));
  const board = new CastleToday(file);
  const results = await Promise.allSettled([board.toggle(0), board.toggle(1)]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'fulfilled']);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    ...initial, items: initial.items.map((item) => ({ ...item, done: true })),
  });
  assert.deepEqual((await board.read())?.items?.map((item) => item.done), [true, true]);
});

test('separate boards using one file serialize toggles, including two toggles of the same item', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'castle-today-shared-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'today.json');
  await writeFile(file, JSON.stringify({ date: today(), items: [
    { text: 'First priority', done: false }, { text: 'Second priority', done: false },
  ] }));
  const a = new CastleToday(file), b = new CastleToday(file);
  await Promise.all([a.toggle(0), b.toggle(1)]);
  assert.deepEqual((await a.read())?.items?.map((item) => item.done), [true, true]);
  await Promise.all([a.toggle(0), b.toggle(0)]);
  assert.deepEqual((await b.read())?.items?.map((item) => item.done), [true, true]);
});

test('saving today leaves a pre-existing temporary file alone and removes its own temporary file', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'castle-today-temp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'today.json');
  await writeFile(file, JSON.stringify({ date: today(), items: [{ text: 'First priority', done: false }] }));
  const other = `${file}.${process.pid}.tmp`;
  await writeFile(other, 'another writer owns this file');
  const board = new CastleToday(file);
  assert.equal((await board.toggle(0))?.items?.[0].done, true);
  assert.equal(await readFile(other, 'utf8'), 'another writer owns this file');
  assert.deepEqual((await readdir(dir)).sort(), ['today.json', path.basename(other)].sort());
});
