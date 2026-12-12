// The castle under the building (shared/castle.ts) is the boss's alone: a real office with simulated panes,
// where the local observer rides down to it and ticks off one of today's three things, while a LAN visitor
// neither sees the floor, nor gets in by asking for it, nor sees or changes the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { CASTLE_FLOOR } from '../src/shared/castle.js';
import { today } from '../src/server/herdr/castle-today.js';

const dir = mkdtempSync(path.join(os.tmpdir(), 'castle-today-'));
const file = path.join(dir, 'today.json');
writeFileSync(file, JSON.stringify({ date: today(), items: [{ text: '骑车', done: false }, { text: '拍视频', done: false }] }));
process.env.AGENT_OFFICE_TODAY_FILE = file;
process.env.AGENT_OFFICE_CASTLE_MACHINES = '';
const { lanOffice } = await import('./support/lan-visitor-office.js');

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!fn() && Date.now() < end) await wait(10);
  assert.ok(fn(), 'expected a real server response');
}
async function socket(t: { after(fn: () => void): void }, port: number, query = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?name=castle${query}`, { origin: `http://127.0.0.1:${port}` });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  await until(() => inbox.some((m) => m.t === 'welcome'));
  const send = async (msg: object) => {
    const at = Math.random();
    ws.send(JSON.stringify(msg));
    ws.send(JSON.stringify({ t: 'ping', at }));
    await until(() => inbox.some((m) => m.t === 'pong' && m.at === at));
  };
  return { inbox, send, welcome: inbox.find((m) => m.t === 'welcome') };
}

test('the boss rides down to the castle and ticks today off; a visitor never gets there or sees the list', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const boss = await socket(t, office.port);
  assert.ok(!boss.welcome.floors.some((f: any) => f.id === CASTLE_FLOOR), 'the castle is no floor of the building');
  assert.deepEqual(boss.welcome.today.items.map((i: any) => i.text), ['骑车', '拍视频']);
  await boss.send({ t: 'floor.go', floor: CASTLE_FLOOR });
  const entered = boss.inbox.find((m) => m.t === 'floor.enter');
  assert.equal(entered?.floor, CASTLE_FLOOR);
  assert.deepEqual(entered.castle.machines, []);

  const guest = await socket(t, office.lanPort, `&floor=${CASTLE_FLOOR}`);
  assert.notEqual(guest.welcome.floor, CASTLE_FLOOR);
  assert.equal(guest.welcome.today, null);
  await guest.send({ t: 'floor.go', floor: CASTLE_FLOOR });
  assert.ok(!guest.inbox.some((m) => m.t === 'floor.enter'), 'a visitor is not let down');
  await guest.send({ t: 'castle.today.toggle', index: 0 });
  await wait(100);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).items[0].done, false, 'a visitor changes nothing');

  await boss.send({ t: 'castle.today.toggle', index: 1 });
  await until(() => boss.inbox.some((m) => m.t === 'castle.today'));
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).items[1].done, true);
  assert.ok(!guest.inbox.some((m) => m.t === 'castle.today' || m.t === 'castle.state'), 'nor hears of it');
});

test('a failed today save tells only its sender, keeps the office responsive, and allows a retry', async (t) => {
  const saveDir = path.join(dir, 'save-failure');
  mkdirSync(saveDir);
  const saveFile = path.join(saveDir, 'today.json');
  const initial = { date: today(), items: [{ text: 'PRIVATE_TODAY_CONTENT', done: false }] };
  writeFileSync(saveFile, JSON.stringify(initial));
  const previous = process.env.AGENT_OFFICE_TODAY_FILE;
  process.env.AGENT_OFFICE_TODAY_FILE = saveFile;
  t.after(() => {
    process.env.AGENT_OFFICE_TODAY_FILE = previous;
    chmodSync(saveDir, 0o700);
    rmSync(saveDir, { recursive: true, force: true });
  });
  const warnings: unknown[][] = [];
  t.mock.method(console, 'warn', (...args: unknown[]) => { warnings.push(args); });
  const office = await lanOffice();
  t.after(office.cleanup);
  const sender = await socket(t, office.port);
  const other = await socket(t, office.port);
  chmodSync(saveDir, 0o500);
  await sender.send({ t: 'castle.today.toggle', index: 0 });
  await until(() => sender.inbox.some((m) => m.t === 'toast' && m.level === 'error'));
  assert.equal(sender.inbox.find((m) => m.t === 'toast' && m.level === 'error').text, '今日清单保存失败，请稍后重试。');
  assert.deepEqual(JSON.parse(readFileSync(saveFile, 'utf8')), initial);
  assert.equal(sender.inbox.filter((m) => m.t === 'castle.today').length, 0);
  await other.send({ t: 'ping', at: 42 });
  assert.equal(other.inbox.filter((m) => m.t === 'toast' && m.level === 'error').length, 0);
  assert.deepEqual(warnings, [['agent-office: today list save failed']]);

  chmodSync(saveDir, 0o700);
  await sender.send({ t: 'castle.today.toggle', index: 0 });
  await until(() => sender.inbox.some((m) => m.t === 'castle.today'));
  assert.equal(JSON.parse(readFileSync(saveFile, 'utf8')).items[0].done, true);
  await until(() => other.inbox.some((m) => m.t === 'castle.today' && m.today.items[0].done));
});
